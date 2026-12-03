package org.yaop.core.model

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File
import java.time.LocalDateTime

/** spec/fixtures/journal/day_start.json: the same journal day on every client. */
class JournalDayConformanceTest {
    @Test
    fun readsAndDates() {
        val fx = JSONObject(
            sequenceOf("../../spec/fixtures", "../spec/fixtures", "spec/fixtures")
                .map { File(it, "journal/day_start.json") }.first { it.isFile }.readText(),
        )
        assertEquals(JournalDay.VAULT_SETTINGS_ID, fx.getJSONObject("settings_object").getString("id"))
        val read = fx.getJSONArray("read")
        for (i in 0 until read.length()) {
            val c = read.getJSONObject(i)
            val v = if (c.isNull("value")) null else c.get("value")
            assertEquals("$v", c.getInt("hour"), JournalDay.dayStartsAtOf(v))
        }
        val dates = fx.getJSONArray("journal_date")
        for (i in 0 until dates.length()) {
            val c = dates.getJSONObject(i)
            val got = JournalDay.dateOf(LocalDateTime.parse(c.getString("local_time")), c.getInt("day_starts_at"))
            assertEquals(c.getString("local_time"), c.getString("date"), got.toString())
        }
    }
}
