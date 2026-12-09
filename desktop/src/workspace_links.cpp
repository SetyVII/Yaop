// Workspace: how objects link: graph, block references, unlinked mentions, contained objects,
// option neighbourhoods and tags with their objects.
#include "workspace.h"
#include "objectops.h"
#include "graph.h"
#include "unlinked.h"
#include "optionview.h"
#include "textstats.h"
#include "workspace_internal.h"


namespace pkm {

using namespace detail;

QVariantMap Workspace::graphData(const QString &focusId, int depth, const QStringList &types) const
{
    // links are derived from content (spec/object.md); recompute so local edits count at once.
    // stored links are kept current on save (Workspace::saveObject); only objects open in an
    // editor may have unsaved references, so only those are re-derived
    QHash<QString, QStringList> overrides;
    for (auto it = m_editors.constBegin(); it != m_editors.constEnd(); ++it) {
        const auto o = m_objects.constFind(it.key());
        if (o == m_objects.constEnd() || !it.value())
            continue;
        Object c = o.value();
        c.blocks = it.value()->m_blocks;
        overrides.insert(c.id, deriveLinks(c.toJson(true)));
    }
    const QSet<QString> typeSet(types.begin(), types.end());
    const pkm::Graph g = focusId.isEmpty() ? pkm::buildGraph(m_objects, typeSet, overrides)
                                           : pkm::localGraphOf(m_objects, focusId, depth, typeSet, overrides);
    QVariantList nodes, edges;
    for (const pkm::GraphNode &n : g.nodes)
        nodes.append(QVariantMap{ { "id", n.id }, { "typeId", n.typeId }, { "title", n.title }, { "degree", n.degree } });
    for (const pkm::GraphEdge &e : g.edges)
        edges.append(QVariantMap{ { "from", e.from }, { "to", e.to } });
    return { { "nodes", nodes }, { "edges", edges } };
}

QVariantMap Workspace::blockReferenceCounts(const QString &objectId) const
{
    QVariantMap out;
    const QHash<QString, int> counts = pkm::blockReferenceCounts(objectsWithEditors(), objectId);
    for (auto it = counts.constBegin(); it != counts.constEnd(); ++it)
        out.insert(it.key(), it.value());
    return out;
}

QVariantList Workspace::unlinkedMentions(const QString &targetId) const
{
    QVariantList out;
    const QHash<QString, Object> objs = objectsWithEditors();
    for (const pkm::UnlinkedMention &m : pkm::findUnlinkedMentions(objs, targetId)) {
        const Object &o = objs.value(m.objectId);
        out.append(QVariantMap{ { "objectId", m.objectId }, { "blockId", m.blockId }, { "runIndex", m.runIndex },
                                { "runOffset", m.runOffset }, { "length", m.length }, { "snippet", m.snippet },
                                { "title", plainTitleFor(o) }, { "typeId", o.typeId } });
    }
    return out;
}

QVariantList Workspace::containedObjects(const QString &id) const
{
    QVariantList out;
    const std::optional<Object> cur = currentObject(id);
    if (!cur)
        return out;
    for (const QString &cid : pkm::containedObjectIds(cur->blocks, id)) {
        const auto it = m_objects.constFind(cid);
        if (it == m_objects.constEnd() || !it->trashedAt.isEmpty())
            continue;
        out.append(QVariantMap{ { "id", cid }, { "title", plainTitleFor(*it) }, { "typeId", it->typeId } });
    }
    return out;
}

QVariantMap Workspace::optionNeighborhood(const QString &typeId, const QString &propKey, const QString &value) const
{
    const QString tid = typeId.isEmpty() ? QString() : normalizeTypeId(typeId);
    const QString key = normalizePropertyKey(propKey);
    // related values come from every select / multi_select of the type, plus tags
    QStringList props;
    QHash<QString, QString> propNames;
    for (const QVariant &pv : typeProperties(tid)) {
        const QVariantMap p = pv.toMap();
        const QString kind = p.value(QStringLiteral("kind")).toString();
        if (kind != QLatin1String("select") && kind != QLatin1String("multi_select"))
            continue;
        const QString k = normalizePropertyKey(p.value(QStringLiteral("key")).toString());
        props << k;
        propNames.insert(k, p.value(QStringLiteral("name")).toString());
    }
    if (!props.contains(QStringLiteral("tags")))
        props << QStringLiteral("tags");
    propNames.insert(QStringLiteral("tags"), tr("Tags"));

    auto describe = [&](const QString &prop, const QString &v) {
        QVariantMap m = prop == QLatin1String("tags")
            ? QVariantMap{ { "id", v }, { "label", v }, { "color", QStringLiteral("tag") } }
            : resolveOption(tid, prop, v);
        m.insert(QStringLiteral("prop"), prop);
        m.insert(QStringLiteral("propName"), propNames.value(prop, prop));
        return m;
    };

    const pkm::OptionNeighborhood n = pkm::optionNeighborhood(m_objects, tid, key, value, props);
    QVariantList objects;
    for (const QString &id : n.objectIds) {
        const Object &o = m_objects[id];
        objects.append(QVariantMap{ { "id", id }, { "title", plainTitleFor(o) }, { "typeId", o.typeId } });
    }
    QVariantList related;
    for (const pkm::RelatedValue &r : n.related) {
        QVariantMap m = describe(r.prop, r.value);
        m.insert(QStringLiteral("objectIds"), r.objectIds);
        related.append(m);
    }
    return { { "typeId", tid }, { "center", describe(key, value) }, { "objects", objects }, { "related", related } };
}

bool Workspace::linkUnlinkedMention(const QString &targetId, const QVariantMap &match)
{
    const QString objectId = match.value(QStringLiteral("objectId")).toString();
    const QHash<QString, Object> objs = objectsWithEditors();
    if (!objs.contains(objectId) || !objs.contains(targetId))
        return false;
    Object next = objs.value(objectId);
    const pkm::UnlinkedMention m{ objectId, match.value(QStringLiteral("blockId")).toString(),
                                  match.value(QStringLiteral("runIndex")).toInt(), match.value(QStringLiteral("runOffset")).toInt(),
                                  match.value(QStringLiteral("length")).toInt(), QString() };
    bool changed = false;
    for (Block &b : next.blocks)
        if (b.id == m.blockId) {
            const Block linked = pkm::linkUnlinkedMention(b, m, targetId);
            changed = linked.runs.size() != b.runs.size();
            b = linked;
        }
    if (!changed)
        return false;
    saveObject(next);
    if (auto *ed = m_editors.value(objectId))
        ed->load(m_objects.value(objectId));
    emit objectUpdated(objectId);
    return true;
}

QVariantList Workspace::allTagsWithCounts() const
{
    struct TagEntry {
        QString id;
        QString name;
        int count = 0;
    };
    // Pass 1: register ONLY real Tag objects (o.typeId == TypeId::Tag).
    // Never invent phantom tags from web-link descriptions, legacy properties["tags"] strings,
    // or inline #hashtags (Tags.dc.html: "Cada etiqueta es un objeto").
    QHash<QString, TagEntry> entries; // keyed by tagKey(name)
    for (const Object &o : m_objects) {
        if (!o.trashedAt.isEmpty() || o.isTemplate() || o.typeId != TypeId::Tag)
            continue;
        const QString clean = QString(o.title).remove(QLatin1Char('#')).trimmed();
        if (clean.isEmpty())
            continue;
        const QString k = tagKey(clean);
        TagEntry &e = entries[k];
        e.id = o.id;
        e.name = clean;
    }

    // Pass 2: count non-trashed objects referencing each registered Tag object.
    for (const Object &o : m_objects) {
        if (!o.trashedAt.isEmpty() || o.isTemplate() || o.typeId == TypeId::Tag)
            continue;
        QSet<QString> seenInObj;
        for (const QString &raw : o.propertyStringList(QStringLiteral("tags"))) {
            const QString clean = QString(raw).remove(QLatin1Char('#')).trimmed();
            if (clean.isEmpty())
                continue;
            const QString k = tagKey(clean);
            if (entries.contains(k))
                seenInObj.insert(k);
        }
        for (const Block &b : o.blocks) {
            for (const Run &r : b.runs) {
                const QString clean = QString(r.tagName).remove(QLatin1Char('#')).trimmed();
                if (clean.isEmpty())
                    continue;
                const QString k = tagKey(clean);
                if (entries.contains(k))
                    seenInObj.insert(k);
            }
        }
        for (const QString &k : seenInObj) {
            auto it = entries.find(k);
            if (it != entries.end())
                ++it->count;
        }
    }

    QVariantList out;
    out.reserve(entries.size());
    for (auto it = entries.constBegin(); it != entries.constEnd(); ++it) {
        out.append(QVariantMap{
            { "id", it->id },
            { "name", it->name },
            { "color", tagColor(it->name) },
            { "count", it->count },
        });
    }
    std::sort(out.begin(), out.end(), [](const QVariant &a, const QVariant &b) {
        const auto am = a.toMap(), bm = b.toMap();
        if (am.value("count").toInt() != bm.value("count").toInt())
            return am.value("count").toInt() > bm.value("count").toInt();
        return am.value("name").toString().compare(bm.value("name").toString(), Qt::CaseInsensitive) < 0;
    });
    return out;
}

QVariantList Workspace::objectsForTag(const QString &tagName) const
{
    const QString clean = QString(tagName).remove(QLatin1Char('#')).trimmed();
    if (clean.isEmpty())
        return {};
    const QString wantKey = tagKey(clean);
    QList<Object> hits;
    for (const Object &o : m_objects) {
        if (!o.trashedAt.isEmpty() || o.isTemplate() || o.typeId == TypeId::Tag)
            continue;
        bool matched = false;
        for (const QString &raw : o.propertyStringList(QStringLiteral("tags"))) {
            if (tagKey(QString(raw).remove(QLatin1Char('#')).trimmed()) == wantKey) {
                matched = true;
                break;
            }
        }
        if (!matched) {
            for (const Block &b : o.blocks) {
                for (const Run &r : b.runs) {
                    const QString c = QString(r.tagName).remove(QLatin1Char('#')).trimmed();
                    if (!c.isEmpty() && tagKey(c) == wantKey) {
                        matched = true;
                        break;
                    }
                }
                if (matched)
                    break;
            }
        }
        if (matched)
            hits.append(o);
    }
    std::sort(hits.begin(), hits.end(), [](const Object &a, const Object &b) {
        return a.updatedAt > b.updatedAt;
    });
    QVariantList out;
    out.reserve(hits.size());
    for (const Object &o : hits)
        out.append(objectToVariant(o, viewFor(o), QString()));
    return out;
}

} // namespace pkm
