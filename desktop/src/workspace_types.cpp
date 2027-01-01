// Workspace: types, their properties and options, and the property values of an object.
#include "workspace.h"
#include "standardtypes.h"
#include "workspace_internal.h"
#include <QJsonDocument>


namespace pkm {

using namespace detail;

QStringList Workspace::typePropertyKeys(const QString &typeId) const
{
    QStringList keys;
    for (const QJsonValue &v : m_types.value(normalizeTypeId(typeId)).propertyDefs) {
        const QJsonObject o = v.toObject();
        keys.append(normalizePropertyKey(o.value(QLatin1String("key")).toString(o.value(QLatin1String("id")).toString())));
    }
    return keys;
}

QString Workspace::fieldText(const QString &objectId, const QString &prop) const
{
    const auto it = m_objects.constFind(objectId);
    if (it == m_objects.constEnd())
        return {};
    const Object &o = it.value();
    if (prop == QLatin1String("@title"))
        return o.title;
    if (prop == QLatin1String("@type")) {
        const auto t = m_types.constFind(normalizeTypeId(o.typeId));
        return t != m_types.constEnd() && !t->name.isEmpty() ? t->name : o.typeId;
    }
    if (prop == QLatin1String("@created_at"))
        return o.createdAt.left(10);
    if (prop == QLatin1String("@updated_at"))
        return o.updatedAt.left(10);
    const QJsonValue v = o.properties.value(prop);
    auto one = [this](const QJsonValue &x) -> QString {
        if (x.isString()) {
            const auto ref = m_objects.constFind(x.toString());
            return ref != m_objects.constEnd() ? ref->title : x.toString();
        }
        if (x.isBool())
            return x.toBool() ? QStringLiteral("✓") : QString();
        if (x.isDouble())
            return QString::number(x.toDouble(), 'g', QLocale::FloatingPointShortest);
        if (x.isObject()) {
            const QJsonObject m = x.toObject();
            const QString a = m.value(QLatin1String("start")).toString();
            const QString b = m.value(QLatin1String("end")).toString();
            return b.isEmpty() ? a : a + QStringLiteral(" → ") + b;
        }
        return {};
    };
    if (v.isArray()) {
        QStringList parts;
        for (const QJsonValue &x : v.toArray())
            parts << one(x);
        parts.removeAll(QString());
        return parts.join(QStringLiteral(", "));
    }
    return one(v);
}

QVariantMap Workspace::typeCounts() const
{
    QHash<QString, int> n;
    for (const Object &o : m_objects)
        if (o.trashedAt.isEmpty() && !o.isTemplate())
            ++n[o.typeId];
    QVariantMap out;
    for (auto it = n.constBegin(); it != n.constEnd(); ++it)
        out.insert(it.key(), it.value());
    return out;
}

QVariantList Workspace::allTypes() const
{
    // Stable, meaningful order (QHash iteration order is arbitrary): standard types first in a
    // fixed order, then custom ones alphabetically.
    static const QStringList kOrder = { "note", "task", "project", "person", "journal", "whiteboard",
                                        "collection", "book", "web", "tag", "image", "pdf", "audio" };
    QList<ObjectType> sorted = m_types.values();
    std::sort(sorted.begin(), sorted.end(), [](const ObjectType &a, const ObjectType &b) {
        const int ia = kOrder.indexOf(a.id), ib = kOrder.indexOf(b.id);
        if (ia >= 0 || ib >= 0)
            return (ia < 0 ? 1000 : ia) < (ib < 0 ? 1000 : ib);
        return a.name.toLower() < b.name.toLower();
    });
    QVariantList out;
    for (const ObjectType &t : sorted) {
        QVariantMap m;
        m.insert("id", t.id);
        m.insert("name", t.name);
        m.insert("icon", t.icon);
        m.insert("color", t.color);
        m.insert("standard", t.standard);
        m.insert("propertyCount", t.propertyDefs.size());
        out.append(m);
    }
    return out;
}

QVariantMap Workspace::typeInfo(const QString &typeId) const
{
    const QString norm = normalizeTypeId(typeId);
    QVariantList list = allTypes();
    for (const QVariant &v : list) {
        QVariantMap m = v.toMap();
        if (m.value("id").toString() == norm)
            return m;
    }
    return {};
}

static QString sanitizePropertyKey(const QString &raw)
{
    QString k = raw.trimmed().toLower();
    static const QRegularExpression nonAlnum(QStringLiteral("[^a-z0-9_]+"));
    k.replace(QLatin1Char(' '), QLatin1Char('_'));
    k.replace(nonAlnum, QStringLiteral("_"));
    while (k.startsWith(QLatin1Char('_')))
        k.remove(0, 1);
    while (k.endsWith(QLatin1Char('_')))
        k.chop(1);
    return k.isEmpty() ? QStringLiteral("prop") : k;
}

QString Workspace::createCustomType(const QString &name, const QString &colorNameOrHex,
                                    const QVariantList &propDefs, const QString &icon)
{
    const QString cleanName = name.trimmed();
    if (cleanName.isEmpty())
        return {};
    QString baseId = QStringLiteral("type_") + sanitizePropertyKey(cleanName);
    QString id = baseId;
    int n = 2;
    while (m_types.contains(id))
        id = baseId + QLatin1Char('_') + QString::number(n++);

    ObjectType t;
    t.id = id;
    t.name = cleanName;
    t.icon = icon.trimmed().isEmpty() ? QStringLiteral("box") : icon.trimmed();
    t.color = colorNameOrHex.trimmed().isEmpty() ? QStringLiteral("blue") : colorNameOrHex.trimmed();
    t.standard = false;
    for (const QVariant &v : propDefs) {
        const QVariantMap pm = v.toMap();
        const QString pName = pm.value(QStringLiteral("name")).toString().trimmed();
        if (pName.isEmpty())
            continue;
        const QString pKind = pm.value(QStringLiteral("kind"), QStringLiteral("text")).toString().trimmed();
        const QString pKey = sanitizePropertyKey(pName);
        t.propertyDefs.append(QJsonObject{
            { "id", QStringLiteral("prop_") + pKey },
            { "key", pKey },
            { "name", pName },
            { "kind", pKind.isEmpty() ? QStringLiteral("text") : pKind },
        });
    }
    m_types.insert(t.id, t);
    if (m_store) {
        m_store->putType(t);
        m_store->dequeueOpsFor(QStringLiteral("type:") + t.id);
        m_store->queueOp(newSyncOpId(), QStringLiteral("type:") + t.id, t.toJson());
        m_pendingCount = m_store->pendingOpCount();
        emit syncStateChanged();
        schedulePush(1200);
    }
    emit typesChanged();
    ++m_listRevision;
    emit objectListChanged();
    return t.id;
}

bool Workspace::addPropertyToType(const QString &typeId, const QString &propName, const QString &kind)
{
    const QString norm = normalizeTypeId(typeId);
    const QString clean = propName.trimmed();
    if (clean.isEmpty() || !m_types.contains(norm))
        return false;
    ObjectType t = m_types.value(norm);
    const QString pKey = sanitizePropertyKey(clean);
    for (const QJsonValue &existing : t.propertyDefs) {
        const QJsonObject eo = existing.toObject();
        if (normalizePropertyKey(eo.value(QLatin1String("key")).toString()) == pKey)
            return false;
    }
    const QString k = kind.trimmed().isEmpty() ? QStringLiteral("text") : kind.trimmed().toLower();
    t.propertyDefs.append(QJsonObject{
        { "id", QStringLiteral("prop_") + pKey },
        { "key", pKey },
        { "name", clean },
        { "kind", k },
    });
    m_types.insert(t.id, t);
    if (m_store) {
        m_store->putType(t);
        m_store->dequeueOpsFor(QStringLiteral("type:") + t.id);
        m_store->queueOp(newSyncOpId(), QStringLiteral("type:") + t.id, t.toJson());
        m_pendingCount = m_store->pendingOpCount();
        emit syncStateChanged();
        schedulePush(1200);
    }
    emit typesChanged();
    return true;
}

bool Workspace::addOptionToProperty(const QString &typeId, const QString &propKey,
                                    const QString &label, const QString &color)
{
    const QString norm = normalizeTypeId(typeId);
    const QString cleanKey = normalizePropertyKey(propKey);
    const QString cleanLabel = label.trimmed();
    if (cleanKey.isEmpty() || cleanLabel.isEmpty() || !m_types.contains(norm))
        return false;
    ObjectType t = m_types.value(norm);
    const QString optId = sanitizePropertyKey(cleanLabel);
    if (optId.isEmpty())
        return false;

    bool changed = false;
    QJsonArray nextDefs;
    for (const QJsonValue &v : t.propertyDefs) {
        QJsonObject def = v.toObject();
        const QString k = normalizePropertyKey(def.value(QLatin1String("key")).toString(def.value(QLatin1String("id")).toString()));
        if (k == cleanKey) {
            QJsonArray opts = def.value(QLatin1String("options")).toArray();
            for (const QJsonValue &ov : opts) {
                const QJsonObject oo = ov.toObject();
                if (oo.value(QLatin1String("id")).toString().compare(optId, Qt::CaseInsensitive) == 0
                    || oo.value(QLatin1String("label")).toString().compare(cleanLabel, Qt::CaseInsensitive) == 0)
                    return false;
            }
            opts.append(QJsonObject{
                { "id", optId },
                { "label", cleanLabel },
                { "color", color.trimmed().isEmpty() ? QStringLiteral("blue") : color.trimmed() },
            });
            def.insert(QStringLiteral("options"), opts);
            changed = true;
        }
        nextDefs.append(def);
    }
    if (!changed)
        return false;
    t.propertyDefs = nextDefs;
    m_types.insert(t.id, t);
    if (m_store) {
        m_store->putType(t);
        m_store->dequeueOpsFor(QStringLiteral("type:") + t.id);
        m_store->queueOp(newSyncOpId(), QStringLiteral("type:") + t.id, t.toJson());
        m_pendingCount = m_store->pendingOpCount();
        emit syncStateChanged();
        schedulePush(1200);
    }
    emit typesChanged();
    return true;
}

bool Workspace::removeOptionFromProperty(const QString &typeId, const QString &propKey, const QString &optionId)
{
    const QString norm = normalizeTypeId(typeId);
    const QString cleanKey = normalizePropertyKey(propKey);
    const QString cleanOpt = optionId.trimmed();
    if (cleanKey.isEmpty() || cleanOpt.isEmpty() || !m_types.contains(norm)
        || isStandardOption(norm, cleanKey, cleanOpt))
        return false;
    ObjectType t = m_types.value(norm);
    bool changed = false;
    QJsonArray nextDefs;
    for (const QJsonValue &v : t.propertyDefs) {
        QJsonObject def = v.toObject();
        const QString k = normalizePropertyKey(def.value(QLatin1String("key")).toString(def.value(QLatin1String("id")).toString()));
        if (k == cleanKey) {
            QJsonArray opts = def.value(QLatin1String("options")).toArray();
            QJsonArray kept;
            for (const QJsonValue &ov : opts) {
                const QJsonObject oo = ov.toObject();
                if (oo.value(QLatin1String("id")).toString() == cleanOpt) {
                    changed = true;
                    continue;
                }
                kept.append(ov);
            }
            def.insert(QStringLiteral("options"), kept);
        }
        nextDefs.append(def);
    }
    if (!changed)
        return false;
    t.propertyDefs = nextDefs;
    m_types.insert(t.id, t);
    if (m_store) {
        m_store->putType(t);
        m_store->dequeueOpsFor(QStringLiteral("type:") + t.id);
        m_store->queueOp(newSyncOpId(), QStringLiteral("type:") + t.id, t.toJson());
        m_pendingCount = m_store->pendingOpCount();
        emit syncStateChanged();
        schedulePush(1200);
    }
    emit typesChanged();
    return true;
}

QVariantMap Workspace::resolveOption(const QString &typeId, const QString &propKey, const QString &optionId) const
{
    const QString cleanOpt = optionId.trimmed();
    if (cleanOpt.isEmpty())
        return {};
    const ObjectType t = m_types.value(normalizeTypeId(typeId));
    const QString cleanKey = normalizePropertyKey(propKey);
    for (const QJsonValue &v : t.propertyDefs) {
        const QJsonObject def = v.toObject();
        const QString k = normalizePropertyKey(def.value(QLatin1String("key")).toString(def.value(QLatin1String("id")).toString()));
        if (k != cleanKey)
            continue;
        for (const QJsonValue &ov : def.value(QLatin1String("options")).toArray()) {
            const QJsonObject oo = ov.toObject();
            const QString id = oo.value(QLatin1String("id")).toString();
            const QString label = oo.value(QLatin1String("label")).toString(id);
            if (id.compare(cleanOpt, Qt::CaseInsensitive) == 0 || label.compare(cleanOpt, Qt::CaseInsensitive) == 0) {
                return QVariantMap{
                    { "id", id },
                    { "label", label },
                    { "color", oo.value(QLatin1String("color")).toString(QStringLiteral("blue")) },
                };
            }
        }
    }
    return QVariantMap{ { "id", cleanOpt }, { "label", cleanOpt }, { "color", QStringLiteral("gray") } };
}

QVariantMap Workspace::resolvePersonByValue(const QString &raw) const
{
    const QString clean = raw.trimmed();
    if (clean.isEmpty())
        return {};
    if (auto it = m_objects.find(clean); it != m_objects.end() && it->trashedAt.isEmpty() && it->typeId == TypeId::Person) {
        return QVariantMap{ { "id", it->id }, { "title", it->title } };
    }
    for (const Object &o : m_objects) {
        if (!o.trashedAt.isEmpty() || o.typeId != TypeId::Person)
            continue;
        if (o.title.trimmed().compare(clean, Qt::CaseInsensitive) == 0)
            return QVariantMap{ { "id", o.id }, { "title", o.title } };
    }
    return {};
}

QVariantList Workspace::typeProperties(const QString &typeId) const
{
    QVariantList out;
    const ObjectType t = m_types.value(normalizeTypeId(typeId));
    for (const QJsonValue &v : t.propertyDefs) {
        const QJsonObject o = v.toObject();
        QVariantMap m;
        const QString key = normalizePropertyKey(o.value(QLatin1String("key")).toString(o.value(QLatin1String("id")).toString()));
        m.insert("key", key);
        m.insert("name", o.value(QLatin1String("name")).toString(key));
        m.insert("kind", o.value(QLatin1String("kind")).toString(QStringLiteral("text")));
        m.insert("system", o.value(QLatin1String("system")).toBool());
        QVariantList opts;
        for (const QJsonValue &ov : o.value(QLatin1String("options")).toArray()) {
            QVariantMap om = ov.toObject().toVariantMap();
            om.insert("standard", isStandardOption(t.id, key, om.value("id").toString()));
            opts.append(om);
        }
        m.insert("options", opts);
        out.append(m);
    }
    return out;
}

// Option labels for a select value: known ids get their label, unknown ids stay as they came
// (spec/types.md "Values on the wire").
QVariantList pkm::detail::selectedOptions(const QJsonValue &val, const QJsonArray &options)
{
    QStringList ids;
    if (val.isArray()) {
        for (const QJsonValue &v : val.toArray())
            if (!v.toString().isEmpty())
                ids.append(v.toString());
    } else if (!val.toString().isEmpty()) {
        ids.append(val.toString());
    }
    QVariantList out;
    for (const QString &id : std::as_const(ids)) {
        QVariantMap m{ { "id", id }, { "label", id }, { "color", QString() } };
        for (const QJsonValue &ov : options) {
            const QJsonObject o = ov.toObject();
            if (o.value(QLatin1String("id")).toString() == id) {
                m.insert("label", o.value(QLatin1String("label")).toString(id));
                m.insert("color", o.value(QLatin1String("color")).toString());
                break;
            }
        }
        out.append(m);
    }
    return out;
}

void Workspace::toggleOption(const QString &objectId, const QString &key, const QString &optionId, bool multi)
{
    auto it = m_objects.constFind(objectId);
    if (it == m_objects.constEnd() || key.isEmpty() || optionId.isEmpty())
        return;
    const QJsonValue cur = it.value().properties.value(key);
    if (!multi) {
        const bool same = cur.toString() == optionId;
        setObjectProperty(objectId, key, same ? QString() : optionId, QStringLiteral("select"));
        return;
    }
    QStringList ids;
    for (const QJsonValue &v : cur.toArray())
        ids.append(v.toString());
    if (ids.contains(optionId))
        ids.removeAll(optionId);
    else
        ids.append(optionId);
    setObjectProperty(objectId, key, ids.join(QLatin1Char(',')), QStringLiteral("multi_select"));
}

bool Workspace::propertyChecked(const QString &objectId, const QString &key) const
{
    const auto it = m_objects.constFind(objectId);
    if (it == m_objects.constEnd())
        return false;
    const QJsonValue v = it->properties.value(key);
    return v.isBool() ? v.toBool() : v.toString().compare(QLatin1String("true"), Qt::CaseInsensitive) == 0;
}

QVariantList Workspace::objectPropertyEntries(const QString &objectId) const
{
    QVariantList out;
    auto it = m_objects.constFind(objectId);
    if (it == m_objects.constEnd())
        return out;
    const Object &obj = it.value();
    const ObjectType t = m_types.value(normalizeTypeId(obj.typeId));
    QSet<QString> seen;

    auto appendEntry = [&](const QString &key, const QString &name, const QString &kind,
                           const QJsonArray &options = {}) {
        if (key.isEmpty() || seen.contains(key))
            return;
        seen.insert(key);
        QVariantMap entry;
        entry.insert("key", key);
        entry.insert("name", name);
        const QJsonValue val = obj.properties.value(key);
        QString resolvedKind = kind;
        QString displayVal;
        bool boolVal = false;
        if (val.isBool()) {
            resolvedKind = QStringLiteral("checkbox");
            boolVal = val.toBool();
            displayVal = boolVal ? QStringLiteral("true") : QStringLiteral("false");
        } else if (val.isDouble()) {
            if (resolvedKind.isEmpty())
                resolvedKind = QStringLiteral("number");
            displayVal = QString::number(val.toDouble());
        } else if (val.isArray()) {
            QStringList items;
            for (const QJsonValue &av : val.toArray())
                items.append(av.toString());
            displayVal = items.join(QStringLiteral(", "));
        } else if (val.isObject()) {
            const QJsonObject vo = val.toObject();
            if (vo.contains(QLatin1String("start")))
                displayVal = vo.value(QLatin1String("start")).toString();
            else
                displayVal = QString::fromUtf8(QJsonDocument(vo).toJson(QJsonDocument::Compact));
        } else {
            displayVal = val.toString();
        }
        entry.insert("kind", resolvedKind.isEmpty() ? QStringLiteral("text") : resolvedKind);
        if (resolvedKind == QLatin1String("select") || resolvedKind == QLatin1String("multi_select")) {
            const QVariantList sel = pkm::detail::selectedOptions(val, options);
            QStringList labels;
            for (const QVariant &sv : sel)
                labels.append(sv.toMap().value(QStringLiteral("label")).toString());
            displayVal = labels.join(QStringLiteral(", "));
            entry.insert("selected", sel);
            entry.insert("options", options.toVariantList());
        }
        entry.insert("value", displayVal);
        entry.insert("checked", boolVal);
        out.append(entry);
    };

    for (const QJsonValue &v : t.propertyDefs) {
        const QJsonObject o = v.toObject();
        const QString k = normalizePropertyKey(o.value(QLatin1String("key")).toString(o.value(QLatin1String("id")).toString()));
        if (o.value(QLatin1String("system")).toBool()) {
            seen.insert(k); // filled by the app (date, file, url, tags): on the type, so never loose
            continue;       // shown where it belongs, not as a field
        }
        appendEntry(k, o.value(QLatin1String("name")).toString(k), o.value(QLatin1String("kind")).toString(QStringLiteral("text")),
                    o.value(QLatin1String("options")).toArray());
    }

    static const QSet<QString> kHidden = {
        QStringLiteral("blocks"), QStringLiteral("pinned"), QStringLiteral("is_template"),
        QStringLiteral("summary"), QStringLiteral("icon"), QStringLiteral("cover"),
        QStringLiteral("aliases"), QStringLiteral("asset_id"), QStringLiteral("mime"),
        QStringLiteral("file_name"), QStringLiteral("size"), QStringLiteral("chunks"),
        QStringLiteral("chunk_size"), QStringLiteral("total_plain_size"),
        QStringLiteral("thumbnail_url"), QStringLiteral("favicon_url"),
        QStringLiteral("tags"),
    };
    QStringList objKeys = obj.properties.keys();
    std::sort(objKeys.begin(), objKeys.end());
    const int definedCount = out.size();
    for (const QString &k : objKeys) {
        if (kHidden.contains(k))
            continue;
        appendEntry(k, k, QString());
    }
    // Keys the type does not define are loose (spec/schema.md rule 4): shown apart, removable.
    for (int i = definedCount; i < out.size(); ++i) {
        QVariantMap m = out[i].toMap();
        m.insert("loose", true);
        out[i] = m;
    }
    return out;
}

void Workspace::setObjectProperty(const QString &objectId, const QString &key, const QVariant &value,
                                  const QString &kind, const QString &label, bool addToType)
{
    auto it = m_objects.find(objectId);
    if (it == m_objects.end())
        return;
    const QString cleanKey = sanitizePropertyKey(key);
    if (cleanKey.isEmpty())
        return;
    Object next = it.value();
    if (auto *ed = m_editors.value(objectId)) {
        next.blocks = ed->m_blocks;
        next.title = ed->m_title;
    }
    const QString normKind = kind.trimmed().toLower();
    if (normKind == QLatin1String("checkbox") || value.typeId() == QMetaType::Bool) {
        next.properties.insert(cleanKey, value.toBool());
    } else if (normKind == QLatin1String("number")) {
        bool ok = false;
        const double d = value.toString().trimmed().toDouble(&ok);
        if (ok)
            next.properties.insert(cleanKey, d);
        else
            next.properties.remove(cleanKey);
    } else if (normKind == QLatin1String("multi_select") || cleanKey == QLatin1String("tags")) {
        QJsonArray arr;
        QStringList tagIds;
        for (const QString &part : value.toString().split(QLatin1Char(','), Qt::SkipEmptyParts)) {
            const QString p = part.trimmed();
            if (!p.isEmpty()) {
                arr.append(p);
                if (cleanKey == QLatin1String("tags"))
                    tagIds.append(tagKey(p));
            }
        }
        next.properties.insert(cleanKey, arr);
        if (cleanKey == QLatin1String("tags")) {
            QStringList kept;
            for (const QString &l : std::as_const(next.propertyLinks))
                if (!l.startsWith(QLatin1String("tag_")))
                    kept.append(l);
            for (const QString &tid : tagIds)
                if (!kept.contains(tid))
                    kept.append(tid);
            next.propertyLinks = kept;
        }
    } else {
        const QString s = value.toString();
        if (s.trimmed().isEmpty())
            next.properties.remove(cleanKey);
        else
            next.properties.insert(cleanKey, s.trimmed());
    }
    if (addToType)
        addPropertyToType(next.typeId, label.trimmed().isEmpty() ? cleanKey : label.trimmed(),
                          normKind.isEmpty() ? QStringLiteral("text") : normKind);
    saveObject(next);
    if (auto *ed = m_editors.value(objectId)) {
        ed->m_object.properties = next.properties;
        ed->m_object.propertyLinks = next.propertyLinks;
        ed->notifyCoverUpdated();
    }
    emit objectPropertiesChanged(objectId);
}

void Workspace::removeObjectProperty(const QString &objectId, const QString &key)
{
    auto it = m_objects.find(objectId);
    if (it == m_objects.end() || key.trimmed().isEmpty())
        return;
    Object next = it.value();
    if (auto *ed = m_editors.value(objectId)) {
        next.blocks = ed->m_blocks;
        next.title = ed->m_title;
    }
    if (!next.properties.contains(key))
        return;
    next.properties.remove(key);
    saveObject(next);
    if (auto *ed = m_editors.value(objectId))
        ed->m_object.properties = next.properties;
    emit objectPropertiesChanged(objectId);
}

} // namespace pkm
