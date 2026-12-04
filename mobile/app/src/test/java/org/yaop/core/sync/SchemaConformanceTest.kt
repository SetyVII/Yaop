package org.yaop.core.sync

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.yaop.core.model.SchemaOps
import java.io.File

/** spec/fixtures/schema/change_type.json: same loose keys and errors as Go, C++ and web. */
class SchemaConformanceTest {
    private fun fixture(): JSONObject = JSONObject(
        sequenceOf("../../spec/fixtures", "../spec/fixtures", "spec/fixtures")
            .map { File(it, "schema/change_type.json") }.first { it.isFile }.readText(),
    )

    private fun toList(arr: JSONArray?): List<String> =
        if (arr == null) emptyList() else (0 until arr.length()).map { arr.getString(it) }

    @Test
    fun changeTypeMatchesContractFixture() {
        val cases = fixture().getJSONArray("cases")
        assert(cases.length() >= 6) { "expected at least 6 cases" }
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val name = c.getString("name")
            val obj = c.getJSONObject("object")
            val to = c.getString("to")
            val toKeys = toList(c.optJSONArray("to_keys"))
            val expect = c.getJSONObject("expect")

            val result = SchemaOps.changeTypeWire(obj, to, toKeys)
            val wantErr = expect.optString("error", "")
            if (wantErr.isNotEmpty()) {
                assertEquals(name, wantErr, result.error)
                continue
            }
            assertNull(name, result.error)
            assertEquals(name, expect.getString("type_id"), result.typeId)
            assertEquals(name, toList(expect.optJSONArray("loose")), result.loose)

            // Round-trip through PkmObject preserves every property untouched.
            if (expect.has("properties")) {
                val wireIn = JSONObject(obj.toString()).apply {
                    put("id", "o1")
                    put("title", "T")
                }
                val parsed = SyncContractCodec.fromServerJson(wireIn)
                val (updated, objRes) = SchemaOps.changeType(parsed, to, toKeys)
                assertNull(name, objRes.error)
                assertEquals(name, expect.getString("type_id"), updated.typeId)
                assertEquals(name, toList(expect.optJSONArray("loose")), objRes.loose)
                val outProps = SyncContractCodec.toServerJson(updated).getJSONObject("properties")
                val wantProps = expect.getJSONObject("properties")
                val it = wantProps.keys()
                while (it.hasNext()) {
                    val k = it.next()
                    assertEquals("$name prop $k", wantProps.get(k).toString(), outProps.get(k).toString())
                }
            }
        }
    }
}
