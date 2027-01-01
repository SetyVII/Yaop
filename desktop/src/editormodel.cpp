// EditorModel: the list model the QML editor binds to. Loading, roles, incremental updates,
// undo/redo, autosave, the title and rich text read back from the QML documents.
#include "editormodel.h"
#include "blockops.h"
#include "workspace.h"
#include <QJsonDocument>

namespace pkm {

namespace {

QString numberLabelFor(const Block &b)
{
    if (b.type == BlockType::NumberedList)
        return QStringLiteral("%1.").arg(b.number);
    if (b.type == BlockType::AlphabeticList)
        return QStringLiteral("%1.").arg(alphabeticFromInt(b.number));
    if (b.type == BlockType::RomanList)
        return QStringLiteral("%1.").arg(romanFromInt(b.number).toLower());
    return {};
}

QString blockCssColor(const QString &name)
{
    if (name.isEmpty())
        return {};
    return span::paletteHex(name).name();
}

} // namespace

namespace {
bool runsEquivalent(const QVector<Run> &a, const QVector<Run> &b);
} // namespace

EditorModel::EditorModel(Workspace *ws, QObject *parent)
    : QAbstractListModel(parent)
    , m_ws(ws)
{
}

EditorModel::~EditorModel()
{
    flushNow();
}

void EditorModel::load(const Object &object)
{
    beginResetModel();
    m_object = object;
    m_blocks = object.blocks;
    // Mentions read their target's current title, so a rename shows here too; the refreshed
    // labels are saved with the next flush of this object.
    if (m_ws) {
        blockops::refreshMentionLabels(m_blocks, [this](const QString &id) {
            const Object *target = m_ws->objectPtr(id);
            return target ? target->title : QString();
        });
    }
    m_title = object.title;
    m_selected.clear();
    if (m_blocks.isEmpty())
        m_blocks.append(Block::makeParagraph(newUuid()));
    m_dirty = false;
    m_history.reset(makeEditState(m_blocks, m_title));
    rebuildVisible();
    endResetModel();
    emit historyChanged();
    emit titleChanged();
    emit coverChanged();
    emit metaChanged();
    emit dirtyChanged();
    emit structureChanged();
    emit selectionChanged();
}

// ---------------------------------------------------------------------------
// Model plumbing
// ---------------------------------------------------------------------------
int EditorModel::rowCount(const QModelIndex &parent) const
{
    return parent.isValid() ? 0 : int(m_visible.size());
}

int EditorModel::visibleRowToBlockIndex(int row) const
{
    if (row < 0 || row >= m_visible.size())
        return -1;
    const int idx = m_visible[row].blockIndex;
    return (idx >= 0 && idx < m_blocks.size()) ? idx : -1;
}

int EditorModel::blockIdToVisibleRow(const QString &id) const
{
    for (int i = 0; i < m_visible.size(); ++i) {
        const int idx = m_visible[i].blockIndex;
        if (idx >= 0 && idx < m_blocks.size() && m_blocks[idx].id == id)
            return i;
    }
    return -1;
}

QHash<int, QByteArray> EditorModel::roleNames() const
{
    static const QHash<int, QByteArray> roles{
        { BlockIdRole, "blockId" },         { TypeRole, "blockType" },
        { HtmlRole, "richTextHtml" },       { PlainTextRole, "plainText" },
        { IndentRole, "indentLevel" },      { CheckedRole, "checked" },
        { ExpandedRole, "expanded" },       { LevelRole, "headingLevel" },
        { NumberRole, "number" },          { NumberLabelRole, "numberLabel" },
        { CalloutTypeRole, "calloutType" }, { EmojiRole, "calloutEmoji" },
        { LanguageRole, "language" },      { CodeRoleText, "codeText" },
        { LatexRole, "latex" },            { RowsRole, "rows" },
        { AlignRole, "align" },            { AssetIdRole, "assetId" },
        { AssetPathRole, "assetPath" },     { AssetKindRole, "assetKind" },
        { WidthPercentRole, "widthPercent" }, { DurationRole, "durationSeconds" },
        { PageCountRole, "pageCount" },    { LastReadPageRole, "lastReadPage" },
        { FileNameRole, "fileName" },      { UrlRole, "url" },
        { BookmarkTitleRole, "bookmarkTitle" }, { BookmarkDescRole, "bookmarkDesc" },
        { DomainRole, "domain" },          { ThumbnailUrlRole, "thumbnailUrl" },
        { FaviconUrlRole, "faviconUrl" },  { ColorRole, "blockColorName" },
        { ObjectEmbedRole, "embedTarget" }, { EmbedViewModeRole, "viewMode" },
        { BlockColorHexRole, "blockColorHex" }, { FirstInGroupRole, "firstInGroup" },
        { LastInGroupRole, "lastInGroup" }, { HiddenChildrenRole, "hiddenChildren" },
        { SelectedRole, "selected" },      { HasMentionRole, "hasMention" },
        { IsGroupedRole, "isGrouped" },
    };
    return roles;
}

QVariant EditorModel::data(const QModelIndex &index, int role) const
{
    const int row = index.row();
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return {};
    const Block &b = m_blocks[idx];
    switch (role) {
    case BlockIdRole:
        return b.id;
    case TypeRole:
        return b.type;
    case HtmlRole: {
        if (!b.isTextual() && b.type != BlockType::Image && b.type != BlockType::Audio)
            return {};
        return span::runsToHtml(b.runs);
    }
    case PlainTextRole:
        return b.plainText();
    case IndentRole:
        return b.indentLevel;
    case CheckedRole:
        return b.checked;
    case ExpandedRole:
        return b.expanded;
    case LevelRole:
        return b.level;
    case NumberRole:
        return b.isSequencedList() ? b.number : 0;
    case NumberLabelRole:
        return numberLabelFor(b);
    case CalloutTypeRole:
        return b.calloutType;
    case EmojiRole:
        return b.emoji;
    case LanguageRole:
        return b.language;
    case CodeRoleText:
        return b.type == BlockType::Code ? b.text : QString();
    case LatexRole:
        return b.type == BlockType::Math ? b.latex : QString();
    case RowsRole: {
        if (b.type != BlockType::Table)
            return {};
        QVariantList rows;
        for (const QStringList &r : b.rows) {
            QVariantList cells;
            for (const QString &c : r)
                cells.append(c);
            rows.append(QVariant(cells));
        }
        return rows;
    }
    case AlignRole: {
        if (b.type != BlockType::Table)
            return {};
        QStringList out;
        for (const QString &alt : b.align)
            out.append(alt.isEmpty() ? QStringLiteral("left") : alt);
        return out;
    }
    case AssetIdRole:
        return b.assetId;
    case AssetPathRole: {
        if (b.assetId.isEmpty())
            return {};
        Workspace *ws = const_cast<Workspace *>(m_ws);
        ws->ensureAsset(b.assetId);
        return ws->assetLocalPath(b.assetId);
    }
    case AssetKindRole:
        if (b.type == BlockType::Image)
            return QStringLiteral("image");
        else if (b.type == BlockType::Audio)
            return QStringLiteral("audio");
        else if (b.type == BlockType::Pdf)
            return QStringLiteral("pdf");
        return {};
    case WidthPercentRole:
        return b.widthPercent > 0 ? b.widthPercent : 1.0;
    case DurationRole: {
        if (b.durationSeconds > 0)
            return b.durationSeconds;
        // Synced blocks may lack the duration; probe the cached asset once.
        if (m_ws && !b.assetId.isEmpty())
            return m_ws->assetDurationSeconds(b.assetId);
        return 0.0;
    }
    case PageCountRole:
        return b.pageCount;
    case LastReadPageRole:
        return b.lastReadPage;
    case FileNameRole:
        return b.fileName;
    case UrlRole:
        return b.url;
    case BookmarkTitleRole:
        return b.title;
    case BookmarkDescRole:
        return b.description;
    case DomainRole:
        return b.domain;
    case ThumbnailUrlRole:
        return b.thumbnailUrl;
    case FaviconUrlRole:
        return b.faviconUrl;
    case ObjectEmbedRole:
        return b.objectId;
    case EmbedViewModeRole:
        return b.viewMode;
    case ColorRole:
        return b.blockColor;
    case BlockColorHexRole:
        return blockCssColor(b.blockColor);
    case FirstInGroupRole:
        return m_visible[row].firstInGroup;
    case LastInGroupRole:
        return m_visible[row].lastInGroup;
    case HiddenChildrenRole:
        return m_visible[row].hiddenChildren;
    case SelectedRole:
        return m_selected.contains(b.id);
    case HasMentionRole: {
        for (const Run &r : b.runs)
            if (!r.objectId.isEmpty() || !r.date.isEmpty() || !r.tagId.isEmpty())
                return true;
        return false;
    }
    case IsGroupedRole:
        return !b.groupId.isEmpty();
    }
    return {};
}

void EditorModel::rebuildVisible()
{
    m_visible.clear();
    const auto entries = blockops::visibleEntries(m_blocks, m_selected);
    m_visible.reserve(entries.size());
    for (const auto &e : entries) {
        VisibleRow row;
        row.blockIndex = e.index;
        row.firstInGroup = e.firstInGroup;
        row.lastInGroup = e.lastInGroup;
        row.hiddenChildren = e.hiddenChildren;
        m_visible.append(row);
    }
}

void EditorModel::applyCollapseAwareReset()
{
    beginResetModel();
    rebuildVisible();
    endResetModel();
    emit structureChanged();
}

void EditorModel::applyIncrementalBlocks(const Blocks &nextBlocks, const QVector<int> &hintRoles)
{
    const auto nextEntries = blockops::visibleEntries(nextBlocks, m_selected);
    const int oldCount = int(m_visible.size());
    const int newCount = int(nextEntries.size());
    auto visibleId = [&](int row) -> QString {
        const int idx = visibleRowToBlockIndex(row);
        return idx >= 0 ? m_blocks.at(idx).id : QString();
    };

    auto rolesOrAll = hintRoles;

    if (oldCount == newCount) {
        bool sameIds = true;
        for (int i = 0; i < oldCount; ++i) {
            if (visibleId(i) != nextBlocks[nextEntries[i].index].id) {
                sameIds = false;
                break;
            }
        }
        if (sameIds) {
            m_blocks = nextBlocks;
            rebuildVisible();
            if (oldCount > 0)
                emit dataChanged(index(0), index(oldCount - 1), rolesOrAll);
            emit structureChanged();
            return;
        }
    }

    if (newCount == oldCount + 1) {
        int insertAt = oldCount;
        for (int i = 0; i < oldCount; ++i) {
            if (visibleId(i) != nextBlocks[nextEntries[i].index].id) {
                insertAt = i;
                break;
            }
        }
        bool tailMatches = true;
        for (int i = insertAt; i < oldCount; ++i) {
            if (visibleId(i) != nextBlocks[nextEntries[i + 1].index].id) {
                tailMatches = false;
                break;
            }
        }
        if (tailMatches) {
            beginInsertRows(QModelIndex(), insertAt, insertAt);
            m_blocks = nextBlocks;
            rebuildVisible();
            endInsertRows();
            if (insertAt > 0)
                emit dataChanged(index(insertAt - 1), index(insertAt - 1), rolesOrAll);
            if (insertAt + 1 < newCount)
                emit dataChanged(index(insertAt + 1), index(newCount - 1),
                                 { NumberRole, NumberLabelRole, FirstInGroupRole, LastInGroupRole });
            emit structureChanged();
            return;
        }
    }

    if (newCount == oldCount - 1 && oldCount > 0) {
        int removeAt = oldCount - 1;
        for (int i = 0; i < newCount; ++i) {
            if (visibleId(i) != nextBlocks[nextEntries[i].index].id) {
                removeAt = i;
                break;
            }
        }
        bool tailMatches = true;
        for (int i = removeAt; i < newCount; ++i) {
            if (visibleId(i + 1) != nextBlocks[nextEntries[i].index].id) {
                tailMatches = false;
                break;
            }
        }
        if (tailMatches) {
            beginRemoveRows(QModelIndex(), removeAt, removeAt);
            m_blocks = nextBlocks;
            rebuildVisible();
            endRemoveRows();
            if (removeAt > 0 && removeAt - 1 < newCount)
                emit dataChanged(index(removeAt - 1), index(removeAt - 1), rolesOrAll);
            if (removeAt < newCount)
                emit dataChanged(index(removeAt), index(newCount - 1),
                                 { NumberRole, NumberLabelRole, FirstInGroupRole, LastInGroupRole });
            emit structureChanged();
            return;
        }
    }

    beginResetModel();
    m_blocks = nextBlocks;
    rebuildVisible();
    endResetModel();
    emit structureChanged();
}

void EditorModel::refreshRowsFrom(int start)
{
    // Full re-sync is simple and robust for typical note sizes; QML flicker is
    // avoided because delegates are keyed by blockId and content unchanged.
    applyCollapseAwareReset();
}

QVariantList EditorModel::outline() const
{
    QVariantList out;
    for (const Block &b : m_blocks) {
        if (b.type != BlockType::Heading)
            continue;
        QVariantMap item;
        item.insert("id", b.id);
        item.insert("level", b.level);
        item.insert("text", runsToPlainText(b.runs));
        int row = blockIdToVisibleRow(b.id);
        item.insert("visible", row >= 0);
        out.append(item);
    }
    return out;
}

void EditorModel::setFocus(const QString &blockId, int pos)
{
    m_focusBlockId = blockId;
    m_focusPosition = pos;
    emit focusChanged();
}

void EditorModel::clearFocusTarget(const QString &blockId)
{
    if (m_focusBlockId == blockId) {
        m_focusBlockId.clear();
        m_focusPosition = 0;
    }
}

void EditorModel::pullDoc(int idx, QQuickTextDocument *doc)
{
    if (!doc || idx < 0 || idx >= m_blocks.size() || !m_blocks[idx].isTextual())
        return;
    const QVector<Run> runs = runsFromDoc(doc);
    if (runsEquivalent(m_blocks[idx].runs, runs))
        return;
    m_blocks[idx].runs = runs;
    markDirty();
}

bool EditorModel::undo()
{
    if (!m_history.canUndo())
        return false;
    const EditState from = m_history.current();
    showEditState(m_history.undo());
    const auto f = editFocus(from, m_history.current());
    if (!f.first.isEmpty())
        setFocus(f.first, f.second);
    emit historyChanged();
    return true;
}

bool EditorModel::redo()
{
    if (!m_history.canRedo())
        return false;
    const EditState from = m_history.current();
    showEditState(m_history.redo());
    const auto f = editFocus(from, m_history.current());
    if (!f.first.isEmpty())
        setFocus(f.first, f.second);
    emit historyChanged();
    return true;
}

void EditorModel::showEditState(const EditState &to)
{
    const Blocks before = m_blocks;
    m_restoring = true;
    m_selected.clear();
    applyIncrementalBlocks(to.blocks);
    // Live documents keep their own text: reload the ones whose content changed.
    for (const Block &b : m_blocks) {
        if (!b.isTextual())
            continue;
        const auto it = std::find_if(before.cbegin(), before.cend(),
                                     [&](const Block &o) { return o.id == b.id; });
        if (it == before.cend() || !runsEquivalent(it->runs, b.runs) || it->type != b.type)
            emit blockHtmlReplaced(b.id);
    }
    if (m_title != to.title) {
        m_title = to.title;
        emit titleChanged();
    }
    markDirty();
    m_restoring = false;
    emit selectionChanged();
}

void EditorModel::markDirty()
{
    if (!m_restoring && m_history.record(makeEditState(m_blocks, m_title), QDateTime::currentMSecsSinceEpoch()))
        emit historyChanged();
    if (!m_dirty) {
        m_dirty = true;
        emit dirtyChanged();
    }
    scheduleSave();
}

void EditorModel::scheduleSave(int ms)
{
    if (m_saveTimerId)
        killTimer(m_saveTimerId);
    m_saveTimerId = startTimer(ms);
}

void EditorModel::timerEvent(QTimerEvent *event)
{
    if (event->timerId() == m_saveTimerId) {
        killTimer(m_saveTimerId);
        m_saveTimerId = 0;
        flushNow();
    }
    QAbstractListModel::timerEvent(event);
}

void EditorModel::flushNow()
{
    if (m_saveTimerId) {
        killTimer(m_saveTimerId);
        m_saveTimerId = 0;
    }
    if (m_ws && m_ws->shuttingDown())
        return;
    commitObjectToWorkspace();
}

void EditorModel::commitObjectToWorkspace()
{
    if (!m_ws)
        return;
    // Start from the workspace's current state (it may hold a merged remote change made while
    // this editor had unsaved edits) and lay the editor's own fields over it.
    const Object *current = m_ws->objectPtr(m_object.id);
    Object obj = current ? *current : m_object;
    obj.blocks = blockops::renumberLists(m_blocks);
    obj.title = m_title;
    obj.updatedAt = QDateTime::currentDateTimeUtc().toString(Qt::ISODateWithMs);
    obj.hlc = newHlc();
    m_ws->saveObject(obj, this);
    if (m_dirty) {
        m_dirty = false;
        emit dirtyChanged();
    }
    emit objectSaved(obj.id);
}

double EditorModel::coverCropY() const
{
    const QJsonValue cover = m_object.properties.value(QLatin1String("cover"));
    if (cover.isObject())
        return cover.toObject().value(QLatin1String("crop_offset_y")).toDouble(0.5);
    return 0.5;
}

QString EditorModel::thumbnailUrl() const
{
    const QString t = m_object.propertyString(QStringLiteral("thumbnail_url"));
    if (!t.isEmpty())
        return t;
    // Only a Web object's own bookmark stands in for its cover; a link card pasted in a note or
    // journal must not become that note's banner.
    if (m_object.typeId != QLatin1String(TypeId::Web))
        return {};
    for (const Block &b : m_blocks) {
        if (b.type == BlockType::Bookmark && !b.thumbnailUrl.isEmpty())
            return b.thumbnailUrl;
    }
    return {};
}

QString EditorModel::url() const
{
    const QString u = m_object.propertyString(QStringLiteral("url"));
    if (!u.isEmpty())
        return u;
    for (const Block &b : m_blocks) {
        if (b.type == BlockType::Bookmark && !b.url.isEmpty())
            return b.url;
    }
    return {};
}

QString EditorModel::description() const
{
    const QString d = m_object.propertyString(QStringLiteral("description"));
    if (!d.isEmpty())
        return d;
    for (const Block &b : m_blocks) {
        if (b.type == BlockType::Bookmark && !b.description.isEmpty())
            return b.description;
    }
    return {};
}

QString EditorModel::faviconUrl() const
{
    const QString f = m_object.propertyString(QStringLiteral("favicon_url"));
    if (!f.isEmpty())
        return f;
    for (const Block &b : m_blocks) {
        if (b.type == BlockType::Bookmark && !b.faviconUrl.isEmpty())
            return b.faviconUrl;
    }
    return {};
}

QString EditorModel::domain() const
{
    const QString u = url();
    if (u.isEmpty())
        return {};
    QString host = QUrl(u).host();
    if (host.startsWith(QLatin1String("www.")))
        host = host.mid(4);
    return host;
}

void EditorModel::notifyCoverUpdated()
{
    emit coverChanged();
    emit metaChanged();
}

bool EditorModel::coverFit() const
{
    const QJsonValue cover = m_object.properties.value(QLatin1String("cover"));
    return cover.isObject() && cover.toObject().value(QLatin1String("is_fit")).toBool();
}

void EditorModel::setTitle(const QString &t)
{
    if (m_title == t)
        return;
    m_title = t;
    emit titleChanged();
    markDirty();
}

// ---------------------------------------------------------------------------
// Live QTextDocument access
// ---------------------------------------------------------------------------
QVector<Run> EditorModel::runsFromDoc(QQuickTextDocument *doc) const
{
    if (!doc)
        return {};
    QTextDocument *td = doc->textDocument();
    return span::documentToRuns(td, span::baseForeground());
}

namespace {
bool runsEquivalent(const QVector<Run> &a, const QVector<Run> &b)
{
    if (a.size() != b.size())
        return false;
    for (int i = 0; i < a.size(); ++i) {
        const Run &x = a[i], &y = b[i];
        if (x.text != y.text || !x.sameStyleAs(y)
            || x.objectId != y.objectId || x.tagId != y.tagId || x.tagName != y.tagName
            || x.date != y.date || x.hasTime != y.hasTime
            || x.isMath != y.isMath || x.latex != y.latex || x.display != y.display
            || x.imageName != y.imageName)
            return false;
    }
    return true;
}
} // namespace

void EditorModel::commitRichText(int row, QQuickTextDocument *doc, int cursorPos)
{
    Q_UNUSED(cursorPos);
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || !doc)
        return;
    Block &b = m_blocks[idx];
    if (!b.isTextual())
        return;
    const QVector<Run> runs = runsFromDoc(doc);
    if (runsEquivalent(b.runs, runs))
        return;
    b.runs = runs;
    markDirty();
}

