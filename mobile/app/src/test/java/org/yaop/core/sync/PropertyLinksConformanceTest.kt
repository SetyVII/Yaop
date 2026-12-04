package org.yaop.core.sync

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

/** spec/fixtures/property_links/derive.json: the property_links a client writes on save. */
class PropertyLinksConformanceTest {
    @Test
    fun derivesLikeEveryClient() {
        val fx = JSONObject(
            sequenceOf("../../spec/fixtures", "../spec/fixtures", "spec/fixtures")
                .map { File(it, "property_links/derive.json") }.first { it.isFile }.readText(),
        )
        val cases = fx.getJSONArray("cases")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val want = c.getJSONArray("expect").let { a -> (0 until a.length()).map { a.getString(it) } }
            assertEquals(c.getString("name"), want, MergeContract.derivePropertyLinks(c.getString("id"), c.getJSONObject("properties")))
        }
    }
}
