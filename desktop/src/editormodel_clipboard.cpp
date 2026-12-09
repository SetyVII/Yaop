// EditorModel: block selection, delete, copy and paste (blocks, markdown, HTML, URLs).
#include "editormodel.h"
#include "blockops.h"
#include "workspace.h"
#include <QClipboard>
#include <QMimeData>

namespace pkm {

namespace {
constexpr const char *kClipboardBlocksMime = "application/x-yaop-blocks";

QPair<QVector<Run>, QVector<Run>> splitRunsAtOffset(const QVector<Run> &runs, int offset)
{
    QVector<Run> before, after;
    int pos = 0;
    for (const Run &r : runs) {
        const QString vis = runVisibleText(r);
        const int len = vis.length();
        const int end = pos + len;
        if (end <= offset) {
            before.append(r);
        } else if (pos >= offset) {
            after.append(r);
        } else {
            // Atomic tokens (mentions, tags, dates, math, inline images) stay intact.
            if (!r.objectId.isEmpty() || !r.tagId.isEmpty() || !r.tagName.isEmpty()
                || !r.date.isEmpty() || r.isMath || !r.imageName.isEmpty()) {
                before.append(r);
            } else {
                const int cut = offset - pos;
                Run left = r;
                left.text = r.text.left(cut);
                if (!left.text.isEmpty())
                    before.append(left);
                Run right = r;
                right.text = r.text.mid(cut);
                if (!right.text.isEmpty())
                    after.append(right);
            }
        }
        pos = end;
    }
    return { normalizeRuns(before), normalizeRuns(after) };
}

Blocks preparePastedBlocks(Blocks incoming)
{
    QHash<QString, QString> groupMap;
    for (Block &b : incoming) {
        b.id = newUuid();
        if (!b.groupId.isEmpty()) {
            auto it = groupMap.constFind(b.groupId);
            if (it == groupMap.constEnd())
                it = groupMap.insert(b.groupId, newUuid());
            b.groupId = it.value();
        }
    }
    return incoming;
}

bool looksLikeBlockMarkdown(const QString &txt)
{
    if (txt.contains(QLatin1Char('\n')))
        return true;
    const QString t = txt.trimmed();
    static const QRegularExpression prefixRe(
        QStringLiteral("^(#{1,4}\\s|[-*]\\s|[-*]\\s\\[[ xX]\\]\\s|>\\s|\\d+[.)]\\s|---|\\*\\*\\*|___|\\$\\$|```)"));
    return prefixRe.match(t).hasMatch();
}

bool htmlHasBlockStructure(const QString &html)
{
    static const QRegularExpression blockTagRe(
        QStringLiteral("<(h[1-6]|ul|ol|li|blockquote|pre|table|hr)\\b"), QRegularExpression::CaseInsensitiveOption);
    if (blockTagRe.match(html).hasMatch())
        return true;
    // Multiple paragraphs (<p ...> appearing more than once)
    const int firstP = html.indexOf(QStringLiteral("<p"), 0, Qt::CaseInsensitive);
    return firstP >= 0 && html.indexOf(QStringLiteral("<p"), firstP + 2, Qt::CaseInsensitive) > firstP;
}
} // namespace

void EditorModel::emitSelectionChanged()
{
    if (!m_visible.isEmpty())
        emit dataChanged(index(0), index(int(m_visible.size()) - 1), { SelectedRole });
    emit selectionChanged();
}

void EditorModel::setSelected(const QStringList &ids)
{
    const QSet<QString> next(ids.begin(), ids.end());
    if (next == m_selected)
        return;
    m_selected = next;
    emitSelectionChanged();
}

void EditorModel::selectRange(int fromRow, int toRow)
{
    if (m_visible.isEmpty())
        return;
    const int lo = qBound(0, qMin(fromRow, toRow), int(m_visible.size()) - 1);
    const int hi = qBound(0, qMax(fromRow, toRow), int(m_visible.size()) - 1);
    QSet<QString> next;
    for (int r = lo; r <= hi; ++r) {
        const int idx = visibleRowToBlockIndex(r);
        if (idx >= 0)
            next.insert(m_blocks.at(idx).id);
    }
    if (next == m_selected)
        return;
    m_selected = next;
    emitSelectionChanged();
}

void EditorModel::toggleSelected(const QString &id)
{
    if (id.isEmpty())
        return;
    if (m_selected.contains(id))
        m_selected.remove(id);
    else
        m_selected.insert(id);
    emitSelectionChanged();
}

void EditorModel::selectAllBlocks()
{
    if (m_visible.isEmpty())
        return;
    QSet<QString> next;
    for (const VisibleRow &vr : std::as_const(m_visible)) {
        if (vr.blockIndex >= 0 && vr.blockIndex < m_blocks.size())
            next.insert(m_blocks.at(vr.blockIndex).id);
    }
    if (next == m_selected)
        return;
    m_selected = next;
    emitSelectionChanged();
}

void EditorModel::clearSelection()
{
    if (m_selected.isEmpty())
        return;
    m_selected.clear();
    emitSelectionChanged();
}

QStringList EditorModel::selectedIds() const
{
    QStringList out;
    for (const Block &b : m_blocks)
        if (m_selected.contains(b.id))
            out.append(b.id);
    return out;
}

void EditorModel::deleteSelected()
{
    if (m_selected.isEmpty())
        return;
    int firstIdx = 0;
    for (int i = 0; i < m_blocks.size(); ++i) {
        if (m_selected.contains(m_blocks[i].id)) {
            firstIdx = i;
            break;
        }
    }
    for (int i = m_blocks.size() - 1; i >= 0; --i) {
        if (m_selected.contains(m_blocks[i].id))
            m_blocks.removeAt(i);
    }
    m_selected.clear();
    if (m_blocks.isEmpty())
        m_blocks.append(Block::makeParagraph(newUuid()));
    m_blocks = blockops::renumberLists(m_blocks);
    applyCollapseAwareReset();
    markDirty();
    emit selectionChanged();
    const int targetIdx = qBound(0, firstIdx, int(m_blocks.size()) - 1);
    setFocus(m_blocks[targetIdx].id, 0);
}

void EditorModel::removeBlockAt(int row)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || idx >= m_blocks.size())
        return;
    Blocks next = m_blocks;
    next.removeAt(idx);
    if (next.isEmpty())
        next.append(Block::makeParagraph(newUuid()));
    next = blockops::renumberLists(next);
    applyIncrementalBlocks(next, { NumberRole, NumberLabelRole, FirstInGroupRole, LastInGroupRole });
    markDirty();
    const int targetIdx = qBound(0, idx - 1, int(m_blocks.size()) - 1);
    setFocus(m_blocks[targetIdx].id, 0);
}

