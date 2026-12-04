package org.yaop.core.sync

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.yaop.core.model.PropertyValue
import org.yaop.core.model.toPlainText
import java.io.File

/** spec/fixtures/types/task_status_aliases.json: legacy task status aliases normalize the same everywhere. */
class TaskStatusAliasConformanceTest {
    private fun fixture(): JSONObject = JSONObject(
        sequenceOf("../../spec/fixtures", "../spec/fixtures", "spec/fixtures")
            .map { File(it, "types/task_status_aliases.json") }.first { it.isFile }.readText(),
    )

    @Test
    fun normalizesLegacyTaskStatusAliasesLikeEveryClient() {
        val cases = fixture().getJSONArray("cases")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val typeId = c.getString("type_id")
            val raw = c.getString("raw")
            val want = c.getString("expect")
            val wire = JSONObject().apply {
                put("id", "o1")
                put("type_id", typeId)
                put("title", "T")
                put("properties", JSONObject().apply { put("status", raw) })
            }
            val parsed = SyncContractCodec.fromServerJson(wire)
            val got = when (val v = parsed.properties["status"]) {
                is PropertyValue.Select -> v.selectedOptionId ?: ""
                is PropertyValue.RichText -> v.spans.toPlainText()
                else -> ""
            }
            assertEquals("$typeId:$raw", want, got)
        }
    }
}
