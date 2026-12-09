// Workspace: saved sets and type views (spec/query.md), and the queries behind them.
#include "workspace.h"
#include "query.h"
#include "workspace_internal.h"


namespace pkm {

using namespace detail;

// What the query engine reads of an object (spec/query.md): the wire minus the blocks, which
// no operator looks at; skipping them keeps a query over the whole vault cheap.
static QJsonObject queryWireOf(const Object &o)
{
    QJsonObject props = o.properties;
    props.remove(QLatin1String("blocks"));
    if (o.isTemplate())
        props.insert(QStringLiteral("is_template"), true);
    if (o.isPinned())
        props.insert(QStringLiteral("pinned"), true);
    QJsonObject w{ { "id", o.id }, { "type_id", normalizeTypeId(o.typeId) }, { "title", o.title },
                   { "properties", props }, { "links", QJsonArray::fromStringList(o.links) },
                   { "created_at", o.createdAt }, { "updated_at", o.updatedAt } };
    if (!o.propertyLinks.isEmpty())
        w.insert(QStringLiteral("property_links"), QJsonArray::fromStringList(o.propertyLinks));
    if (!o.trashedAt.isEmpty())
        w.insert(QStringLiteral("trashed_at"), o.trashedAt);
    return w;
}

QVariantMap Workspace::runQuery(const QVariantMap &query, const QString &today) const
{
    // `types` is a plain filter on type_id (spec/query.md): apply it before building the wire of
    // every object, which is most of the cost of a query over a large vault.
    QSet<QString> types;
    for (const QVariant &t : query.value(QStringLiteral("types")).toList())
        types.insert(normalizeTypeId(t.toString()));
    QVector<QJsonObject> objects;
    objects.reserve(types.isEmpty() ? m_objects.size() : 256);
    for (const Object &o : m_objects)
        if (o.trashedAt.isEmpty() && (types.isEmpty() || types.contains(normalizeTypeId(o.typeId))))
            objects << queryWireOf(o);
    const QString day = today.isEmpty() ? journalToday() : today;
    const query::Result r = query::evaluate(QJsonObject::fromVariantMap(query), objects, day);
    QVariantMap out;
    if (!r.error.isEmpty()) {
        out.insert(QStringLiteral("error"), r.error);
        return out;
    }
    if (!r.grouped) {
        out.insert(QStringLiteral("ids"), r.ids);
        return out;
    }
    QVariantList groups;
    for (const query::Group &g : r.groups)
        groups << QVariantMap{ { "key", g.key ? QVariant(*g.key) : QVariant() }, { "ids", g.ids } };
    out.insert(QStringLiteral("groups"), groups);
    return out;
}

static QJsonArray defaultSetViews()
{
    return QJsonArray{
        QJsonObject{ { "id", "gallery" }, { "kind", "gallery" }, { "cover", true } },
        QJsonObject{ { "id", "table" }, { "kind", "table" },
                     { "columns", QJsonArray{ "@title", "@type", "@updated_at" } } },
        QJsonObject{ { "id", "list" }, { "kind", "list" } },
    };
}

QString Workspace::createSet(const QString &name, const QVariantMap &query)
{
    const QString id = createObject(QStringLiteral("set"), name.trimmed().isEmpty() ? tr("New set") : name.trimmed());
    auto it = m_objects.find(id);
    if (it == m_objects.end())
        return id;
    Object next = it.value();
    QJsonObject q = QJsonObject::fromVariantMap(query);
    if (!q.contains(QLatin1String("version")))
        q.insert(QStringLiteral("version"), 1);
    next.properties.insert(QStringLiteral("query"), q);
    next.properties.insert(QStringLiteral("views"), defaultSetViews());
    next.properties.insert(QStringLiteral("active_view"), QStringLiteral("gallery"));
    saveObject(next);
    return id;
}

QVariantMap Workspace::setInfo(const QString &setId) const
{
    const auto it = m_objects.constFind(setId);
    if (it == m_objects.constEnd())
        return {};
    const QJsonObject p = it.value().properties;
    QJsonArray views = p.value(QLatin1String("views")).toArray();
    if (views.isEmpty())
        views = defaultSetViews();
    const QString active = p.value(QLatin1String("active_view")).toString();
    QJsonObject activeView = views.first().toObject();
    for (const QJsonValue &v : views)
        if (v.toObject().value(QLatin1String("id")).toString() == active)
            activeView = v.toObject();
    QJsonObject q = p.value(QLatin1String("query")).toObject();
    if (q.isEmpty())
        q = QJsonObject{ { "version", 1 } };
    return QVariantMap{ { "id", setId }, { "title", it.value().title }, { "query", q.toVariantMap() },
                        { "views", views.toVariantList() }, { "activeView", activeView.toVariantMap() } };
}

void Workspace::setSetQuery(const QString &setId, const QVariantMap &query)
{
    auto it = m_objects.find(setId);
    if (it == m_objects.end())
        return;
    Object next = it.value();
    QJsonObject q = QJsonObject::fromVariantMap(query);
    q.insert(QStringLiteral("version"), 1);
    if (next.properties.value(QLatin1String("query")).toObject() == q)
        return;
    next.properties.insert(QStringLiteral("query"), q);
    saveObject(next);
    emit objectPropertiesChanged(setId);
}

void Workspace::setSetActiveView(const QString &setId, const QString &kind)
{
    auto it = m_objects.find(setId);
    if (it == m_objects.end())
        return;
    Object next = it.value();
    QJsonArray views = next.properties.value(QLatin1String("views")).toArray();
    if (views.isEmpty())
        views = defaultSetViews();
    QString id;
    for (const QJsonValue &v : views)
        if (v.toObject().value(QLatin1String("kind")).toString() == kind) {
            id = v.toObject().value(QLatin1String("id")).toString();
            break;
        }
    if (id.isEmpty()) {
        id = kind;
        views.append(QJsonObject{ { "id", id }, { "kind", kind } });
    }
    if (next.properties.value(QLatin1String("active_view")).toString() == id
        && next.properties.value(QLatin1String("views")).toArray() == views)
        return;
    next.properties.insert(QStringLiteral("views"), views);
    next.properties.insert(QStringLiteral("active_view"), id);
    saveObject(next);
    emit objectPropertiesChanged(setId);
}

QVariantList Workspace::typeViews(const QString &typeId) const
{
    const QString tid = normalizeTypeId(typeId);
    QVector<const Object *> found;
    for (const Object &o : m_objects)
        if (o.trashedAt.isEmpty() && o.typeId == QLatin1String("set")
            && o.properties.value(QLatin1String("type_view_of")).toString() == tid)
            found << &o;
    std::sort(found.begin(), found.end(), [](const Object *a, const Object *b) {
        return a->createdAt != b->createdAt ? a->createdAt < b->createdAt : a->id < b->id;
    });
    QVariantList out;
    for (const Object *o : found) {
        const QVariantMap info = setInfo(o->id);
        out.append(QVariantMap{ { "id", o->id }, { "title", o->title },
                                { "kind", info.value(QStringLiteral("activeView")).toMap().value(QStringLiteral("kind")) } });
    }
    return out;
}

QString Workspace::createTypeView(const QString &typeId, const QString &name, const QVariantMap &query,
                                  const QString &kind)
{
    const QString tid = normalizeTypeId(typeId);
    QVariantMap q = query;
    q.insert(QStringLiteral("types"), QVariantList{ tid });
    const QString id = createSet(name, q);
    auto it = m_objects.find(id);
    if (it == m_objects.end())
        return id;
    Object next = it.value();
    next.properties.insert(QStringLiteral("type_view_of"), tid);
    saveObject(next);
    if (!kind.isEmpty())
        setSetActiveView(id, kind);
    return id;
}

QVariantMap Workspace::runSet(const QString &setId, int limit) const
{
    const auto it = m_objects.constFind(setId);
    if (it == m_objects.constEnd())
        return { { "error", "missing_set" } };
    QJsonObject q = it.value().properties.value(QLatin1String("query")).toObject();
    if (q.isEmpty())
        q = QJsonObject{ { "version", 1 } };
    const QVariantMap r = runQuery(q.toVariantMap());
    QVariantMap out;
    if (r.contains(QStringLiteral("error"))) {
        out.insert(QStringLiteral("error"), r.value(QStringLiteral("error")));
        return out;
    }
    QVariantList items;
    int total = 0;
    for (const QString &id : r.value(QStringLiteral("ids")).toStringList()) {
        if (id == setId)
            continue; // a set never lists itself
        if (limit <= 0 || total < limit)
            items << objectSummary(id);
        ++total;
    }
    out.insert(QStringLiteral("items"), items);
    out.insert(QStringLiteral("total"), total);
    return out;
}

} // namespace pkm
