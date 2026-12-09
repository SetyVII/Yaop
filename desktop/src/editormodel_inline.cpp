// EditorModel: inline formatting (marks, colors, links) and chips (mentions, tags, dates).
#include "editormodel.h"
#include "datelabel.h"
#include "workspace.h"
#include <QTextBlock>

namespace pkm {

static span::Mark markFromKey(const QString &key)
{
    if (key == QLatin1String("bold"))
        return span::Mark::Bold;
    if (key == QLatin1String("italic"))
        return span::Mark::Italic;
    if (key == QLatin1String("underline"))
        return span::Mark::Underline;
    if (key == QLatin1String("strike"))
        return span::Mark::Strike;
    if (key == QLatin1String("code"))
        return span::Mark::Code;
    return span::Mark::Highlight;
}

void EditorModel::formatMark(const QString &mark, QQuickTextDocument *doc, int selStart, int selEnd)
{
    if (!doc)
        return;
    QTextDocument *td = doc->textDocument();
    const span::Mark m = markFromKey(mark);
    const bool on = !span::markActiveInRange(td, m, selStart, selEnd);
    span::applyMark(td, m, on, selStart, selEnd);
}

bool EditorModel::markActive(const QString &mark, QQuickTextDocument *doc, int selStart, int selEnd)
{
    if (!doc)
        return false;
    return span::markActiveInRange(doc->textDocument(), markFromKey(mark), selStart, selEnd);
}

void EditorModel::formatColor(const QString &role, const QString &colorName,
                             QQuickTextDocument *doc, int selStart, int selEnd)
{
    if (!doc)
        return;
    span::applyColor(doc->textDocument(), role, colorName, selStart, selEnd);
}

void EditorModel::formatLink(const QString &url, QQuickTextDocument *doc, int selStart, int selEnd)
{
    if (!doc)
        return;
    span::applyLink(doc->textDocument(), url, selStart, selEnd);
}

QString EditorModel::selectionText(QQuickTextDocument *doc, int selStart, int selEnd) const
{
    if (!doc || !doc->textDocument())
        return {};
    const int from = qMin(selStart, selEnd);
    const int to = qMax(selStart, selEnd);
    if (to <= from)
        return {};
    QTextCursor c(doc->textDocument());
    c.setPosition(from);
    c.setPosition(to, QTextCursor::KeepAnchor);
    return c.selectedText().replace(QChar(0x2029), QLatin1Char(' ')).trimmed();
}

void EditorModel::replaceSelectionWithMention(int row, QQuickTextDocument *doc, int selStart, int selEnd,
                                              const QString &objectId, const QString &labelIn)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || !doc || !doc->textDocument() || objectId.isEmpty())
        return;
    const int from = qMin(selStart, selEnd);
    const int to = qMax(selStart, selEnd);
    QTextCursor c(doc->textDocument());
    c.setPosition(from);
    c.setPosition(to, QTextCursor::KeepAnchor);
    c.removeSelectedText();
    QString label = labelIn;
    while (label.startsWith(QLatin1Char('@')))
        label.remove(0, 1);
    if (label.isEmpty())
        label = objectId;
    insertAnchorText(doc, from, QLatin1Char('@') + label,
                     QStringLiteral("yaop://object/") + objectId, span::mentionInk(), QString());
    m_blocks[idx].runs = runsFromDoc(doc);
    emit dataChanged(index(row), index(row), { HtmlRole, PlainTextRole, HasMentionRole });
    markDirty();
    setFocus(m_blocks[idx].id, from + label.length() + 1);
}

int EditorModel::insertLineBreak(QQuickTextDocument *doc, int selStart, int selEnd)
{
    if (!doc || !doc->textDocument())
        return -1;
    QTextDocument *td = doc->textDocument();
    const int len = qMax(0, td->characterCount() - 1);
    const int a = qBound(0, qMin(selStart, selEnd), len);
    const int b = qBound(0, qMax(selStart, selEnd), len);
    QTextCursor c(td);
    c.setPosition(a);
    if (b > a)
        c.setPosition(b, QTextCursor::KeepAnchor);
    c.insertText(QString(QChar::LineSeparator));
    return c.position();
}

