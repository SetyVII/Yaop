// EditorModel: block structure. Enter, Backspace and markdown prefixes, convert, indent, move,
// group and color, and inserting every kind of block (tables, code, media, embeds, bookmarks).
#include "editormodel.h"
#include "blockops.h"
#include "workspace.h"

namespace pkm {

int EditorModel::handleEnter(int row, int caretInDoc, QQuickTextDocument *doc)
{
    // Pull fresh content from the live doc before mutating the structure.
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return row;
    Block &b = m_blocks[idx];
    if (!b.isTextual()) {
        setFocus(b.id, 0);
        return row;
    }
    pullDoc(idx, doc);

    // Caret position -> span offset (single-block docs: identical numbering).
    const int caret = qBound(0, caretInDoc, runsToPlainText(b.runs).length());
    const auto result = blockops::splitOnEnterAtOffset(b, caret);

    if (result.kind == blockops::SplitResult::ExitList) {
        Blocks nextBlocks = m_blocks;
        nextBlocks[idx] = result.updatedCurrent;
        applyIncrementalBlocks(nextBlocks, { TypeRole, IndentRole, NumberRole, NumberLabelRole,
                                             FirstInGroupRole, LastInGroupRole, IsGroupedRole });
        markDirty();
        setFocus(result.updatedCurrent.id, 0);
        return row;
    }

    Blocks nextBlocks = m_blocks;
    nextBlocks[idx] = result.updatedCurrent;
    // Below a closed toggle the new block goes after its hidden children.
    nextBlocks.insert(idx + 1 + blockops::hiddenChildCount(m_blocks, idx), result.newNext);
    nextBlocks = blockops::renumberLists(nextBlocks);
    applyIncrementalBlocks(nextBlocks, { HtmlRole, PlainTextRole, HasMentionRole,
                                         NumberRole, NumberLabelRole, FirstInGroupRole, LastInGroupRole });
    emit blockHtmlReplaced(result.updatedCurrent.id);
    markDirty();
    emit blockCreated(result.newNext.id);
    setFocus(result.newNext.id, 0);
    return row + 1;
}

void EditorModel::handleBackspace(int row, int caretInDoc, QQuickTextDocument *doc)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return;
    if (caretInDoc > 0)
        return; // normal in-text deletion handled by TextEdit
    pullDoc(idx, doc);

    const auto result = blockops::handleBackspaceAtStart(m_blocks, idx);
    switch (result.kind) {
    case blockops::BackspaceResult::Outdented:
    case blockops::BackspaceResult::DemotedToParagraph:
    case blockops::BackspaceResult::LeftGroup: {
        Blocks nextBlocks = m_blocks;
        nextBlocks[idx] = result.demotedBlock;
        nextBlocks = blockops::renumberLists(blockops::keepVisible(m_blocks, nextBlocks));
        applyIncrementalBlocks(nextBlocks, { TypeRole, IndentRole, LevelRole, NumberRole, NumberLabelRole,
                                             CalloutTypeRole, EmojiRole, CheckedRole, ExpandedRole,
                                             FirstInGroupRole, LastInGroupRole, IsGroupedRole });
        markDirty();
        setFocus(result.demotedBlock.id, 0);
        break;
    }
    case blockops::BackspaceResult::DeleteEmpty: {
        const QString prevId = result.previousBlockId;
        applyIncrementalBlocks(blockops::renumberLists(result.updatedBlocks),
                               { NumberRole, NumberLabelRole, FirstInGroupRole, LastInGroupRole, ExpandedRole });
        markDirty();
        setFocus(prevId, result.cursorOffset);
        break;
    }
    case blockops::BackspaceResult::MergeWithPrevious: {
        const QString prevId = result.previousBlockId;
        applyIncrementalBlocks(blockops::renumberLists(result.updatedBlocks),
                               { HtmlRole, PlainTextRole, HasMentionRole, ExpandedRole,
                                 NumberRole, NumberLabelRole, FirstInGroupRole, LastInGroupRole });
        emit blockHtmlReplaced(prevId);
        markDirty();
        setFocus(prevId, result.cursorOffset);
        break;
    }
    case blockops::BackspaceResult::NoOp:
    default:
        break;
    }
}