void EditorModel::documentEdited(int row, QQuickTextDocument *doc, int cursorPos)
{
    Q_UNUSED(row);
    Q_UNUSED(doc);
    Q_UNUSED(cursorPos);
}

void EditorModel::documentFocused(int row, QQuickTextDocument *doc, int cursorPos)
{
    Q_UNUSED(doc);
    Q_UNUSED(cursorPos);
    const int idx = visibleRowToBlockIndex(row);
    if (idx >= 0 && m_focusBlockId != m_blocks.at(idx).id) {
        m_focusBlockId.clear();
        m_focusPosition = 0;
    }
    if (m_ws)
        m_ws->setActiveEditing(m_object.id);
}

void EditorModel::documentUnfocused(int row, QQuickTextDocument *doc, int cursorPos)
{
    commitRichText(row, doc, cursorPos);
    if (m_ws)
        m_ws->clearActiveEditing(m_object.id);
}

void EditorModel::documentUnfocusedBlock(const QString &blockId, QQuickTextDocument *doc, int cursorPos)
{
    const int row = blockIdToVisibleRow(blockId);
    if (row >= 0)
        commitRichText(row, doc, cursorPos);
    if (m_ws)
        m_ws->clearActiveEditing(m_object.id);
}

void EditorModel::setFocusedBlock(const QString &blockId, bool focused)
{
    Q_UNUSED(blockId);
    if (!m_ws)
        return;
    if (focused)
        m_ws->setActiveEditing(m_object.id);
    else
        m_ws->clearActiveEditing(m_object.id);
}