// ---------------------------------------------------------------------------
// Inline inserts into the live document
// ---------------------------------------------------------------------------
void EditorModel::insertAnchorText(QQuickTextDocument *doc, int caretEnd, const QString &visible,
                                   const QString &anchorUrl, const QString &fg, const QString &bg)
{
    QTextDocument *td = doc ? doc->textDocument() : nullptr;
    if (!td)
        return;
    QTextCursor c(td);
    c.setPosition(qBound(0, caretEnd, td->characterCount() - 1));
    QTextCharFormat f;
    f.setAnchor(true);
    f.setAnchorHref(anchorUrl);
    f.setForeground(QColor(fg));
    if (!bg.isEmpty())
        f.setBackground(QColor(bg));
    c.insertText(visible, f);
}

int EditorModel::insertPlainAtChipEdge(QQuickTextDocument *doc, int pos, const QString &text)
{
    QTextDocument *td = doc ? doc->textDocument() : nullptr;
    if (!td || text.isEmpty() || pos < 0 || pos >= td->characterCount())
        return -1;
    auto chipAt = [td](int p) {
        if (p < 0 || p >= td->characterCount() - 1)
            return false;
        QTextCursor c(td);
        c.setPosition(p);
        c.setPosition(p + 1, QTextCursor::KeepAnchor);
        return c.charFormat().anchorHref().startsWith(QLatin1String("yaop"));
    };
    if (!chipAt(pos - 1) && !chipAt(pos))
        return -1;
    QTextCursor c(td);
    c.setPosition(pos);
    QTextCharFormat plain = c.charFormat();
    plain.setAnchor(false);
    plain.setAnchorHref(QString());
    plain.clearForeground();
    plain.clearBackground();
    c.insertText(text, plain);
    return pos + int(text.size());
}

QVariantList EditorModel::mentionRanges(QQuickTextDocument *doc, bool withDates) const
{
    QVariantList out;
    if (!doc || !doc->textDocument())
        return out;
    int start = -1, end = -1;
    QString href;
    auto flush = [&]() {
        if (start >= 0)
            out.append(QVariantMap{ { QStringLiteral("start"), start }, { QStringLiteral("length"), end - start } });
        start = -1;
    };
    for (QTextBlock b = doc->textDocument()->begin(); b.isValid(); b = b.next()) {
        for (auto it = b.begin(); !it.atEnd(); ++it) {
            const QTextFragment f = it.fragment();
            const QString h = f.charFormat().anchorHref();
            if (!h.startsWith(QLatin1String("yaop://object/"))
                && !(withDates && h.startsWith(QLatin1String("yaop-date://")))) {
                flush();
                continue;
            }
            if (start >= 0 && h == href && f.position() == end) { // one mention split in fragments
                end = f.position() + f.length();
                continue;
            }
            flush();
            start = f.position();
            end = f.position() + f.length();
            href = h;
        }
        flush();
    }
    return out;
}

void EditorModel::insertMentionAt(int row, int caret, QQuickTextDocument *doc,
                                  const QString &objectIdIn, const QString &labelIn)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || !doc)
        return;
    const QString objectId = objectIdIn;
    QString label = labelIn;
    while (label.startsWith(QLatin1Char('@')))
        label.remove(0, 1);
    if (label.isEmpty())
        label = objectId;
    insertAnchorText(doc, caret, QLatin1Char('@') + label,
                     QStringLiteral("yaop://object/") + objectId, span::mentionInk(), QString());
    m_blocks[idx].runs = runsFromDoc(doc);
    emit dataChanged(index(row), index(row), { HtmlRole, PlainTextRole });
    markDirty();
    setFocus(m_blocks[idx].id, caret + label.length() + 1);
}

void EditorModel::insertTagAt(int row, int caret, QQuickTextDocument *doc, const QString &tagName)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || !doc)
        return;
    const QString name = QString(tagName).remove(QLatin1Char('#')).trimmed();
    if (name.isEmpty())
        return;
    if (m_ws)
        m_ws->ensureTagObject(name);
    const QString id = tagKey(name);
    insertAnchorText(doc, caret, QLatin1Char('#') + name,
                     QStringLiteral("yaop-tag://") + id + QLatin1Char('/') + name,
                     span::tagInk(), QString());
    m_blocks[idx].runs = runsFromDoc(doc);
    emit dataChanged(index(row), index(row), { HtmlRole, PlainTextRole, HasMentionRole });
    markDirty();
    setFocus(m_blocks[idx].id, caret + name.length() + 1);
}