bool EditorModel::handleMarkdownPrefix(int row, QQuickTextDocument *doc)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || !doc)
        return false;
    // Probe on a copy: this runs on every pause in typing, and a silent copy into m_blocks
    // would hide that typing from commitRichText (never saved, never an undo step).
    Block probe = m_blocks[idx];
    if (!probe.isTextual())
        return false;
    probe.runs = runsFromDoc(doc);
    const auto result = blockops::processMarkdownPrefix(probe, runsToPlainText(probe.runs));
    if (result.kind == blockops::MarkdownResult::None)
        return false;
    pullDoc(idx, doc); // the typed prefix is its own undo step: Ctrl+Z gives "- " back as text

    if (result.kind == blockops::MarkdownResult::Divider) {
        Blocks nextBlocks = m_blocks;
        nextBlocks[idx] = result.block;
        nextBlocks.insert(idx + 1, result.next);
        applyIncrementalBlocks(nextBlocks, { TypeRole, HtmlRole, PlainTextRole });
        markDirty();
        setFocus(result.next.id, 0);
        return true;
    }
    Blocks nextBlocks = m_blocks;
    nextBlocks[idx] = result.block;
    nextBlocks = blockops::renumberLists(nextBlocks);
    applyIncrementalBlocks(nextBlocks, { TypeRole, LevelRole, CheckedRole, CalloutTypeRole, EmojiRole,
                                         HtmlRole, PlainTextRole, NumberRole, NumberLabelRole });
    emit blockHtmlReplaced(result.block.id);
    markDirty();
    setFocus(result.block.id, runsToPlainText(result.block.runs).length());
    return true;
}

// ---------------------------------------------------------------------------
// Block mutations
// ---------------------------------------------------------------------------
void EditorModel::convertBlock(int row, const QString &targetKey)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return;
    const Block converted = blockops::convertBlockType(m_blocks[idx], targetKey);
    Blocks nextBlocks = m_blocks;
    nextBlocks[idx] = converted;
    nextBlocks = blockops::renumberLists(nextBlocks);
    applyIncrementalBlocks(nextBlocks, { TypeRole, LevelRole, CheckedRole, CalloutTypeRole, EmojiRole,
                                         ExpandedRole, NumberRole, NumberLabelRole, HtmlRole, PlainTextRole });
    markDirty();
    setFocus(converted.id, runsToPlainText(converted.runs).length());
}

void EditorModel::toggleTodo(int row)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return;
    Blocks nextBlocks = m_blocks;
    Block &b = nextBlocks[idx];
    if (b.type == BlockType::Todo) {
        b.checked = !b.checked;
    } else {
        b = blockops::convertBlockType(b, BlockKey::Todo);
    }
    applyIncrementalBlocks(nextBlocks, { TypeRole, CheckedRole });
    markDirty();
}

void EditorModel::toggleExpand(int row)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return;
    Block &b = m_blocks[idx];
    if (b.type != BlockType::Toggle)
        return;
    b.expanded = !b.expanded;
    applyCollapseAwareReset();
    markDirty();
}

void EditorModel::indentBlocks(int row, int delta, int caret)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return;
    const QString targetId = m_blocks[idx].id;
    QSet<QString> ids;
    if (m_selected.isEmpty())
        ids.insert(targetId);
    else
        ids = m_selected;
    const Blocks nextBlocks = blockops::indentSelected(m_blocks, ids, delta);
    const bool didReset = (blockops::visibleEntries(nextBlocks, m_selected).size()
                           != m_visible.size());
    applyIncrementalBlocks(nextBlocks, { IndentRole, ExpandedRole, NumberRole, NumberLabelRole,
                                         FirstInGroupRole, LastInGroupRole });
    markDirty();
    if (didReset || !m_selected.isEmpty()) {
        const int pos = caret >= 0 ? caret : runsToPlainText(m_blocks[idx].runs).length();
        setFocus(targetId, pos);
    } else if (caret >= 0) {
        setFocus(targetId, caret);
    }
}

void EditorModel::moveBlocks(const QStringList &ids, int delta)
{
    if (ids.isEmpty())
        return;
    QSet<QString> set(ids.begin(), ids.end());
    m_blocks = blockops::moveSelected(m_blocks, set, delta);
    applyCollapseAwareReset();
    markDirty();
    // No focus change: the caller keeps the caret (text) or the block selection (block mode).
}

