package org.yaop.core.model

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.LocalDateTime
import java.util.Locale

/** spec/fixtures/date_label/short.json: the same short pill label on every client. */
class DateLabelConformanceTest {
    @Test
    fun shortLabelsMatchTheFixture() {
        val fx = JSONObject(
            sequenceOf("../../spec/fixtures", "../spec/fixtures", "spec/fixtures")
                .map { File(it, "date_label/short.json") }.first { it.isFile }.readText(),
        )
        val cases = fx.getJSONArray("cases")
        assertTrue(cases.length() > 0)
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val got = DateLabel.shortLabel(
                c.getString("date"),
                c.getBoolean("has_time"),
                c.getString("now"),
                dayFirst = c.getString("order") != "mdy",
            )
            assertEquals(c.getString("name"), c.getString("label"), got)
        }
    }

    @Test
    fun chipTextKeepsTheVisibleLength() {
        val chip = DateLabel.chipText("2026-12-06T09:00", true, length = 17, nowIso = "2026-12-05T14:10", dayFirst = true)
        assertEquals("06/12 09:00" + "\u2060".repeat(6), chip)
        assertNull(DateLabel.chipText("date", false, length = 5, nowIso = "2026-12-05T14:10", dayFirst = true))
        assertNull(DateLabel.chipText("2026-12-06", false, length = 3, nowIso = "2026-12-05T14:10", dayFirst = true))
    }

    @Test
    fun clockAndLocale() {
        assertEquals("2026-12-05T09:07", DateLabel.localIso(LocalDateTime.of(2026, 12, 5, 9, 7)))
        assertTrue(DateLabel.dayFirstPattern("dd/MM/yy"))
        assertFalse(DateLabel.dayFirstPattern("M/d/yy"))
        assertTrue(DateLabel.dayFirst(Locale.forLanguageTag("es-ES")))
        assertFalse(DateLabel.dayFirst(Locale.US))
    }
}
