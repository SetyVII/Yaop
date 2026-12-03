package org.yaop.ui.editor

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.yaop.core.model.Block
import org.yaop.core.model.HeadingLevel
import org.yaop.core.model.toTextSpan
import org.yaop.core.sync.MergeContract
import org.yaop.core.sync.SyncContractCodec
import kotlin.random.Random

/**
 * Random documents and long random interaction sequences (seeded, so a failure replays): whatever
 * the user does, no text is lost, ids stay unique, the wire form is stable and no edit hides a
 * block that was on screen.
 */
class BlockRandomInteractionsTest {

    private fun randomBlock(rng: Random, at: Int): Block {
        val spans = if (rng.nextInt(4) == 0) emptyList() else "w$at ñé 🚀".toTextSpan()
        val id = "b$at"
        val indent = rng.nextInt(4)
        return when (rng.nextInt(9)) {
            0 -> Block.Heading(id, HeadingLevel.H2, spans, indentLevel = indent)
            1 -> Block.BulletList(id, spans = spans, indentLevel = indent)
            2 -> Block.NumberedList(id, number = 1, spans = spans, indentLevel = indent)
            3 -> Block.Todo(id, checked = rng.nextBoolean(), spans = spans, indentLevel = indent)
            4, 5 -> Block.Toggle(id, spans = spans, isExpanded = rng.nextBoolean(), indentLevel = indent)
            6 -> Block.Quote(id, spans = spans, indentLevel = indent)
            7 -> Block.Divider(id)
            else -> Block.Paragraph(id, spans, indentLevel = indent)
        }
    }

    private fun letters(blocks: List<Block>) =
        blocks.joinToString("") { BlockOperations.extractPlainText(it) }.filterNot { it.isWhitespace() }.toList().sorted()

    private fun visibleIds(blocks: List<Block>) =
        BlockOperations.computeVisibleBlocks(blocks).map { it.block.id }

    private fun wire(blocks: List<Block>) =
        MergeContract.canon(SyncContractCodec.blocksToStructuredJson(blocks))

    @Test
    fun longSequencesKeepTheDocumentSound() {
        for (seed in 1..200) {
            val rng = Random(seed)
            var blocks = BlockOperations.renumberLists(List(4 + rng.nextInt(20)) { randomBlock(rng, it) })
            for (step in 0 until 150) {
                val entry = BlockOperations.computeVisibleBlocks(blocks).random(rng)
                val index = entry.originalIndex
                val current = entry.block
                val before = blocks
                var focus: String? = null
                val op = rng.nextInt(6)
                val where = "seed $seed step $step op $op ${current::class.simpleName}@$index"
                when (op) {
                    0 -> if (BlockOperations.canIndent(current)) {
                        val caret = rng.nextInt(BlockOperations.extractPlainText(current).length + 1)
                        when (val split = BlockOperations.splitOnEnterAtOffset(current, caret)) {
                            is BlockSplitResult.ExitList ->
                                blocks = blocks.toMutableList().also { it[index] = split.convertedBlock }
                            is BlockSplitResult.Split -> {
                                blocks = BlockOperations.insertSplit(blocks, index, split)
                                focus = split.newNextBlock.id
                            }
                        }
                    }
                    1 -> if (BlockOperations.canIndent(current)) {
                        when (val back = BlockOperations.handleBackspaceOnEmpty(blocks, index)) {
                            is BlockBackspaceResult.DemoteToParagraph ->
                                blocks = BlockOperations.keepVisible(
                                    before,
                                    blocks.toMutableList().also { it[index] = back.demotedBlock },
                                )
                            is BlockBackspaceResult.DeleteEmptyBlock -> {
                                blocks = back.updatedBlocks
                                focus = back.previousBlockId
                            }
                            is BlockBackspaceResult.MergeWithPrevious -> {
                                blocks = back.updatedBlocks
                                focus = back.previousBlockId
                            }
                            BlockBackspaceResult.NoOp -> Unit
                        }
                    }
                    2 -> blocks = BlockOperations.indentBlocks(blocks, setOf(current.id), if (rng.nextBoolean()) 1 else -1)
                    3 -> blocks = BlockOperations.moveBlocks(blocks, setOf(current.id), if (rng.nextBoolean()) 1 else -1)
                    4 -> {
                        if (current is Block.Toggle) {
                            blocks = blocks.toMutableList().also { it[index] = current.copy(isExpanded = !current.isExpanded) }
                        }
                        continue
                    }
                    else -> if (blocks.size < 60) {
                        val copied = BlockOperations.duplicateBlocks(blocks, setOf(current.id))
                        assertEquals("$where: ids", copied.size, copied.map { it.id }.toSet().size)
                    }
                }
                blocks = BlockOperations.renumberLists(blocks)

                val ids = blocks.map { it.id }.toSet()
                val now = visibleIds(blocks).toSet()
                assertEquals("$where: unique ids", blocks.size, ids.size)
                assertEquals("$where: no text lost or invented", letters(before), letters(blocks))
                assertTrue("$where: the caret lands on a visible block", focus == null || focus in now)
                for (id in visibleIds(before)) {
                    assertTrue("$where: $id stays on screen", id !in ids || id in now)
                }
                assertEquals(
                    "$where: wire round trip",
                    wire(blocks),
                    wire(SyncContractCodec.structuredJsonToBlocks(SyncContractCodec.blocksToStructuredJson(blocks))),
                )
            }
        }
    }

    @Test
    fun closedToggleKeepsItsHiddenChildren() {
        val toggle = Block.Toggle("tog", spans = "tog".toTextSpan(), isExpanded = false)
        val kid = Block.Paragraph("kid", "kid".toTextSpan(), indentLevel = 1)
        val next = Block.Paragraph("next", "next".toTextSpan())
        val blocks = listOf(toggle, kid, next)

        val split = BlockOperations.splitOnEnterAtOffset(toggle, 3) as BlockSplitResult.Split
        val entered = BlockOperations.insertSplit(blocks, 0, split).map { it.id }
        assertEquals(listOf("tog", "kid", split.newNextBlock.id, "next"), entered)

        val back = BlockOperations.handleBackspaceOnEmpty(blocks, 2) as BlockBackspaceResult.MergeWithPrevious
        assertEquals("tog", back.previousBlockId)
        assertEquals("tognext", BlockOperations.extractPlainText(back.updatedBlocks[0]))

        val moved = BlockOperations.moveBlocks(blocks, setOf("tog"), 1).map { it.id }
        assertEquals(listOf("next", "tog", "kid"), moved)

        val indented = BlockOperations.indentBlocks(blocks, setOf("next"), 1)
        assertTrue((indented[0] as Block.Toggle).isExpanded)
    }
}
