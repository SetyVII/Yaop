package org.yaop.core.sync

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.yaop.core.model.Block
import org.yaop.core.model.toTextSpan
import org.yaop.ui.editor.BlockOperations
import kotlin.random.Random

/**
 * Three devices edit many objects at random without seeing each other, then exchange states in
 * every order: all of them must end with the same bytes (spec/merge.md §Merge algebra).
 */
class MergeRandomDevicesTest {

    private val metaKeys = listOf("field_hlc", "block_hlc", "deleted_blocks", "block_anchor")

    private fun hlc(ms: Int, device: Int) = "%013d-0000-%08x".format(1_790_000_000_000L + ms, 0xaaaaaaaaL + device)

    private fun stamped(prev: JSONObject?, next: JSONObject, now: String): JSONObject {
        val meta = MergeContract.Meta(
            MergeContract.metaFromJson(prev?.optJSONObject("field_hlc")),
            MergeContract.metaFromJson(prev?.optJSONObject("block_hlc")),
            MergeContract.metaFromJson(prev?.optJSONObject("deleted_blocks")),
            MergeContract.anchorsFromJson(prev?.optJSONObject("block_anchor")),
        )
        val result = MergeContract.stamp(prev, next, meta, now)
        if (!result.changed) return prev ?: next
        val out = JSONObject(next.toString())
        metaKeys.forEach { out.remove(it) }
        out.put("hlc", now)
        out.put("field_hlc", MergeContract.metaToJson(result.meta.fieldHlc))
        out.put("block_hlc", MergeContract.metaToJson(result.meta.blockHlc))
        out.put("deleted_blocks", MergeContract.metaToJson(result.meta.deletedBlocks))
        val anchors = JSONObject()
        result.meta.blockAnchor.forEach { (id, a) -> anchors.put(id, JSONObject().put("after", a.after).put("hlc", a.hlc)) }
        out.put("block_anchor", anchors)
        return out
    }

    private fun randomEdit(rng: Random, source: JSONObject, tick: Int): JSONObject {
        val next = JSONObject(source.toString())
        val props = next.getJSONObject("properties")
        when (rng.nextInt(8)) {
            0 -> next.put("title", "title $tick")
            1 -> if (rng.nextInt(3) == 0) props.remove("status") else props.put("status", listOf("a", "b", "c").random(rng))
            2 -> next.put("trashed_at", if (next.optString("trashed_at").isEmpty()) "2026-12-02T10:00:00Z" else "")
            else -> {
                val blocks = SyncContractCodec.structuredJsonToBlocks(props.getJSONArray("blocks")).toMutableList()
                val at = if (blocks.isEmpty()) 0 else rng.nextInt(blocks.size)
                val added = Block.Paragraph("n$tick-${rng.nextInt(1_000_000)}", "text $tick".toTextSpan())
                val edited = when (if (blocks.isEmpty()) 0 else rng.nextInt(5)) {
                    0 -> blocks.also { it.add(at, added) }
                    1 -> blocks.also { it.removeAt(at) }
                    2 -> blocks.also { it[at] = BlockOperations.withText(it[at], "edit $tick") }
                    3 -> BlockOperations.moveBlocks(blocks, setOf(blocks[at].id), if (rng.nextBoolean()) 1 else -1)
                    else -> BlockOperations.indentBlocks(blocks, setOf(blocks[at].id), 1)
                }
                props.put("blocks", SyncContractCodec.blocksToStructuredJson(edited))
            }
        }
        return next
    }

    private fun converged(o: JSONObject): String {
        val copy = JSONObject(o.toString())
        listOf("updated_at", "raw_body").forEach { copy.remove(it) }
        return MergeContract.canon(copy)
    }

    @Test
    fun devicesConvergeInEveryOrder() {
        for (seed in 1..300) {
            val rng = Random(seed)
            val base = JSONObject()
                .put("id", "obj-$seed").put("type_id", "note").put("title", "base")
                .put("created_at", "2026-12-01T00:00:00Z").put("schema_version", 1)
                .put(
                    "properties",
                    JSONObject().put(
                        "blocks",
                        SyncContractCodec.blocksToStructuredJson(
                            List(1 + rng.nextInt(6)) { Block.Paragraph("b$it", "base $it".toTextSpan()) },
                        ),
                    ),
                )
            var tick = 1
            val origin = stamped(null, base, hlc(tick, 0))
            val devices = MutableList(3) { JSONObject(origin.toString()) }
            repeat(30) {
                tick += 1
                val at = rng.nextInt(3)
                devices[at] = stamped(devices[at], randomEdit(rng, devices[at], tick), hlc(tick, at))
                // Now and then one device hears from another in the middle of the work.
                if (rng.nextInt(6) == 0) {
                    val from = rng.nextInt(3)
                    if (from != at) devices[at] = MergeContract.merge(devices[at], devices[from])
                }
            }
            val (a, b, c) = devices
            val folds = listOf(
                MergeContract.merge(MergeContract.merge(a, b), c),
                MergeContract.merge(a, MergeContract.merge(b, c)),
                MergeContract.merge(MergeContract.merge(c, a), b),
                MergeContract.merge(c, MergeContract.merge(b, a)),
            ).map(::converged)
            folds.forEachIndexed { i, fold -> assertEquals("seed $seed fold $i", folds[0], fold) }
            val merged = JSONObject(folds[0])
            assertEquals("seed $seed idempotent", folds[0], converged(MergeContract.merge(merged, merged)))
            val ids = merged.getJSONObject("properties").optJSONArray("blocks") ?: JSONArray()
            val list = (0 until ids.length()).map { ids.getJSONObject(it).getString("id") }
            assertEquals("seed $seed unique block ids", list.size, list.toSet().size)
        }
    }
}
