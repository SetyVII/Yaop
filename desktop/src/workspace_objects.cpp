// Workspace: object lifecycle (create, duplicate, change type, trash, pin) and object lists.
#include "workspace.h"
#include "objectops.h"
#include "textstats.h"
#include "syncpolicy.h"
#include <QClipboard>
#include <QGuiApplication>

#include "workspace_internal.h"

namespace pkm {

using namespace detail;

// ---------------------------------------------------------------------------
// Object CRUD
// ---------------------------------------------------------------------------
QString Workspace::createObject(const QString &typeId, const QString &title)
{
    Object obj;
    obj.id = newUuid();
    obj.typeId = normalizeTypeId(typeId.isEmpty() ? QString(TypeId::Note) : typeId);
    obj.title = title;
    obj.createdAt = QDateTime::currentDateTimeUtc().toString(Qt::ISODateWithMs);
    obj.updatedAt = obj.createdAt;
    obj.hlc = newHlc();
    obj.revision = 0;
    obj.syncStatus = QStringLiteral("local");
    obj.blocks.append(Block::makeParagraph(newUuid()));
    saveObject(obj);
    ++m_listRevision;
    emit objectListChanged();
    return obj.id;
}

QString Workspace::duplicateObject(const QString &id)
{
    auto it = m_objects.constFind(id);
    if (it == m_objects.constEnd())
        return {};
    Object src = it.value();
    if (auto *ed = m_editors.value(id)) { // unsaved edits travel with the copy
        src.blocks = ed->m_blocks;
        src.title = ed->m_title;
    }
    const QString now = QDateTime::currentDateTimeUtc().toString(Qt::ISODateWithMs);
    Object copy = pkm::duplicateObject(src, newUuid(), now, [] { return newUuid(); });
    if (copy.id.isEmpty())
        return {};
    copy.hlc = newHlc();
    saveObject(copy);
    ++m_listRevision;
    emit objectListChanged();
    return copy.id;
}

QVariantMap Workspace::previewTypeChange(const QString &id, const QString &toTypeId) const
{
    auto it = m_objects.constFind(id);
    if (it == m_objects.constEnd())
        return { { "error", QStringLiteral("not_found") } };
    const QString to = normalizeTypeId(toTypeId);
    const pkm::TypeChange r = pkm::changeObjectType(it.value(), to, typePropertyKeys(to));
    QVariantList loose;
    for (const QString &k : r.loose)
        loose.append(QVariantMap{ { "key", k } });
    return { { "error", r.error }, { "loose", loose }, { "properties", typeProperties(to) } };
}

bool Workspace::changeObjectType(const QString &id, const QString &toTypeId)
{
    auto it = m_objects.constFind(id);
    if (it == m_objects.constEnd())
        return false;
    Object src = it.value();
    if (auto *ed = m_editors.value(id)) {
        src.blocks = ed->m_blocks;
        src.title = ed->m_title;
    }
    const QString to = normalizeTypeId(toTypeId);
    if (!m_types.contains(to))
        return false;
    const pkm::TypeChange r = pkm::changeObjectType(src, to, typePropertyKeys(to));
    if (!r.error.isEmpty())
        return false;
    if (r.object.typeId == it.value().typeId)
        return true;
    saveObject(r.object); // stamps field_hlc.type_id (spec/merge.md)
    if (auto *ed = m_editors.value(id)) {
        ed->m_object.typeId = r.object.typeId;
        emit ed->typeChanged();
    }
    ++m_listRevision;
    emit objectListChanged();
    emit objectPropertiesChanged(id);
    return true;
}

int Workspace::moveBlocksToObject(const QString &fromId, const QStringList &blockIds, const QString &toId)
{
    auto fit = m_objects.constFind(fromId);
    auto tit = m_objects.constFind(toId);
    if (fit == m_objects.constEnd() || tit == m_objects.constEnd())
        return 0;
    auto withEditor = [this](Object o) {
        if (auto *ed = m_editors.value(o.id)) { // unsaved edits are part of what moves
            o.blocks = ed->m_blocks;
            o.title = ed->m_title;
        }
        return o;
    };
    const pkm::BlockMove r = pkm::moveBlocksToObject(withEditor(fit.value()), withEditor(tit.value()),
                                                     blockIds, [] { return newUuid(); });
    if (r.moved == 0)
        return 0;
    saveObject(r.from);
    saveObject(r.to);
    for (const QString &id : { fromId, toId })
        if (auto *ed = m_editors.value(id))
            ed->load(m_objects.value(id));
    emit objectUpdated(fromId);
    emit objectUpdated(toId);
    return r.moved;
}

// One object as the user sees it now: the stored copy with its open editor's unsaved blocks.
// O(1); use it instead of objectsWithEditors() when only this object is needed.
std::optional<Object> Workspace::currentObject(const QString &id) const
{
    const auto it = m_objects.constFind(id);
    if (it == m_objects.constEnd())
        return std::nullopt;
    Object o = it.value();
    if (auto *ed = m_editors.value(id)) {
        o.blocks = ed->m_blocks;
        o.title = ed->m_title;
    }
    return o;
}

QHash<QString, Object> Workspace::objectsWithEditors() const
{
    QHash<QString, Object> objs = m_objects;
    for (auto it = m_editors.constBegin(); it != m_editors.constEnd(); ++it)
        if (objs.contains(it.key()) && it.value()) {
            objs[it.key()].blocks = it.value()->m_blocks;
            objs[it.key()].title = it.value()->m_title;
        }
    return objs;
}

QVariantMap Workspace::objectStats(const QString &id) const
{
    const std::optional<Object> cur = currentObject(id);
    if (!cur)
        return {};
    const Object &o = *cur;
    const pkm::TextStats s = pkm::textStats(o.blocks);
    return { { "words", s.words }, { "sentences", s.sentences }, { "paragraphs", s.paragraphs },
             { "characters", s.characters }, { "createdAt", o.createdAt }, { "updatedAt", o.updatedAt } };
}

void Workspace::deleteObject(const QString &id)
{
    auto it = m_objects.find(id);
    if (it == m_objects.end())
        return;
    const QString nowIso = QDateTime::currentDateTimeUtc().toString(Qt::ISODateWithMs);
    it.value().updatedAt = nowIso;
    it.value().hlc = newHlc();
    if (it.value().trashedAt.isEmpty()) {
        it.value().trashedAt = nowIso;
        // the tombstone carries its own stamp so a later restore wins (spec/merge.md §Stamp 2)
        it.value().fieldHlc.insert(QStringLiteral("trashed_at"), it.value().hlc);
    }
    ++it.value().revision;
    it.value().syncStatus = QStringLiteral("pending");
    m_store->putObject(it.value());
    // yaop-sync/1 has no delete action: the tombstone IS the trashed
    // object state (kind obj), like on mobile; the merge propagates it.
    m_store->dequeueOpsFor(id);
    m_store->queueOp(newSyncOpId(), it.value().id, it.value().toJson(true));
    m_pendingCount = m_store->pendingOpCount();
    emit syncStateChanged();
    closeObject(id);
    refreshViews();
    ++m_listRevision;
    emit objectListChanged();
    syncNow();
}

void Workspace::restoreObject(const QString &id)
{
    auto it = m_objects.find(id);
    if (it == m_objects.end() || it.value().trashedAt.isEmpty())
        return;
    it.value().trashedAt.clear();
    it.value().updatedAt = QDateTime::currentDateTimeUtc().toString(Qt::ISODateWithMs);
    it.value().hlc = newHlc();
    it.value().fieldHlc.insert(QStringLiteral("trashed_at"), it.value().hlc);
    ++it.value().revision;
    it.value().syncStatus = QStringLiteral("pending");
    m_store->putObject(it.value());
    m_store->dequeueOpsFor(id);
    m_store->queueOp(newSyncOpId(), it.value().id, it.value().toJson(true));
    m_pendingCount = m_store->pendingOpCount();
    emit syncStateChanged();
    refreshViews();
    ++m_listRevision;
    emit objectListChanged();
    syncNow();
}

void Workspace::renameObject(const QString &objectId, const QString &title)
{
    auto it = m_objects.find(objectId);
    const QString t = title.trimmed();
    if (it == m_objects.end() || t.isEmpty() || it.value().title == t)
        return;
    Object next = it.value();
    if (auto *ed = m_editors.value(objectId)) {
        next.blocks = ed->m_blocks;
        ed->setTitle(t);
    }
    next.title = t;
    next.titleRuns = QJsonArray();
    saveObject(next);
    notifyObjectListChanged();
}

int Workspace::purgeExpiredTrash()
{
    if (!m_store)
        return 0;
    const QDateTime now = QDateTime::currentDateTimeUtc();
    const QSet<QString> queued = pendingObjectIds();
    QStringList doomed;
    for (auto it = m_objects.cbegin(); it != m_objects.cend(); ++it) {
        if (syncpolicy::canPurgeTrashed(it.value().trashedAt, it.value().syncStatus, queued.contains(it.key()), now))
            doomed << it.key();
    }
    if (doomed.isEmpty())
        return 0;
    ListBatchScope batch(this);
    for (const QString &id : doomed) {
        closeObject(id);
        m_objects.remove(id);
        m_store->removeObject(id);
    }
    refreshViews();
    notifyObjectListChanged();
    return int(doomed.size());
}

void Workspace::togglePinned(const QString &id)
{
    auto it = m_objects.find(id);
    if (it == m_objects.end())
        return;
    Object next = it.value();
    QJsonObject props = next.properties;
    const bool pinned = props.value(QLatin1String("pinned")).toBool();
    if (pinned)
        props.remove(QStringLiteral("pinned"));
    else
        props.insert(QStringLiteral("pinned"), true);
    next.properties = props;
    saveObject(next);
    ++m_listRevision;
    emit objectListChanged();
}

// ---------------------------------------------------------------------------
// Queries for QML (local: search index, backlinks table, in-memory views)
// ---------------------------------------------------------------------------
Workspace::ObjectView Workspace::viewFor(const Object &o) const
{
    ObjectView v;
    v.id = o.id;
    v.typeId = o.typeId;
    v.title = o.title.isEmpty() ? QStringLiteral("Untitled") : o.title;
    v.updatedAt = o.updatedAt;
    v.pinned = o.isPinned() || o.properties.value(QLatin1String("pinned")).toBool();
    v.trashed = !o.trashedAt.isEmpty();
    v.isTask = o.typeId == TypeId::Task;
    v.taskDone = taskDoneFor(o);
    v.dueDate = dueDateFor(o);
    return v;
}

QVariantMap Workspace::objectSummary(const QString &id) const
{
    auto it = m_objects.find(id);
    if (it == m_objects.end())
        return {};
    return objectToVariant(it.value(), viewFor(it.value()), QString());
}

QVariantList Workspace::recentObjects(int limit) const
{
    QVector<QPair<QString, QString>> pairs;
    pairs.reserve(m_objects.size());
    for (const Object &o : m_objects) {
        if (!o.trashedAt.isEmpty() || o.isTemplate())
            continue;
        pairs.append(qMakePair(o.updatedAt, o.id));
    }
    std::sort(pairs.begin(), pairs.end(), std::greater<QPair<QString, QString>>());
    QVariantList out;
    for (int i = 0; i < pairs.size() && i < limit; ++i) {
        auto it = m_objects.find(pairs[i].second);
        if (it != m_objects.end())
            out.append(objectToVariant(it.value(), viewFor(it.value()), QString()));
    }
    return out;
}

QVariantList Workspace::pinnedObjects(int limit) const
{
    QVector<const Object *> found;
    for (const Object &o : m_objects)
        if (o.trashedAt.isEmpty() && o.isPinned())
            found.append(&o);
    sortByCreated(found);
    QVariantList out;
    for (const Object *o : found) {
        if (out.size() >= limit)
            break;
        out.append(objectToVariant(*o, viewFor(*o), QString()));
    }
    return out;
}

QVariantList Workspace::trashedObjects() const
{
    QList<Object> list;
    for (const Object &o : m_objects) {
        if (!o.trashedAt.isEmpty())
            list.append(o);
    }
    std::sort(list.begin(), list.end(), [](const Object &a, const Object &b) {
        return a.trashedAt > b.trashedAt;
    });
    QVariantList out;
    out.reserve(list.size());
    for (const Object &o : list)
        out.append(objectToVariant(o, viewFor(o), QString()));
    return out;
}

QVariantList Workspace::objectsByType(const QString &typeId, int limit) const
{
    QVector<const Object *> found;
    for (const Object &o : m_objects) {
        if (!o.trashedAt.isEmpty() || o.typeId != typeId || o.isTemplate())
            continue; // templates live in their own tab (templatesFor), like queries skip them
        found.append(&o);
    }
    sortByCreated(found);
    QVariantList out;
    for (const Object *o : found) {
        if (limit > 0 && out.size() >= limit)
            break;
        out.append(objectToVariant(*o, viewFor(*o), QString()));
    }
    return out;
}

QString Workspace::clipboardText() const
{
    if (const QClipboard *cb = QGuiApplication::clipboard())
        return cb->text().trimmed();
    return {};
}

void Workspace::copyTextToClipboard(const QString &text) const
{
    if (QClipboard *cb = QGuiApplication::clipboard())
        cb->setText(text);
}

bool Workspace::copyBlockReference(const QString &objectId, const QString &blockId) const
{
    if (objectId.isEmpty() || blockId.isEmpty())
        return false;
    copyTextToClipboard(QStringLiteral("yaop://object/") + objectId + QLatin1Char('#') + blockId);
    return true;
}
} // namespace pkm

