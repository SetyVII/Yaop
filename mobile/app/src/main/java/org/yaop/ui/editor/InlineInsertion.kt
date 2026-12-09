package org.yaop.ui.editor

import androidx.compose.ui.text.TextRange
import org.yaop.core.model.Block
import org.yaop.core.model.InlineSpan
import org.yaop.core.model.RichSpanEngine
import org.yaop.core.model.toVisibleString
import java.util.UUID

// Pure edits behind the editor's `@` and `#` menus: they take blocks and return blocks.

// `+` and `:` let dates through: `@+3`, `@15:30`, `@vie 15:30` (DateQuery).
internal val LIVE_MENTION_QUERY_REGEX = Regex("""(?<=^|[\s(\[])@([a-zA-Z0-9_/\-.#:+\u0080-￿ ]*)$""")
internal val LIVE_TAG_QUERY_REGEX = Regex("""(?<=^|[\s(\[])#([a-zA-Z0-9_\u0080-￿]*)$""")

/**
 * A live `@`/`#` query in the text after the last pill. The visible text of a mention, date or
 * tag (`@Marcos Vidal`, `@2026-12-05`) would otherwise read as a query still being typed.
 */
internal fun Regex.findLiveQuery(spans: List<InlineSpan>, visible: String): MatchResult? {
    var offset = 0
    var afterLastPill = 0
    for (span in spans) {
        offset += span.toVisibleString().length
        if (span !is InlineSpan.Text) afterLastPill = offset
    }
    return find(visible, afterLastPill.coerceAtMost(visible.length))
}

/** New spans of a block and the caret right after what was inserted. */
internal data class SpanInsert(val spans: List<InlineSpan>, val caret: Int)

/** New blocks, the block to focus and the caret in it. */
internal data class BlocksEdit(val blocks: List<Block>, val focusBlockId: String, val caret: Int)

/**
 * Puts [insert] in place of the live query [regex] finds in [spans]. Without one it goes at the
 * caret, or over the selection when [replaceSelection].
 */
internal fun insertAtLiveQuery(
    spans: List<InlineSpan>,
    regex: Regex,
    insert: List<InlineSpan>,
    selection: TextRange?,
    replaceSelection: Boolean = false,
): SpanInsert {
    val visible = spans.toVisibleString()
    val match = regex.findLiveQuery(spans, visible)
    val (prefix, tail) = when {
        match != null -> {
            val (before, after) = RichSpanEngine.splitAt(spans, match.range.first)
            val (_, tailAfterQuery) = RichSpanEngine.splitAt(after, match.value.length)
            (before + insert) to tailAfterQuery
        }
        replaceSelection -> {
            val start = minOf(selection?.start ?: visible.length, selection?.end ?: visible.length)
                .coerceIn(0, visible.length)
            val end = maxOf(selection?.start ?: visible.length, selection?.end ?: visible.length)
                .coerceIn(0, visible.length)
            val (before, afterStart) = RichSpanEngine.splitAt(spans, start)
            val (_, after) = RichSpanEngine.splitAt(afterStart, end - start)
            (before + insert) to after
        }
        else -> {
            val caret = (selection?.start ?: visible.length).coerceIn(0, visible.length)
            val (before, after) = RichSpanEngine.splitAt(spans, caret)
            (before + insert) to after
        }
    }
    return SpanInsert(
        spans = RichSpanEngine.coalesce(prefix + tail),
        caret = RichSpanEngine.coalesce(prefix).toVisibleString().length,
    )
}

/** [spans] without the live query [regex] finds; unchanged when there is none. */
internal fun withoutLiveQuery(spans: List<InlineSpan>, regex: Regex): List<InlineSpan> {
    val match = regex.findLiveQuery(spans, spans.toVisibleString()) ?: return spans
    val (before, after) = RichSpanEngine.splitAt(spans, match.range.first)
    val (_, tailAfterQuery) = RichSpanEngine.splitAt(after, match.value.length)
    return RichSpanEngine.coalesce(before + tailAfterQuery)
}

private fun newId() = UUID.randomUUID().toString()

/**
 * Places a media block (audio, image, PDF) picked from the `@` menu at block [targetId].
 * A line holding only the `@query` becomes the media block. A line with more text keeps it and
 * gets the media block after it when [insertAfterText]; otherwise returns null so the caller
 * inserts an inline mention. Without a target the block goes at the end. A paragraph follows
 * the media block when it would end the document, and takes the focus.
 *
 * [makeMedia] builds the block with the given id, copying indent, group and color from the line.
 */
internal fun placeMentionMedia(
    blocks: List<Block>,
    targetId: String?,
    insertAfterText: Boolean,
    makeMedia: (id: String, line: Block?) -> Block,
): BlocksEdit? {
    val idx = if (targetId != null) blocks.indexOfFirst { it.id == targetId } else -1
    if (idx == -1) {
        val next = Block.Paragraph(id = newId(), spans = emptyList())
        return BlocksEdit(blocks + listOf(makeMedia(newId(), null), next), next.id, 0)
    }
    val current = blocks[idx]
    val remaining = withoutLiveQuery(BlockOperations.extractSpans(current), LIVE_MENTION_QUERY_REGEX)
    val lineIsOnlyQuery = remaining.toVisibleString().trim().isEmpty() &&
        BlockOperations.withSpans(current, remaining) !== current
    val updated = blocks.toMutableList()
    val mediaAt = when {
        lineIsOnlyQuery -> {
            updated[idx] = makeMedia(current.id, current)
            idx
        }
        insertAfterText -> {
            val cleaned = BlockOperations.withSpans(current, remaining)
            if (cleaned !== current) updated[idx] = cleaned
            updated.add(idx + 1, makeMedia(newId(), current))
            idx + 1
        }
        else -> return null
    }
    val focusId = if (mediaAt == updated.lastIndex) {
        val next = Block.Paragraph(id = newId(), spans = emptyList(), indentLevel = current.indentLevel)
        updated.add(next)
        next.id
    } else {
        updated[mediaAt + 1].id
    }
    return BlocksEdit(updated, focusId, 0)
}

/**
 * Inserts [mention] and a space in block [targetId], replacing the live `@query` or the
 * selection. A block without text (divider, image…) gets a new paragraph after it holding the
 * mention; without a target the paragraph goes at the end.
 */
internal fun insertMentionSpan(
    blocks: List<Block>,
    targetId: String?,
    selection: TextRange?,
    mention: InlineSpan.Mention,
): BlocksEdit {
    val pill = listOf(mention, InlineSpan.Text(" "))
    val idx = if (targetId != null) blocks.indexOfFirst { it.id == targetId } else -1
    if (idx == -1) {
        val paragraph = Block.Paragraph(id = newId(), spans = pill)
        return BlocksEdit(blocks + paragraph, paragraph.id, paragraph.spans.toVisibleString().length)
    }
    val current = blocks[idx]
    val insert = insertAtLiveQuery(
        BlockOperations.extractSpans(current),
        LIVE_MENTION_QUERY_REGEX,
        pill,
        selection,
        replaceSelection = true,
    )
    val updatedCurrent = BlockOperations.withSpans(current, insert.spans)
    val updated = blocks.toMutableList()
    if (updatedCurrent === current) {
        val paragraph = Block.Paragraph(id = newId(), spans = pill)
        updated.add(idx + 1, paragraph)
        return BlocksEdit(updated, paragraph.id, paragraph.spans.toVisibleString().length)
    }
    updated[idx] = updatedCurrent
    return BlocksEdit(updated, current.id, insert.caret)
}
