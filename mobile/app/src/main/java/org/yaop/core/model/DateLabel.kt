package org.yaop.core.model

import java.text.DateFormat
import java.text.SimpleDateFormat
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Short label of a date pill (spec/text.md, date run; fixture spec/fixtures/date_label/short.json):
 * `14:10` for a time today, else `05/12`, `03/01/27` or `06/12 09:00`. Display only: the span keeps
 * its ISO value.
 */
object DateLabel {
    private val ISO_MINUTES: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm")

    /** Pure: `nowIso` is the local `YYYY-MM-DDTHH:MM`, `dayFirst` the locale's order. */
    fun shortLabel(date: String, hasTime: Boolean, nowIso: String, dayFirst: Boolean = true): String {
        val day = date.take(10)
        val time = if (hasTime || 'T' in date) date.drop(11).take(5) else ""
        if (time.isNotEmpty() && day == nowIso.take(10)) return time
        val y = day.take(4)
        val m = day.substring(5, 7)
        val d = day.substring(8, 10)
        var label = if (dayFirst) "$d/$m" else "$m/$d"
        if (y != nowIso.take(4)) label += "/" + y.takeLast(2)
        return if (time.isEmpty()) label else "$label $time"
    }

    /**
     * The pill's text in the editor: the short label padded with word joiners (zero-width, no line break) to [length], the
     * length of the span's visible string, so caret offsets do not move. Null when it does not fit
     * or the value is not a date (the caller keeps the full form).
     */
    fun chipText(date: String, hasTime: Boolean, length: Int, nowIso: String, dayFirst: Boolean): String? {
        if (!ISO_DAY.matches(date.take(10))) return null
        val label = shortLabel(date, hasTime, nowIso, dayFirst)
        if (label.length > length) return null
        return label + ZERO_WIDTH.toString().repeat(length - label.length)
    }

    /** [chipText] for the device's clock and locale. */
    fun chipTextNow(date: String, hasTime: Boolean, length: Int): String? =
        chipText(date, hasTime, length, localIso(LocalDateTime.now()), dayFirst(Locale.getDefault()))

    fun localIso(now: LocalDateTime): String = now.format(ISO_MINUTES)

    /** True when the locale's short date pattern puts the day before the month (`dd/MM/yy`). */
    fun dayFirstPattern(pattern: String): Boolean {
        val d = pattern.indexOf('d')
        val m = pattern.indexOf('M')
        return d < 0 || m < 0 || d < m
    }

    fun dayFirst(locale: Locale): Boolean =
        (DateFormat.getDateInstance(DateFormat.SHORT, locale) as? SimpleDateFormat)
            ?.let { dayFirstPattern(it.toPattern()) } ?: true

    const val ZERO_WIDTH = '\u2060'
    private val ISO_DAY = Regex("""\d{4}-\d{2}-\d{2}""")
}