void EditorModel::moveBlockTo(int fromRow, int toRow)
{
    const int fromIdx = visibleRowToBlockIndex(fromRow);
    const int toIdx = toRow >= rowCount() ? int(m_blocks.size())
                                          : visibleRowToBlockIndex(toRow);
    if (fromIdx < 0 || toIdx < 0 || fromIdx == toIdx)
        return;
    const QString focusId = m_blocks[fromIdx].id;
    m_blocks = blockops::reorderSubtree(m_blocks, fromIdx, toIdx);
    applyCollapseAwareReset();
    markDirty();
    setFocus(focusId, 0);
}

void EditorModel::duplicateBlocks(const QStringList &ids)
{
    if (ids.isEmpty())
        return;
    QSet<QString> set(ids.begin(), ids.end());
    m_blocks = blockops::duplicateSelected(m_blocks, set);
    applyCollapseAwareReset();
    markDirty();
}

void EditorModel::groupBlocks(const QStringList &ids)
{
    if (ids.isEmpty())
        return;
    QSet<QString> set(ids.begin(), ids.end());
    m_blocks = blockops::toggleGroupSelected(m_blocks, set);
    applyCollapseAwareReset();
    markDirty();
}

void EditorModel::setBlockColor(int row, const QString &colorName)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return;
    m_blocks[idx].blockColor = colorName;
    applyCollapseAwareReset();
    markDirty();
}

static Block blockForKey(const QString &key, const QVector<Run> &spans, int indent)
{
    if (key == BlockKey::H1 || key == BlockKey::H2 || key == BlockKey::H3 || key == BlockKey::H4) {
        Block b;
        b.type = BlockType::Heading;
        b.level = key == BlockKey::H1 ? 1 : key == BlockKey::H2 ? 2 : key == BlockKey::H3 ? 3 : 4;
        b.runs = spans;
        b.indentLevel = indent;
        return b;
    }
    if (key == BlockKey::Todo || key == BlockKey::Bullet || key == BlockKey::Numbered
        || key == BlockKey::Alphabetic || key == BlockKey::Roman || key == BlockKey::Quote
        || key == BlockKey::Callout || key == BlockKey::Toggle)
        return blockops::convertBlockType(Block::makeParagraph(newUuid(), spans, indent), key);
    return blockops::convertBlockType(Block::makeParagraph(newUuid(), spans, indent), key);
}

void EditorModel::insertBlockAfter(int row, const QString &typeKey)
{
    const int idx = visibleRowToBlockIndex(row);
    const int insertAt = idx < 0 ? int(m_blocks.size()) : idx + 1;
    const int indent = idx >= 0 ? m_blocks[idx].indentLevel : 0;
    Block b = blockForKey(typeKey, {}, indent);
    b.id = newUuid();
    m_blocks.insert(insertAt, b);
    applyCollapseAwareReset();
    markDirty();
    emit blockCreated(b.id);
    setFocus(b.id, 0);
}

void EditorModel::insertDividerAfter(int row)
{
    const int idx = visibleRowToBlockIndex(row);
    const int insertAt = idx < 0 ? int(m_blocks.size()) : idx + 1;
    Block d;
    d.id = newUuid();
    d.type = BlockType::Divider;
    m_blocks.insert(insertAt, d);
    Block next = Block::makeParagraph(newUuid());
    m_blocks.insert(insertAt + 1, next);
    applyCollapseAwareReset();
    markDirty();
    setFocus(next.id, 0);
}

void EditorModel::insertTableAfter(int row, int rows, int cols)
{
    const int idx = visibleRowToBlockIndex(row);
    const int insertAt = idx < 0 ? int(m_blocks.size()) : idx + 1;
    Block t;
    t.id = newUuid();
    t.type = BlockType::Table;
    for (int r = 0; r < qMax(1, rows); ++r)
        t.rows.append(QStringList(qMax(1, cols)));
    m_blocks.insert(insertAt, t);
    applyCollapseAwareReset();
    markDirty();
    for (const Run &probe : QVector<Run>())
        Q_UNUSED(probe);
    setFocus(t.id, 0);
}

void EditorModel::addTableRows(int row, int count)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || m_blocks[idx].type != BlockType::Table)
        return;
    Block &t = m_blocks[idx];
    const int cols = t.rows.isEmpty() ? 2 : t.rows.first().size();
    for (int i = 0; i < qMax(1, count); ++i)
        t.rows.append(QStringList(cols));
    applyCollapseAwareReset();
    markDirty();
}

