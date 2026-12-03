package org.yaop.core.model.whiteboard

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.yaop.core.sync.MergeContract
import java.io.File

/** spec/fixtures/whiteboard/board.json and links/derive_whiteboard.json: the same board everywhere. */
class BoardConformanceTest {
    private fun fixture(path: String) = JSONObject(
        sequenceOf("../../spec/fixtures", "../spec/fixtures", "spec/fixtures").map { File(it, path) }.first { it.isFile }.readText(),
    )

    @Test
    fun legacyAndOrder() {
        val fx = fixture("whiteboard/board.json")
        val legacy = fx.getJSONArray("legacy")
        for (i in 0 until legacy.length()) {
            val c = legacy.getJSONObject(i)
            assertEquals(
                c.getString("from"),
                MergeContract.canon(c.getJSONObject("expect")),
                MergeContract.canon(Board.fromLegacy(c.getJSONObject("canvas_data"))),
            )
        }
        val els = fx.getJSONObject("elements")
        assertEquals(MergeContract.canon(els.getJSONArray("expect_ids")), MergeContract.canon(Board.elementIds(els.getJSONObject("properties"))))
    }

    @Test
    fun boardLinks() {
        val fx = fixture("links/derive_whiteboard.json")
        val want = fx.getJSONArray("expect_links").let { a -> (0 until a.length()).map { a.getString(it) } }
        assertEquals(want, MergeContract.deriveLinks(fx.getJSONObject("object")))
    }
}