void EditorModel::forceFocus(const QString &blockId, int position)
{
    setFocus(blockId, position);
}

void EditorModel::refreshAssetsFor(const QString &assetId)
{
    for (int row = 0; row < m_visible.size(); ++row) {
        const int idx = visibleRowToBlockIndex(row);
        if (idx >= 0 && m_blocks.at(idx).assetId == assetId) {
            const QModelIndex i = index(row);
            emit dataChanged(i, i, { AssetPathRole, PageCountRole, DurationRole });
        }
    }
}

QVariantList EditorModel::findMatches(const QString &needle) const
{
    QVariantList out;
    if (needle.trimmed().isEmpty())
        return out;
    for (const Block &b : m_blocks) {
        const QString text = b.plainText();
        int from = 0;
        while (true) {
            const int at = text.indexOf(needle, from, Qt::CaseInsensitive);
            if (at < 0)
                break;
            QVariantMap m;
            m.insert("blockId", b.id);
            m.insert("offset", at);
            m.insert("length", needle.length());
            out.append(m);
            from = at + needle.length();
        }
    }
    return out;
}

QString EditorModel::debugSnapshot() const
{
    QJsonArray arr;
    for (const Block &b : m_blocks) {
        QJsonObject o;
        o.insert("id", b.id);
        o.insert("type", b.type);
        QJsonArray runs;
        for (const Run &r : b.runs) {
            QJsonObject ro;
            ro.insert("text", runVisibleText(r));
            if (!r.objectId.isEmpty())
                ro.insert("object_id", r.objectId);
            if (!r.date.isEmpty())
                ro.insert("date", r.date);
            if (!r.textColor.isEmpty())
                ro.insert("text_color", r.textColor);
            if (!r.bgColor.isEmpty())
                ro.insert("bg_color", r.bgColor);
            if (r.bold)
                ro.insert("bold", true);
            runs.append(ro);
        }
        o.insert("runs", runs);
        arr.append(o);
    }
    return QString::fromUtf8(QJsonDocument(arr).toJson(QJsonDocument::Compact));
}
} // namespace pkm