bool EditorModel::copySelected(bool cut)
{
    return copySelectedAs(QStringLiteral("all")) && (!cut || (deleteSelected(), true));
}

bool EditorModel::copySelectedAs(const QString &format)
{
    Blocks chosen;
    for (const Block &b : m_blocks)
        if (m_selected.contains(b.id))
            chosen.append(b);
    if (chosen.isEmpty())
        return false;

    auto *mime = new QMimeData();
    if (format == QLatin1String("html")) {
        const QString html = blocksToHtml(chosen);
        mime->setHtml(html);
        mime->setText(html);
    } else if (format == QLatin1String("plain")) {
        QStringList lines;
        for (const Block &b : chosen)
            lines.append(b.plainText());
        mime->setText(lines.join(QLatin1Char('\n')));
    } else {
        mime->setText(blocksToMarkdown(chosen));
        mime->setHtml(blocksToHtml(chosen));
        mime->setData(QString::fromLatin1(kClipboardBlocksMime), blocksToWireJsonBytes(chosen));
    }
    QGuiApplication::clipboard()->setMimeData(mime);
    return true;
}

bool EditorModel::pasteBlocksAt(int row, int caretInDoc, QQuickTextDocument *doc, const Blocks &rawIncoming)
{
    Blocks incoming = preparePastedBlocks(rawIncoming);
    if (incoming.isEmpty())
        return false;

    if (!m_selected.isEmpty()) {
        int insertAt = int(m_blocks.size());
        for (int i = 0; i < m_blocks.size(); ++i) {
            if (m_selected.contains(m_blocks[i].id)) {
                insertAt = i;
                break;
            }
        }
        for (int i = m_blocks.size() - 1; i >= 0; --i) {
            if (m_selected.contains(m_blocks[i].id))
                m_blocks.removeAt(i);
        }
        m_selected.clear();
        insertAt = qBound(0, insertAt, int(m_blocks.size()));
        for (int i = 0; i < incoming.size(); ++i)
            m_blocks.insert(insertAt + i, incoming[i]);
        m_blocks = blockops::renumberLists(m_blocks);
        applyCollapseAwareReset();
        markDirty();
        emit selectionChanged();
        const Block &last = incoming.last();
        setFocus(last.id, last.isTextual() ? runsToPlainText(last.runs).length() : 0);
        return true;
    }

    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0) {
        for (const Block &b : incoming)
            m_blocks.append(b);
        m_blocks = blockops::renumberLists(m_blocks);
        applyCollapseAwareReset();
        markDirty();
        const Block &last = incoming.last();
        setFocus(last.id, last.isTextual() ? runsToPlainText(last.runs).length() : 0);
        return true;
    }

    pullDoc(idx, doc);
    Block &cur = m_blocks[idx];

    if (cur.isTextual()) {
        const QString curPlain = runsToPlainText(cur.runs);
        if (curPlain.isEmpty()) {
            const int baseIndent = cur.indentLevel;
            m_blocks.removeAt(idx);
            for (int i = 0; i < incoming.size(); ++i) {
                Block b = incoming[i];
                if (b.indentLevel == 0)
                    b.indentLevel = baseIndent;
                m_blocks.insert(idx + i, b);
            }
            m_blocks = blockops::renumberLists(m_blocks);
            applyCollapseAwareReset();
            markDirty();
            const Block &last = incoming.last();
            setFocus(last.id, last.isTextual() ? runsToPlainText(last.runs).length() : 0);
            return true;
        }

        const int caret = qBound(0, caretInDoc, curPlain.length());
        const auto [before, after] = splitRunsAtOffset(cur.runs, caret);
        if (incoming.size() == 1 && incoming[0].type == BlockType::Paragraph) {
            QVector<Run> merged = before;
            merged.append(incoming[0].runs);
            merged.append(after);
            cur.runs = normalizeRuns(merged);
            applyCollapseAwareReset();
            markDirty();
            setFocus(cur.id, runsToPlainText(before).length() + runsToPlainText(incoming[0].runs).length());
            return true;
        }

        if (caret == 0) {
            for (int i = 0; i < incoming.size(); ++i)
                m_blocks.insert(idx + i, incoming[i]);
            m_blocks = blockops::renumberLists(m_blocks);
            applyCollapseAwareReset();
            markDirty();
            const Block &last = incoming.last();
            setFocus(last.id, last.isTextual() ? runsToPlainText(last.runs).length() : 0);
            return true;
        }

        cur.runs = before;
        int insertAt = idx + 1;
        for (int i = 0; i < incoming.size(); ++i)
            m_blocks.insert(insertAt + i, incoming[i]);
        QString focusId = incoming.last().id;
        int focusPos = incoming.last().isTextual() ? runsToPlainText(incoming.last().runs).length() : 0;
        if (!after.isEmpty()) {
            Block &tail = m_blocks[insertAt + incoming.size() - 1];
            if (tail.isTextual()) {
                focusPos = runsToPlainText(tail.runs).length();
                QVector<Run> combined = tail.runs;
                combined.append(after);
                tail.runs = normalizeRuns(combined);
            } else {
                Block trail = Block::makeParagraph(newUuid(), after, cur.indentLevel);
                m_blocks.insert(insertAt + incoming.size(), trail);
                focusId = trail.id;
                focusPos = 0;
            }
        }
        m_blocks = blockops::renumberLists(m_blocks);
        applyCollapseAwareReset();
        markDirty();
        setFocus(focusId, focusPos);
        return true;
    }

    for (int i = 0; i < incoming.size(); ++i)
        m_blocks.insert(idx + 1 + i, incoming[i]);
    m_blocks = blockops::renumberLists(m_blocks);
    applyCollapseAwareReset();
    markDirty();
    const Block &last = incoming.last();
    setFocus(last.id, last.isTextual() ? runsToPlainText(last.runs).length() : 0);
    return true;
}

