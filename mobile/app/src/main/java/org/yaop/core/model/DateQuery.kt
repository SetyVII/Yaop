package org.yaop.core.model

import java.text.Normalizer
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit

/**
 * Natural-language dates typed after `@` (docs/product.md §4.5): `@hoy`, `@ahora`, `@mañana 9`,
 * `@vie 15:30`, `@+3`, `@-2w`, `@en 2 semanas`, `@15:30`, `@1/12`, `@2026-12-01`. Mobile has no
 * `mayBecomeDate`: a space never closes its `@` bar.
 * Port of `pkmcore/editor/datequery.cpp` (and `web/src/core/query/datequery.ts`); same cases.
 */
object DateQuery {
    /** [iso] is `YYYY-MM-DD`, or `YYYY-MM-DDTHH:MM` with [hasTime]. [exact]: a whole word or a number. */
    data class Suggestion(
        val key: String,
        val iso: String,
        val hasTime: Boolean,
        val dayOffset: Int,
        val exact: Boolean,
    )

    private class Word(val key: String, val offset: Int, val weekday: Int, val withTime: Boolean, val names: List<String>)

    private val WORDS = listOf(
        Word("now", 0, 0, true, listOf("now", "ahora", "hour", "hora", "time")),
        Word("today", 0, 0, false, listOf("today", "hoy")),
        Word("tomorrow", 1, 0, false, listOf("tomorrow", "manana")),
        Word("yesterday", -1, 0, false, listOf("yesterday", "ayer")),
        Word("weekday", 0, 1, false, listOf("monday", "lunes")),
        Word("weekday", 0, 2, false, listOf("tuesday", "martes")),
        Word("weekday", 0, 3, false, listOf("wednesday", "miercoles")),
        Word("weekday", 0, 4, false, listOf("thursday", "jueves")),
        Word("weekday", 0, 5, false, listOf("friday", "viernes")),
        Word("weekday", 0, 6, false, listOf("saturday", "sabado")),
        Word("weekday", 0, 7, false, listOf("sunday", "domingo")),
        Word("next-week", 7, 0, false, listOf("next week", "proxima semana", "semana que viene")),
    )

    private val MARKS = Regex("\\p{M}+")
    private val SPACES = Regex("\\s+")
    private val TIME = Regex("""^(\d{1,2})(?::(\d{2}))?\s*(am|pm|h)?$""")
    private val ISO = Regex("""^(\d{4})-(\d{2})-(\d{2})$""")
    private val DMY = Regex("""^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$""")
    private val SIGNED = Regex("""^([+-])\s*(\d{1,3})\s*([dws]?)$""")
    private val IN = Regex("""^(?:in|en|dentro de)\s+(\d{1,3})\s*(d|days?|dias?|w|weeks?|semanas?)?$""")
    private val AGO = Regex("""^(?:hace\s+(\d{1,3})\s*(d|dias?|semanas?)?|(\d{1,3})\s*(d|days?|w|weeks?)\s+ago)$""")

    fun fold(s: String): String =
        Normalizer.normalize(s, Normalizer.Form.NFD).replace(MARKS, "").lowercase().trim().replace(SPACES, " ")

