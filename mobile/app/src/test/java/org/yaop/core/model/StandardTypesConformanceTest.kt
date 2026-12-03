package org.yaop.core.model

import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * spec/types.md: the standard types are the same on every platform. Android's [DefaultTypes] must
 * carry exactly the properties, kinds, option ids and option colours of
 * spec/fixtures/types/standard.json (desktop and Go check the same file).
 */
class StandardTypesConformanceTest {
    private val fx = JSONObject(
        sequenceOf("../../spec/fixtures", "../spec/fixtures", "spec/fixtures")
            .map { File(it, "types/standard.json") }.first { it.isFile }.readText(),
    )

    private fun kindOf(k: PropertyKind) = when (k) {
        PropertyKind.RICH_TEXT -> "text"
        PropertyKind.NUMBER -> "number"
        PropertyKind.DATE_RANGE -> "date"
        PropertyKind.SELECT -> "select"
        PropertyKind.MULTI_SELECT -> "multi_select"
        PropertyKind.CHECKBOX -> "checkbox"
        PropertyKind.URL -> "url"
        PropertyKind.OBJECT_SELECT -> "object"
        PropertyKind.MEDIA_REF -> "media"
    }

    @Test
    fun androidTypesMatchTheFixture() {
        val diffs = mutableListOf<String>()
        val types = fx.getJSONArray("types")
        for (i in 0 until types.length()) {
            val t = types.getJSONObject(i)
            val id = t.getString("id")
            val mine = DefaultTypes.ALL.find { it.id == id }
            if (mine == null) {
                diffs += "$id: missing type"
                continue
            }
            val props = t.optJSONArray("properties") ?: continue
            val want = (0 until props.length()).map { props.getJSONObject(it) }
            val gotKeys = mine.defaultProperties.map { it.id }
            val wantKeys = want.map { it.getString("key") }
            if (gotKeys != wantKeys) diffs += "$id: keys $gotKeys want $wantKeys"
            for (p in want) {
                val key = p.getString("key")
                val got = mine.defaultProperties.find { it.id == key } ?: continue
                if (kindOf(got.kind) != p.getString("kind")) diffs += "$id.$key: kind ${kindOf(got.kind)} want ${p.getString("kind")}"
                if (got.isSystem != p.optBoolean("system", false)) diffs += "$id.$key: system ${got.isSystem}"
                val opts = p.optJSONArray("options") ?: continue
                val wantOpts = (0 until opts.length()).map { opts.getJSONObject(it) }
                val gotIds = got.options.map { it.id }
                val wantIds = wantOpts.map { it.getString("id") }
                if (gotIds != wantIds) diffs += "$id.$key: options $gotIds want $wantIds"
                for (o in wantOpts) {
                    val g = got.options.find { it.id == o.getString("id") } ?: continue
                    if (TagColors.nameOf(g.colorHex) != o.getString("color")) {
                        diffs += "$id.$key.${o.getString("id")}: colour ${TagColors.nameOf(g.colorHex)} want ${o.getString("color")}"
                    }
                }
            }
        }
        assertTrue("Android DefaultTypes differ from standard.json:\n" + diffs.joinToString("\n"), diffs.isEmpty())
    }
}