bool EditorModel::pasteFromClipboard(int row, int caret, QQuickTextDocument *doc)
{
    const QMimeData *md = QGuiApplication::clipboard()->mimeData();
    if (!md)
        return false;

    if (md->hasFormat(QString::fromLatin1(kClipboardBlocksMime))) {
        const Blocks parsed = blocksFromWireJson(QString::fromUtf8(md->data(QString::fromLatin1(kClipboardBlocksMime))));
        return pasteBlocksAt(row, caret, doc, parsed);
    }

    const QString txt = md->hasText() ? md->text() : QString();
    const QString html = md->hasHtml() ? md->html() : QString();

    if (!m_selected.isEmpty()) {
        if (!html.isEmpty() && !looksLikeBlockMarkdown(txt))
            return pasteBlocksAt(row, caret, doc, htmlToBlocks(html));
        if (!txt.isEmpty())
            return pasteBlocksAt(row, caret, doc, markdownToBlocks(txt));
        return false;
    }

    if (!txt.isEmpty() && looksLikeBlockMarkdown(txt))
        return pasteBlocksAt(row, caret, doc, markdownToBlocks(txt));

    if (!html.isEmpty() && htmlHasBlockStructure(html))
        return pasteBlocksAt(row, caret, doc, htmlToBlocks(html));

    const QString trimmed = txt.trimmed();
    if (!trimmed.isEmpty() && !trimmed.contains(QRegularExpression(QStringLiteral("\\s")))) {
        const QUrl u(trimmed, QUrl::StrictMode);
        if (u.isValid() && (u.scheme() == QLatin1String("http") || u.scheme() == QLatin1String("https"))
            && !u.host().isEmpty() && m_ws) {
            const int idx = visibleRowToBlockIndex(row);
            const QString curText = idx >= 0 ? runsToPlainText(m_blocks[idx].runs).trimmed() : QString();
            const QString blockId = idx >= 0 ? m_blocks[idx].id : QString();
            const QString weblinkId = m_ws->createWebLinkFromUrl(trimmed, m_object.id, blockId);
            if (idx >= 0 && curText.isEmpty() && m_blocks[idx].type == BlockType::Paragraph) {
                Blocks next = m_blocks;
                next[idx].type = BlockType::Bookmark;
                next[idx].url = trimmed;
                next[idx].title = trimmed;
                QString host = u.host();
                if (host.startsWith(QLatin1String("www.")))
                    host = host.mid(4);
                next[idx].domain = host;
                next[idx].objectId = weblinkId;
                applyIncrementalBlocks(next, { TypeRole, UrlRole, BookmarkTitleRole, DomainRole, ObjectEmbedRole });
                markDirty();
                return true;
            }
            insertBookmarkAfter(row, trimmed, weblinkId);
            return true;
        }
    }

    return false;
}