    /** Pure: [now] is the local wall clock, [dayFirst] the locale's order for `1/12`. */
    fun suggestions(query: String, now: LocalDateTime, dayFirst: Boolean = true, max: Int = 5): List<Suggestion> {
        val out = mutableListOf<Suggestion>()
        val q = fold(query)
        if (q.isEmpty()) return out
        val today = now.toLocalDate()
        val nowMinutes = now.hour * 60 + now.minute
        var exact = true

        fun add(key: String, day: LocalDate, minutes: Int, offset: Int) {
            if (out.size >= max) return
            var iso = day.toString()
            if (minutes >= 0) iso += String.format(java.util.Locale.ROOT, "T%02d:%02d", minutes / 60, minutes % 60)
            if (out.any { it.iso == iso }) return
            out.add(Suggestion(key, iso, minutes >= 0, offset, exact))
        }

        fun dayOf(w: Word) = if (w.weekday > 0) weekdayOffset(today, w.weekday) else w.offset

        // 1) a time alone: today at that time
        val soloTime = parseTime(q, bareNumberOk = false)
        if (soloTime >= 0) {
            add("time", today, soloTime, 0)
            return out
        }
        // 2) a number of days
        parseOffset(q)?.let { days ->
            add("offset", today.plusDays(days.toLong()), -1, days)
            return out
        }
        // 3) a date, maybe with a time after it
        val space = q.indexOf(' ')
        val date = parseDate(if (space < 0) q else q.substring(0, space), today, dayFirst)
        if (date != null) {
            val time = if (space < 0) -1 else parseTime(q.substring(space + 1), bareNumberOk = true)
            if (space < 0 || time >= 0) add("date", date, time, ChronoUnit.DAYS.between(today, date).toInt())
            return out
        }
        // 4) words, maybe followed by a time ("mañana 9", "friday 15:30")
        for (w in WORDS) {
            for (name in w.names) {
                if (q == name || (q.length >= 2 && name.startsWith(q))) {
                    exact = q == name
                    add(w.key, today.plusDays(dayOf(w).toLong()), if (w.withTime) nowMinutes else -1, dayOf(w))
                    break
                }
                if (q.startsWith("$name ") && !w.withTime) {
                    val time = parseTime(q.substring(name.length + 1), bareNumberOk = true)
                    if (time >= 0) {
                        exact = true
                        add(w.key, today.plusDays(dayOf(w).toLong()), time, dayOf(w))
                        break
                    }
                }
            }
        }
        return out
    }

    private fun weekdayOffset(today: LocalDate, weekday: Int): Int {
        val d = (weekday - today.dayOfWeek.value + 7) % 7
        return if (d == 0) 7 else d
    }

    /** "15:30", "9:05", "9am", "3 pm", "21h", "9" (only after a day word) → minutes since 00:00, or -1. */
    private fun parseTime(t: String, bareNumberOk: Boolean): Int {
        val m = TIME.matchEntire(t) ?: return -1
        val hasColon = m.groups[2] != null
        val suffix = m.groups[3]?.value.orEmpty()
        if (!hasColon && suffix.isEmpty() && !bareNumberOk) return -1
        val rawH = m.groupValues[1].toInt()
        var h = rawH
        val min = if (hasColon) m.groupValues[2].toInt() else 0
        if (suffix == "pm" && h < 12) h += 12 else if (suffix == "am" && h == 12) h = 0
        if (h > 23 || min > 59 || ((suffix == "am" || suffix == "pm") && rawH > 12)) return -1
        return h * 60 + min
    }

    private fun validDate(year: Int, month: Int, day: Int): LocalDate? =
        runCatching { LocalDate.of(year, month, day) }.getOrNull()

    /** "2026-12-01", "1/12", "1/12/2027", "1-12"; a day already gone this year is next year's. */
    private fun parseDate(t: String, today: LocalDate, dayFirst: Boolean): LocalDate? {
        ISO.matchEntire(t)?.let { return validDate(it.groupValues[1].toInt(), it.groupValues[2].toInt(), it.groupValues[3].toInt()) }
        val m = DMY.matchEntire(t) ?: return null
        val a = m.groupValues[1].toInt()
        val b = m.groupValues[2].toInt()
        val day = if (dayFirst) a else b
        val month = if (dayFirst) b else a
        val hasYear = m.groups[3] != null
        var year = if (hasYear) m.groupValues[3].toInt() else today.year
        if (hasYear && year < 100) year += 2000
        val d = validDate(year, month, day)
        if (d != null && !hasYear && d.isBefore(today)) return validDate(year + 1, month, day)
        return d
    }

    /** "+3", "-2", "+2w", "in 3 days", "en 2 semanas", "3 days ago", "hace 3 dias" → days, or null. */
    private fun parseOffset(t: String): Int? {
        fun unit(u: String?) = if (u != null && (u.startsWith('w') || u.startsWith('s'))) 7 else 1
        SIGNED.matchEntire(t)?.let { m ->
            return m.groupValues[2].toInt() * unit(m.groupValues[3]) * (if (m.groupValues[1] == "-") -1 else 1)
        }
        IN.matchEntire(t)?.let { m -> return m.groupValues[1].toInt() * unit(m.groups[2]?.value) }
        AGO.matchEntire(t)?.let { m ->
            return if (m.groups[1] != null) {
                -(m.groupValues[1].toInt() * unit(m.groups[2]?.value))
            } else {
                -(m.groupValues[3].toInt() * unit(m.groups[4]?.value))
            }
        }
        return null
    }
}
