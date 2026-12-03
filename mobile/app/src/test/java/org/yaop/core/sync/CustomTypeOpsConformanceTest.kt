package org.yaop.core.sync

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.yaop.core.model.TagColors
import java.io.File
import java.util.Locale

/** spec/fixtures/types/custom_type_ops.json: a custom type reads the same whichever client wrote it. */
class CustomTypeOpsConformanceTest {
    @Test
    fun readsEveryShape() {
        Locale.setDefault(Locale.forLanguageTag("es"))
        val fx = JSONObject(
            sequenceOf("../../spec/fixtures", "../spec/fixtures", "spec/fixtures")
                .map { File(it, "types/custom_type_ops.json") }.first { it.isFile }.readText(),
        )
        val cases = fx.getJSONArray("cases")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val from = c.getString("from")
            val want = c.getJSONObject("expect")
            val type = SyncContractCodec.typeFromWireJson(c.getJSONObject("wire"))
            assertEquals(from, want.getString("name"), type.name)
            assertEquals(from, want.getString("icon"), type.icon.iconName ?: type.icon.emoji?.takeIf { it != "🏷️" }.orEmpty())
            assertEquals(from, want.getString("color"), if (want.getString("color").isEmpty()) "" else TagColors.nameOf(type.colorHex))
            val props = want.getJSONArray("properties")
            assertEquals(from, props.length(), type.defaultProperties.size)
            for (j in 0 until props.length()) {
                val p = props.getJSONObject(j)
                val got = type.defaultProperties[j]
                assertEquals(from, p.getString("key"), got.id)
                assertEquals(from, p.getString("name"), got.name)
                assertEquals(from, p.getString("kind"), JSONObject(SyncContractCodec.propertyDefToWire(got).toString()).getString("kind"))
            }
        }
    }
}