void EditorModel::addTableColumns(int row, int count)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || m_blocks[idx].type != BlockType::Table)
        return;
    Block &t = m_blocks[idx];
    for (QStringList &r : t.rows)
        for (int i = 0; i < qMax(1, count); ++i)
            r.append(QString());
    if (!t.align.isEmpty())
        for (int i = 0; i < qMax(1, count); ++i)
            t.align.append(QStringLiteral("left"));
    applyCollapseAwareReset();
    markDirty();
}

void EditorModel::setCell(int row, int r, int c, const QString &text)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || m_blocks[idx].type != BlockType::Table)
        return;
    Block &t = m_blocks[idx];
    if (r < 0 || r >= t.rows.size())
        return;
    QStringList &rowCells = t.rows[r];
    while (rowCells.size() <= c)
        rowCells.append(QString());
    rowCells[c] = text;
    emit dataChanged(index(row), index(row), { RowsRole });
    markDirty();
}

void EditorModel::setHeadingLevel(int row, int level)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return;
    Block &b = m_blocks[idx];
    b.type = BlockType::Heading;
    b.level = qBound(1, level, 4);
    applyCollapseAwareReset();
    markDirty();
}

void EditorModel::setCodeLanguage(int row, const QString &language)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return;
    m_blocks[idx].language = language;
    emit dataChanged(index(row), index(row), { LanguageRole });
    markDirty();
}

void EditorModel::commitCodeText(int row, const QString &text)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || m_blocks[idx].type != BlockType::Code || m_blocks[idx].text == text)
        return;
    m_blocks[idx].text = text;
    markDirty();
}

void EditorModel::setLatex(int row, const QString &latex)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return;
    m_blocks[idx].latex = latex;
    emit dataChanged(index(row), index(row), { LatexRole });
    markDirty();
}

void EditorModel::setPdfPage(int row, int page)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return;
    m_blocks[idx].lastReadPage = qMax(1, page);
    emit dataChanged(index(row), index(row), { LastReadPageRole });
    markDirty();
}

void EditorModel::setEmbedViewMode(int row, const QString &mode)
{
    if (mode != QLatin1String("inline") && mode != QLatin1String("compact") && mode != QLatin1String("card")
        && mode != QLatin1String("wide") && mode != QLatin1String("full"))
        return;
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return;
    Block &b = m_blocks[idx];
    if (b.type != BlockType::Embed || b.viewMode == mode)
        return;
    b.viewMode = mode;
    emit dataChanged(index(row), index(row), { EmbedViewModeRole });
    markDirty();
}

void EditorModel::setCaption(int rowStart, QQuickTextDocument *doc, int endIndex)
{
    Q_UNUSED(endIndex);
    const int idx = visibleRowToBlockIndex(rowStart);
    if (idx < 0 || !doc)
        return;
    Block &b = m_blocks[idx];
    if (b.type != BlockType::Image && b.type != BlockType::Audio)
        return;
    b.runs = runsFromDoc(doc);
    markDirty();
}

void EditorModel::setComponentSize(int row, double widthPercent)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0)
        return;
    m_blocks[idx].widthPercent = qBound(0.25, widthPercent, 1.0);
    emit dataChanged(index(row), index(row), { WidthPercentRole });
    markDirty();
}

void EditorModel::insertImageBlockAfter(int row, const QString &assetId, const QString &caption)
{
    const int idx = visibleRowToBlockIndex(row);
    const int insertAt = idx < 0 ? int(m_blocks.size()) : idx + 1;
    Block b;
    b.id = newUuid();
    b.type = BlockType::Image;
    b.assetId = assetId;
    b.widthPercent = 1.0;
    if (!caption.isEmpty()) {
        Run r;
        r.text = caption;
        b.runs.append(r);
    }
    m_blocks.insert(insertAt, b);
    applyCollapseAwareReset();
    markDirty();
}

void EditorModel::insertPdfBlockAfter(int row, const QString &assetId, const QString &fileName)
{
    const int idx = visibleRowToBlockIndex(row);
    const int insertAt = idx < 0 ? int(m_blocks.size()) : idx + 1;
    Block b;
    b.id = newUuid();
    b.type = BlockType::Pdf;
    b.assetId = assetId;
    b.fileName = fileName;
    b.pageCount = 1;
    b.lastReadPage = 1;
    m_blocks.insert(insertAt, b);
    applyCollapseAwareReset();
    markDirty();
}

