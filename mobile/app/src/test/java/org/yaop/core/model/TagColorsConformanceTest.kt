package org.yaop.core.model

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.yaop.core.sync.MergeContract
import java.io.File

/** spec/fixtures/tags/colors.json: the same tag colour on every client. */
class TagColorsConformanceTest {
    private val fx = JSONObject(
        sequenceOf("../../spec/fixtures", "../spec/fixtures", "spec/fixtures").map { File(it, "tags/colors.json") }
            .first { it.isFile }.readText(),
    )

    @Test
    fun paletteReadAndDefault() {
        val palette = fx.getJSONObject("palette")
        for (name in palette.keys()) assertEquals(name, palette.getString(name), TagColors.hexOf(name))
        val read = fx.getJSONArray("read")
        for (i in 0 until read.length()) {
            val c = read.getJSONObject(i)
            val want = if (c.isNull("name")) "" else c.getString("name")
            assertEquals(c.getString("value"), want, TagColors.nameOf(c.getString("value")))
        }
        val defaults = fx.getJSONArray("default")
        for (i in 0 until defaults.length()) {
            val c = defaults.getJSONObject(i)
            assertEquals(c.getString("tag"), c.getString("key"), MergeContract.tagKey(c.getString("tag")))
            assertEquals(c.getString("tag"), c.getString("name"), TagColors.defaultFor(c.getString("tag")))
        }
    }
}
