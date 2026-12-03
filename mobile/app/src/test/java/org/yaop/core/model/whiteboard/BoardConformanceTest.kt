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

/** The Android screen model reads a board and writes it back without changing a byte. */
class BoardModelRoundTripTest {
    private fun fixture() = JSONObject(
        sequenceOf("../../spec/fixtures", "../spec/fixtures", "spec/fixtures").map { File(it, "whiteboard/board.json") }.first { it.isFile }.readText(),
    )

    @Test
    fun openAndSaveChangesNothing() {
        val fx = fixture()
        val boards = (0 until fx.getJSONArray("legacy").length()).map { fx.getJSONArray("legacy").getJSONObject(it).getJSONObject("expect") } +
            fx.getJSONObject("elements").getJSONObject("properties")
        for (props in boards) {
            val data = BoardModel.toData(props, "b")
            assertEquals(MergeContract.canon(props), MergeContract.canon(BoardModel.applyData(props, data)))
        }
    }

    @Test
    fun editsTouchOnlyTheirElement() {
        val props = fixture().getJSONObject("elements").getJSONObject("properties")
        val data = BoardModel.toData(props, "b")
        val moved = data.copy(nodes = data.nodes.map { if (it.id == "b1") it.copy(x = 333f) else it }.filterNot { it.id == "z2" })
        val out = BoardModel.applyData(props, moved)
        assertEquals(333.0, out.getJSONObject("wb:b1").getDouble("x"), 0.0)
        assertEquals("compact", out.getJSONObject("wb:b1").getString("view"))
        assertEquals(false, out.has("wb:z2"))
        // Untouched: the note keeps its mention run, the unknown kind and the non-element stay.
        assertEquals(MergeContract.canon(props.get("wb:a1")), MergeContract.canon(out.get("wb:a1")))
        assertEquals(MergeContract.canon(props.get("wb:x7")), MergeContract.canon(out.get("wb:x7")))
        assertEquals("not an element", out.getString("wb:bad"))
    }
}