void EditorModel::insertAudioBlockAfter(int row, const QString &assetId, int durationSeconds)
{
    const int idx = visibleRowToBlockIndex(row);
    const int insertAt = idx < 0 ? int(m_blocks.size()) : idx + 1;
    Block b;
    b.id = newUuid();
    b.type = BlockType::Audio;
    b.assetId = assetId;
    b.durationSeconds = durationSeconds;
    m_blocks.insert(insertAt, b);
    applyCollapseAwareReset();
    markDirty();
}

void EditorModel::insertEmbedBlockAfter(int row, const QString &targetObjectId)
{
    const int idx = visibleRowToBlockIndex(row);
    const int insertAt = idx < 0 ? int(m_blocks.size()) : idx + 1;
    Block b;
    b.id = newUuid();
    b.type = BlockType::Embed;
    b.objectId = targetObjectId;
    b.viewMode = QStringLiteral("card");
    m_blocks.insert(insertAt, b);
    applyCollapseAwareReset();
    markDirty();
}

void EditorModel::insertBookmarkAfter(int row, const QString &url, const QString &weblinkId)
{
    const int idx = visibleRowToBlockIndex(row);
    const int insertAt = idx < 0 ? int(m_blocks.size()) : idx + 1;
    const QString cleanUrl = url.trimmed();
    QUrl u(cleanUrl);
    Block b;
    b.id = newUuid();
    b.type = BlockType::Bookmark;
    b.url = cleanUrl;
    b.title = cleanUrl;
    b.domain = u.host();
    if (b.domain.startsWith(QStringLiteral("www.")))
        b.domain = b.domain.mid(4);
    b.objectId = weblinkId;
    if (b.objectId.isEmpty() && m_ws && !cleanUrl.isEmpty())
        b.objectId = m_ws->createWebLinkFromUrl(cleanUrl, m_object.id, b.id);
    Blocks next = m_blocks;
    next.insert(insertAt, b);
    applyIncrementalBlocks(next);
    markDirty();
}

void EditorModel::applyBookmarkPreview(const QString &weblinkId, const QString &url, const QString &title,
                                      const QString &description, const QString &thumbnailUrl,
                                      const QString &faviconUrl)
{
    bool anyChanged = false;
    for (int row = 0; row < m_visible.size(); ++row) {
        const int idx = m_visible[row].blockIndex;
        if (idx < 0 || idx >= m_blocks.size())
            continue;
        Block &b = m_blocks[idx];
        if (b.type != BlockType::Bookmark)
            continue;
        const bool matchId = !weblinkId.isEmpty() && b.objectId == weblinkId;
        const bool matchUrl = !url.isEmpty() && b.url == url;
        if (!matchId && !matchUrl)
            continue;
        bool rowChanged = false;
        if (!weblinkId.isEmpty() && b.objectId.isEmpty()) { b.objectId = weblinkId; rowChanged = true; }
        if (!title.isEmpty() && b.title != title) { b.title = title; rowChanged = true; }
        if (!description.isEmpty() && b.description != description) { b.description = description; rowChanged = true; }
        if (!thumbnailUrl.isEmpty() && b.thumbnailUrl != thumbnailUrl) { b.thumbnailUrl = thumbnailUrl; rowChanged = true; }
        if (!faviconUrl.isEmpty() && b.faviconUrl != faviconUrl) { b.faviconUrl = faviconUrl; rowChanged = true; }
        if (rowChanged) {
            anyChanged = true;
            emit dataChanged(index(row), index(row),
                             { BookmarkTitleRole, BookmarkDescRole, DomainRole,
                               ThumbnailUrlRole, FaviconUrlRole, ObjectEmbedRole });
        }
    }
    if (anyChanged) {
        markDirty();
        emit metaChanged();
    }
}

void EditorModel::insertCanvasBlockAfter(int row)
{
    const int idx = visibleRowToBlockIndex(row);
    const int insertAt = idx < 0 ? int(m_blocks.size()) : idx + 1;
    Block b;
    b.id = newUuid();
    b.type = BlockType::Canvas;
    b.canvasData = QJsonObject{ { "id", newUuid() } };
    m_blocks.insert(insertAt, b);
    applyCollapseAwareReset();
    markDirty();
}

} // namespace pkm