void EditorModel::pasteUrlAs(int row, int caret, QQuickTextDocument *doc,
                             const QString &url, const QString &mode)
{
    const QString clean = url.trimmed();
    if (clean.isEmpty())
        return;
    QUrl u(clean);
    QString host = u.host();
    if (host.startsWith(QLatin1String("www.")))
        host = host.mid(4);
    const QString label = host.isEmpty() ? clean : host;

    if (mode == QLatin1String("link")) {
        insertLinkAt(row, caret, caret, doc, clean);
        return;
    }
    const QString wlId = m_ws ? m_ws->createWebLinkFromUrl(clean) : QString();
    if (mode == QLatin1String("chip") && !wlId.isEmpty() && doc) {
        replaceSelectionWithMention(row, doc, caret, caret, wlId, label);
        return;
    }
    if (mode == QLatin1String("wide") && !wlId.isEmpty()) {
        const int idx = visibleRowToBlockIndex(row);
        const int insertAt = idx < 0 ? int(m_blocks.size()) : idx + 1;
        Block b;
        b.id = newUuid();
        b.type = BlockType::Embed;
        b.objectId = wlId;
        b.viewMode = QStringLiteral("wide");
        m_blocks.insert(insertAt, b);
        applyCollapseAwareReset();
        markDirty();
        return;
    }
    insertBookmarkAfter(row, clean, wlId);
}

} // namespace pkm
