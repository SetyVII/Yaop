package org.yaop.ui.editor

import androidx.compose.ui.text.TextRange
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.yaop.core.model.Block
import org.yaop.core.model.InlineSpan
import org.yaop.core.model.toVisibleString

class InlineInsertionTest {
    private fun para(id: String, text: String, indent: Int = 0) =
        Block.Paragraph(id = id, spans = listOf(InlineSpan.Text(text)), indentLevel = indent)

    private fun audio(id: String, line: Block?) =
        Block.Audio(id = id, assetId = "a1", durationSeconds = 3, indentLevel = line?.indentLevel ?: 0)

    private val mention = InlineSpan.Mention(targetObjectId = "o1", fallbackText = "Ana")

    @Test
    fun liveQueryIsReplacedAndCaretLandsAfterInsert() {
        val spans = listOf(InlineSpan.Text("hola #ta"))
        val r = insertAtLiveQuery(spans, LIVE_TAG_QUERY_REGEX, listOf(InlineSpan.Tag("tarea")), null)
        assertEquals(listOf(InlineSpan.Text("hola "), InlineSpan.Tag("tarea")), r.spans)
        assertEquals(r.spans.toVisibleString().length, r.caret)
    }

    @Test
    fun withoutQueryInsertsAtCaretOrOverSelection() {
        val spans = listOf(InlineSpan.Text("abcdef"))
        val x = listOf(InlineSpan.Text("X"))
        val atCaret = insertAtLiveQuery(spans, LIVE_MENTION_QUERY_REGEX, x, TextRange(2, 4))
        assertEquals("abXcdef", atCaret.spans.toVisibleString())
        assertEquals(3, atCaret.caret)
        val overSelection = insertAtLiveQuery(spans, LIVE_MENTION_QUERY_REGEX, x, TextRange(4, 2), replaceSelection = true)
        assertEquals("abXef", overSelection.spans.toVisibleString())
    }

    @Test
    fun aPillIsNotReadAsALiveQuery() {
        val spans = listOf(mention, InlineSpan.Text(" "))
        assertNull(LIVE_MENTION_QUERY_REGEX.findLiveQuery(spans, spans.toVisibleString()))
        assertEquals(spans, withoutLiveQuery(spans, LIVE_MENTION_QUERY_REGEX))
    }

    @Test
    fun lineWithOnlyTheQueryBecomesTheMediaBlockFollowedByAParagraph() {
        val edit = placeMentionMedia(listOf(para("p1", "@son", indent = 2)), "p1", insertAfterText = false, ::audio)!!
        assertEquals(2, edit.blocks.size)
        assertEquals("p1", edit.blocks[0].id)
        assertTrue(edit.blocks[0] is Block.Audio)
        assertEquals(2, edit.blocks[1].indentLevel)
        assertEquals(edit.blocks[1].id, edit.focusBlockId)
        assertEquals(0, edit.caret)
    }

    @Test
    fun lineWithTextKeepsItAndGetsMediaAfterOnlyWhenAsked() {
        val blocks = listOf(para("p1", "nota @son"), para("p2", "fin"))
        assertNull(placeMentionMedia(blocks, "p1", insertAfterText = false, ::audio))
        val edit = placeMentionMedia(blocks, "p1", insertAfterText = true, ::audio)!!
        assertEquals(listOf("p1", edit.blocks[1].id, "p2"), edit.blocks.map { it.id })
        assertEquals("nota ", BlockOperations.extractSpans(edit.blocks[0]).toVisibleString())
        assertEquals("p2", edit.focusBlockId)
    }

    @Test
    fun noTargetAppendsMediaAndParagraph() {
        val edit = placeMentionMedia(emptyList(), null, insertAfterText = false, ::audio)!!
        assertTrue(edit.blocks[0] is Block.Audio)
        assertEquals(edit.blocks[1].id, edit.focusBlockId)
    }

    @Test
    fun mentionReplacesQueryOrGoesInANewParagraphAfterABlockWithoutText() {
        val edit = insertMentionSpan(listOf(para("p1", "ver @an")), "p1", null, mention)
        assertEquals(listOf(InlineSpan.Text("ver "), mention, InlineSpan.Text(" ")), BlockOperations.extractSpans(edit.blocks[0]))
        assertEquals("p1", edit.focusBlockId)
        assertEquals("ver ".length + mention.toVisibleString().length + 1, edit.caret)

        val divider = Block.Divider(id = "d1")
        val after = insertMentionSpan(listOf(divider), "d1", null, mention)
        assertEquals(2, after.blocks.size)
        assertEquals(after.blocks[1].id, after.focusBlockId)
    }
}
