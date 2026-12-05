package org.yaop.core.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime

/** The same cases as pkmcore/tests/datequery_tests.cpp: `@` dates parse alike on every client. */
class DateQueryTest {
    // Thursday 26 November 2026, 14:07
    private val now = LocalDateTime.of(2026, 11, 26, 14, 7)

    private fun first(q: String, dayFirst: Boolean = true) =
        DateQuery.suggestions(q, now, dayFirst).firstOrNull()?.iso.orEmpty()

    @Test
    fun words() {
        assertEquals("2026-11-26", first("today"))
        assertEquals("2026-11-26", first("Hoy"))
        assertEquals("2026-11-27", first("mañana"))
        assertEquals("2026-11-27", first("manana"))
        assertEquals("2026-11-27", first("tom"))
        assertEquals("2026-11-25", first("ayer"))
        assertEquals("2026-11-25", first("yesterday"))
        assertEquals("2026-11-26T14:07", first("now"))
        assertEquals("2026-11-26T14:07", first("ahora"))
        assertEquals("2026-11-26T14:07", first("hora"))
        assertEquals("2026-11-26T14:07", first("hour"))
        assertEquals("2026-11-27", first("friday"))
        assertEquals("2026-11-27", first("vie"))
        assertEquals("2026-12-03", first("jueves"))
        assertEquals("2026-12-02", first("miercoles"))
        assertEquals("2026-12-03", first("next week"))
        assertEquals("2026-12-03", first("proxima semana"))
    }

    @Test
    fun offsetsTimesAndDates() {
        assertEquals("2026-11-29", first("+3"))
        assertEquals("2026-11-24", first("-2"))
        assertEquals("2026-12-10", first("+2w"))
        assertEquals("2026-11-29", first("in 3 days"))
        assertEquals("2026-12-10", first("en 2 semanas"))
        assertEquals("2026-11-23", first("hace 3 dias"))
        assertEquals("2026-11-23", first("3 days ago"))
        assertEquals("2026-11-26T15:30", first("15:30"))
        assertEquals("2026-11-26T09:00", first("9am"))
        assertEquals("2026-11-26T15:00", first("3 pm"))
        assertEquals("2026-11-26T21:00", first("21h"))
        assertEquals("2026-11-27T09:00", first("mañana 9"))
        assertEquals("2026-11-27T15:30", first("friday 15:30"))
        assertEquals("2026-12-01", first("2026-12-01"))
        assertEquals("2026-12-01", first("1/12"))
        assertEquals("2027-01-12", first("1/12", dayFirst = false))
        assertEquals("2027-12-25T18:00", first("25/12/27 18:00"))
        assertEquals("2027-11-01", first("1/11"))
    }

    @Test
    fun notDates() {
        for (q in listOf("31/2", "25:00", "13pm", "ana", "book", "h", "", "9")) assertEquals(q, "", first(q))
    }

    @Test
    fun orderKeysAndExactness() {
        val ma = DateQuery.suggestions("ma", now)
        assertTrue(ma.size == 2 && ma[0].key == "tomorrow" && ma[1].iso == "2026-12-01")
        val ho = DateQuery.suggestions("ho", now)
        assertTrue(ho.size == 2 && ho[0].hasTime && !ho[1].hasTime)
        assertEquals("now", DateQuery.suggestions("now", now).first().key)
        assertTrue(DateQuery.suggestions("hoy", now).first().exact)
        assertFalse(ma[0].exact)
        assertTrue(DateQuery.suggestions("+3", now).first().exact)
    }
}
