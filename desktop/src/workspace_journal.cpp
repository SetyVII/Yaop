// Workspace: the journal, the review inbox, tasks, project progress and habits.
#include "workspace.h"
#include "journalday.h"
#include "workspace_internal.h"


namespace pkm {

using namespace detail;

bool Workspace::taskDoneFor(const Object &o)
{
    const QJsonValue status = o.properties.value(QLatin1String("status"));
    const QString s = status.isString() ? status.toString() : QString();
    return normalizeTaskStatus(s) == QLatin1String("done");
}

QString Workspace::dueDateFor(const Object &o)
{
    const QJsonValue v = o.properties.value(QLatin1String("due_date"));
    if (v.isString())
        return v.toString();
    const QJsonValue date = o.properties.value(QLatin1String("date"));
    return date.isString() ? date.toString() : QString();
}

QVariantMap Workspace::projectProgress(const QString &projectId) const
{
    int done = 0, total = 0, notes = 0, people = 0;
    if (projectId.isEmpty() || !m_objects.contains(projectId))
        return QVariantMap{ { "done", 0 }, { "total", 0 }, { "notes", 0 }, { "people", 0 } };
    QSet<QString> linkedIds;
    // Outgoing mentions & embeds from the project itself
    const Object &proj = m_objects.value(projectId);
    for (const Block &b : proj.blocks) {
        if (!b.objectId.isEmpty())
            linkedIds.insert(b.objectId);
        for (const Run &r : b.runs)
            if (!r.objectId.isEmpty())
                linkedIds.insert(r.objectId);
    }
    // Incoming links from other objects mentioning this project
    for (const Object &o : m_objects) {
        if (o.id == projectId || !o.trashedAt.isEmpty() || o.isTemplate())
            continue;
        bool mentionsProj = false;
        for (const Block &b : o.blocks) {
            if (b.objectId == projectId) {
                mentionsProj = true;
                break;
            }
            for (const Run &r : b.runs) {
                if (r.objectId == projectId) {
                    mentionsProj = true;
                    break;
                }
            }
            if (mentionsProj)
                break;
        }
        if (mentionsProj)
            linkedIds.insert(o.id);
    }
    for (const QString &id : linkedIds) {
        auto it = m_objects.find(id);
        if (it == m_objects.end() || !it->trashedAt.isEmpty() || it->isTemplate())
            continue;
        if (it->typeId == TypeId::Task) {
            ++total;
            if (viewFor(*it).taskDone)
                ++done;
        } else if (it->typeId == TypeId::Note) {
            ++notes;
        } else if (it->typeId == TypeId::Person) {
            ++people;
        }
    }
    return QVariantMap{ { "done", done }, { "total", total }, { "notes", notes }, { "people", people } };
}

QVariantList Workspace::inbox() const
{
    QVariantList out;
    for (const Object &o : m_objects) {
        const QJsonValue v = o.properties.value(QStringLiteral("reviewed"));
        if (!v.isBool() || v.toBool() || !o.trashedAt.isEmpty() || o.isTemplate())
            continue;
        QVariantMap m = objectSummary(o.id);
        m.insert(QStringLiteral("url"), o.propertyString(QStringLiteral("url")));
        m.insert(QStringLiteral("domain"), QUrl(o.propertyString(QStringLiteral("url"))).host());
        m.insert(QStringLiteral("description"), o.propertyString(QStringLiteral("description")));
        m.insert(QStringLiteral("category"), o.propertyString(QStringLiteral("category")));
        m.insert(QStringLiteral("reviewed"), false);
        out.append(m);
    }
    std::sort(out.begin(), out.end(), [](const QVariant &a, const QVariant &b) {
        const QVariantMap ma = a.toMap(), mb = b.toMap();
        const QString ua = ma.value(QStringLiteral("updatedAt")).toString();
        const QString ub = mb.value(QStringLiteral("updatedAt")).toString();
        return ua != ub ? ua > ub : ma.value(QStringLiteral("id")).toString() < mb.value(QStringLiteral("id")).toString();
    });
    return out;
}

QVariantList Workspace::reviewedItems(int limit) const
{
    QVariantList out;
    for (const Object &o : m_objects) {
        const QJsonValue v = o.properties.value(QStringLiteral("reviewed"));
        if (!v.isBool() || !v.toBool() || !o.trashedAt.isEmpty() || o.isTemplate())
            continue;
        QVariantMap m = objectSummary(o.id);
        m.insert(QStringLiteral("url"), o.propertyString(QStringLiteral("url")));
        m.insert(QStringLiteral("domain"), QUrl(o.propertyString(QStringLiteral("url"))).host());
        m.insert(QStringLiteral("description"), o.propertyString(QStringLiteral("description")));
        m.insert(QStringLiteral("category"), o.propertyString(QStringLiteral("category")));
        m.insert(QStringLiteral("reviewed"), true);
        out.append(m);
    }
    std::sort(out.begin(), out.end(), [](const QVariant &a, const QVariant &b) {
        const QVariantMap ma = a.toMap(), mb = b.toMap();
        const QString ua = ma.value(QStringLiteral("updatedAt")).toString();
        const QString ub = mb.value(QStringLiteral("updatedAt")).toString();
        return ua != ub ? ua > ub : ma.value(QStringLiteral("id")).toString() < mb.value(QStringLiteral("id")).toString();
    });
    if (limit > 0 && out.size() > limit)
        out = out.mid(0, limit);
    return out;
}

void Workspace::markReviewed(const QString &id)
{
    auto it = m_objects.find(id);
    if (it == m_objects.end())
        return;
    Object next = it.value();
    if (auto *ed = m_editors.value(id)) {
        next.blocks = ed->m_blocks;
        next.title = ed->m_title;
    }
    next.properties.insert(QStringLiteral("reviewed"), true);
    saveObject(next);
    if (auto *ed = m_editors.value(id))
        ed->m_object.properties = next.properties;
    emit objectPropertiesChanged(id);
}

QVariantList Workspace::habits() const
{
    QVector<const Object *> found;
    for (const Object &o : m_objects)
        if (o.typeId == QLatin1String("habit") && o.trashedAt.isEmpty() && !o.isTemplate())
            found.append(&o);
    sortByCreated(found);
    QVariantList out;
    for (const Object *op : found)
        out.append(habitView(*op));
    return out;
}

QVariantMap Workspace::habitView(const Object &o)
{
    QVariantMap h;
    h.insert(QStringLiteral("id"), o.id);
    h.insert(QStringLiteral("title"), o.title);
    h.insert(QStringLiteral("emoji"), o.icon().emoji);
    QVariantMap rec;
    for (auto it = o.properties.constBegin(); it != o.properties.constEnd(); ++it) {
        const QString k = it.key();
        if (k.startsWith(QLatin1String("d:")))
            rec.insert(k.mid(2), it.value().toVariant());
        else if (k.startsWith(QLatin1String("habit_")))
            h.insert(k.mid(6), it.value().toVariant());
    }
    h.insert(QStringLiteral("rec"), rec);
    return h;
}

void Workspace::setHabitDay(const QString &habitId, const QString &isoDate, const QVariant &value)
{
    auto it = m_objects.find(habitId);
    if (it == m_objects.end() || it.value().typeId != QLatin1String("habit"))
        return;
    Object next = it.value();
    if (auto *ed = m_editors.value(habitId)) {
        next.blocks = ed->m_blocks;
        next.title = ed->m_title;
    }
    const QString key = QStringLiteral("d:") + isoDate;
    if (!value.isValid() || value.isNull())
        next.properties.remove(key);
    else if (value.typeId() == QMetaType::Bool)
        next.properties.insert(key, value.toBool());
    else if (value.typeId() == QMetaType::QString)
        next.properties.insert(key, value.toString());
    else
        next.properties.insert(key, value.toDouble());
    saveObject(next);
    if (auto *ed = m_editors.value(habitId))
        ed->m_object.properties = next.properties;
    emit objectPropertiesChanged(habitId);
}

QVariantList Workspace::tasksFor(const QString &scope) const
{
    const QString today = todayIso();
    const bool done = scope == QLatin1String("done");
    struct Row { const Object *o; ObjectView v; };
    QVector<Row> rows;
    for (const Object &o : m_objects) {
        if (o.typeId != TypeId::Task || !o.trashedAt.isEmpty())
            continue;
        ObjectView v = viewFor(o);
        if (done != v.taskDone)
            continue;
        if (scope == QLatin1String("today") && v.dueDate > today)
            continue;
        if (scope == QLatin1String("upcoming") && v.dueDate <= today)
            continue;
        rows.append({ &o, std::move(v) });
    }
    // Open tasks: soonest due first, undated last, then oldest. Done: last finished first.
    std::sort(rows.begin(), rows.end(), [done](const Row &a, const Row &b) {
        if (done && a.o->updatedAt != b.o->updatedAt)
            return a.o->updatedAt > b.o->updatedAt;
        if (!done && a.v.dueDate != b.v.dueDate) {
            if (a.v.dueDate.isEmpty() || b.v.dueDate.isEmpty())
                return b.v.dueDate.isEmpty();
            return a.v.dueDate < b.v.dueDate;
        }
        return a.o->createdAt != b.o->createdAt ? a.o->createdAt < b.o->createdAt : a.o->id < b.o->id;
    });
    QVariantList out;
    out.reserve(rows.size());
    for (const Row &r : rows)
        out.append(objectToVariant(*r.o, r.v, QString()));
    return out;
}

QString Workspace::journalLocalFor(const QString &isoDate)
{
    for (const Object &o : m_objects) {
        if (o.typeId == TypeId::Journal
            && o.propertyString(QStringLiteral("date")) == isoDate)
            return o.id;
    }
    return {};
}

QString Workspace::journalFor(const QString &isoDate)
{
    const QString local = journalLocalFor(isoDate);
    if (!local.isEmpty())
        return local;
    // Deterministic id (spec §15.1 in spirit): two devices offline create the
    // same daily and the merge reconciles them.
    Object j;
    j.id = QStringLiteral("daily-") + isoDate;
    j.typeId = TypeId::Journal;
    j.title = QStringLiteral("Journal ") + isoDate;
    j.properties.insert(QStringLiteral("date"), isoDate);
    j.createdAt = QDateTime::currentDateTimeUtc().toString(Qt::ISODateWithMs);
    j.updatedAt = j.createdAt;
    j.blocks.append(Block::makeParagraph(newUuid()));
    saveObject(j);
    emit journalReady(j.id, isoDate);
    return j.id;
}

void Workspace::completeTask(const QString &id)
{
    auto it = m_objects.find(id);
    if (it == m_objects.end())
        return;
    Object next = it.value();
    QJsonObject props = next.properties;
    props.insert(QStringLiteral("status"), QJsonValue(QStringLiteral("done")));
    next.properties = props;
    saveObject(next);
    emit taskCompleted(id);
    ++m_listRevision;
    emit objectListChanged();
}

QString Workspace::journalToday() const
{
    int start = 0;
    auto it = m_objects.find(QString::fromLatin1(journalday::kVaultSettingsId));
    if (it != m_objects.end())
        start = journalday::dayStartsAtOf(it.value().properties.value(QLatin1String("day_starts_at")));
    return journalday::dateOf(QDateTime::currentDateTime(), start);
}

} // namespace pkm