void EditorModel::insertDateAt(int row, int caret, QQuickTextDocument *doc, const QString &isoDate)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || !doc)
        return;
    // The chip shows what a reloaded note shows (spancodec: the short label padded to the ISO
    // length), so offsets in the document and in the runs agree.
    const QString label = datelabel::chipTextNow(isoDate, isoDate.contains(QLatin1Char('T')));
    insertAnchorText(doc, caret, label, QStringLiteral("yaop-date://") + isoDate, span::dateInk(), span::dateFill());
    m_blocks[idx].runs = runsFromDoc(doc);
    emit dataChanged(index(row), index(row), { HtmlRole, PlainTextRole, HasMentionRole });
    markDirty();
    setFocus(m_blocks[idx].id, caret + label.length());
}

void EditorModel::insertLinkAt(int row, int caretStart, int selectionEnd, QQuickTextDocument *doc,
                               const QString &url)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || !doc)
        return;
    const auto from = qMin(caretStart, selectionEnd);
    const auto to = qMax(caretStart, selectionEnd);
    QTextDocument *td = doc->textDocument();
    span::applyLink(td, url, from, to);
    m_blocks[idx].runs = runsFromDoc(doc);
    emit dataChanged(index(row), index(row), { HtmlRole, PlainTextRole });
    markDirty();
}

void EditorModel::removeAnchorAt(int row, int caret, QQuickTextDocument *doc)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || !doc)
        return;
    QTextDocument *td = doc->textDocument();
    const int docLen = qMax(0, td->characterCount() - 1);
    if (docLen <= 0)
        return;

    // Inspect the char at caret (or caret - 1 when caret sits at the end of an anchor).
    int probePos = qBound(1, caret > 0 ? caret : 1, docLen);
    QTextCursor pc(td);
    pc.setPosition(probePos);
    if (!pc.charFormat().isAnchor() && caret < docLen) {
        probePos = qBound(1, caret + 1, docLen);
        pc.setPosition(probePos);
    }
    const QTextCharFormat f = pc.charFormat();
    const QString href = f.anchorHref();
    if (!f.isAnchor() || href.isEmpty())
        return;

    int start = probePos - 1;
    int end = probePos;
    while (start > 0) {
        QTextCursor qc(td);
        qc.setPosition(start);
        if (!qc.charFormat().isAnchor() || qc.charFormat().anchorHref() != href)
            break;
        --start;
    }
    while (end < docLen) {
        QTextCursor qc(td);
        qc.setPosition(end + 1);
        if (!qc.charFormat().isAnchor() || qc.charFormat().anchorHref() != href)
            break;
        ++end;
    }

    QTextCursor c(td);
    c.setPosition(start);
    c.setPosition(end, QTextCursor::KeepAnchor);
    c.removeSelectedText();
    c.setCharFormat(QTextCharFormat());

    m_blocks[idx].runs = runsFromDoc(doc);
    emit dataChanged(index(row), index(row), { HtmlRole, PlainTextRole, HasMentionRole });
    emit blockHtmlReplaced(m_blocks[idx].id);
    markDirty();
    scheduleSave(250);
    setFocus(m_blocks[idx].id, start);
}

bool EditorModel::deleteAnchorOnKey(int row, int caret, QQuickTextDocument *doc, bool isDeleteKey)
{
    const int idx = visibleRowToBlockIndex(row);
    if (idx < 0 || !doc)
        return false;
    QTextDocument *td = doc->textDocument();
    const int docLen = qMax(0, td->characterCount() - 1);
    if (docLen <= 0)
        return false;

    const int probePos = isDeleteKey ? (caret + 1) : caret;
    if (probePos < 1 || probePos > docLen)
        return false;

    QTextCursor pc(td);
    pc.setPosition(probePos);
    const QTextCharFormat f = pc.charFormat();
    const QString href = f.anchorHref();
    if (!f.isAnchor() || href.isEmpty())
        return false;

    int start = probePos - 1;
    int end = probePos;
    while (start > 0) {
        QTextCursor qc(td);
        qc.setPosition(start);
        if (!qc.charFormat().isAnchor() || qc.charFormat().anchorHref() != href)
            break;
        --start;
    }
    while (end < docLen) {
        QTextCursor qc(td);
        qc.setPosition(end + 1);
        if (!qc.charFormat().isAnchor() || qc.charFormat().anchorHref() != href)
            break;
        ++end;
    }

    QTextCursor c(td);
    c.setPosition(start);
    c.setPosition(end, QTextCursor::KeepAnchor);
    c.removeSelectedText();
    c.setCharFormat(QTextCharFormat());

    m_blocks[idx].runs = runsFromDoc(doc);
    emit dataChanged(index(row), index(row), { PlainTextRole, HasMentionRole });
    markDirty();
    scheduleSave(250);
    return true;
}

} // namespace pkm
