package org.yaop.core.model

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.time.temporal.IsoFields

/** Habit property keys (spec/object.md, habits). Day records are `d:YYYY-MM-DD`. */
object HabitKeys {
    const val KIND = "habit_kind"      // check | count | time
    const val GOAL = "habit_goal"
    const val UNIT = "habit_unit"
    const val FREQ = "habit_freq"      // daily | weekdays | per_week | per_month
    const val DAYS = "habit_days"      // mon..sun
    const val TIMES = "habit_times"
    const val SLOT = "habit_slot"      // morning | afternoon | evening | any
    const val START = "habit_start"
    const val STATE = "habit_state"    // active | paused | archived
    const val DAY_PREFIX = "d:"
    const val SKIP = "skip"

    fun dayKey(date: LocalDate) = DAY_PREFIX + date
}

sealed interface DayRecord {
    data object None : DayRecord
    data class Done(val amount: Double) : DayRecord
    data object Skip : DayRecord
}

/** Pure habit calculations, computed on display only (spec §24: no stored streaks). */
object HabitMath {
    private fun PkmObject.sel(key: String): String? = (property(key) as? PropertyValue.Select)?.selectedOptionId
    private fun PkmObject.num(key: String): Double? = (property(key) as? PropertyValue.Number)?.value

    val PkmObject.isHabit get() = typeId == CanonicalTypeIds.HABIT
    fun kind(h: PkmObject) = h.sel(HabitKeys.KIND) ?: "check"
    fun freq(h: PkmObject) = h.sel(HabitKeys.FREQ) ?: "daily"
    fun state(h: PkmObject) = h.sel(HabitKeys.STATE) ?: "active"
    fun slot(h: PkmObject) = h.sel(HabitKeys.SLOT) ?: "any"
    fun goal(h: PkmObject) = h.num(HabitKeys.GOAL)?.takeIf { it > 0 } ?: 1.0
    fun times(h: PkmObject) = h.num(HabitKeys.TIMES)?.let { kotlin.math.floor(it).toInt().coerceAtLeast(1) } ?: 3
    fun unit(h: PkmObject) = (h.property(HabitKeys.UNIT) as? PropertyValue.RichText)?.spans?.joinToString("") { (it as? InlineSpan.Text)?.text ?: "" } ?: ""
    fun start(h: PkmObject): LocalDate? =
        (h.property(HabitKeys.START) as? PropertyValue.DateRange)?.startDate?.take(10)?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    private fun days(h: PkmObject): Set<String> = when (val v = h.property(HabitKeys.DAYS)) {
        is PropertyValue.MultiSelect -> v.selectedOptionIds.toSet()
        is PropertyValue.ObjectRelation -> v.targetObjectIds.toSet()
        else -> emptySet()
    }.ifEmpty { DayOfWeek.entries.map(::code).toSet() }

    fun record(h: PkmObject, date: LocalDate): DayRecord = when (val v = h.property(HabitKeys.dayKey(date))) {
        is PropertyValue.Checkbox -> if (v.checked) DayRecord.Done(1.0) else DayRecord.None
        is PropertyValue.Number -> v.value?.let { DayRecord.Done(it) } ?: DayRecord.None
        is PropertyValue.Select -> if (v.selectedOptionId == HabitKeys.SKIP) DayRecord.Skip else DayRecord.None
        is PropertyValue.RichText -> if (unitText(v) == HabitKeys.SKIP) DayRecord.Skip else DayRecord.None
        else -> DayRecord.None
    }
    private fun unitText(v: PropertyValue.RichText) = v.spans.joinToString("") { (it as? InlineSpan.Text)?.text ?: "" }

    private fun code(d: DayOfWeek) = d.name.take(3).lowercase()

    /** Scheduled: on or after `habit_start` and, with `weekdays`, a chosen day (spec/habits.md). */
    private fun scheduled(h: PkmObject, date: LocalDate): Boolean {
        start(h)?.let { if (date.isBefore(it)) return false }
        return freq(h) != "weekdays" || code(date.dayOfWeek) in days(h)
    }

    /** Is a record expected on [date]? (per_week/per_month are flexible: any day counts.) */
    fun isDue(h: PkmObject, date: LocalDate): Boolean = state(h) == "active" && scheduled(h, date)

    /** 0..1 progress of one day; Skip counts as complete (it never breaks anything). */
    fun dayProgress(h: PkmObject, date: LocalDate): Float = when (val r = record(h, date)) {
        DayRecord.None -> 0f
        DayRecord.Skip -> 1f
        is DayRecord.Done -> if (kind(h) == "check") 1f else (r.amount / goal(h)).toFloat().coerceIn(0f, 1f)
    }

    /** Met day: `check` → `true`; `count`/`time` → a number ≥ goal. */
    fun isMet(h: PkmObject, date: LocalDate): Boolean = when (val v = h.property(HabitKeys.dayKey(date))) {
        is PropertyValue.Checkbox -> kind(h) == "check" && v.checked
        is PropertyValue.Number -> kind(h) != "check" && (v.value ?: -1.0) >= goal(h)
        else -> false
    }

    // ---- spec/habits.md: streak, best streak, 30-day rate, total (fixtures/habits) ----

    private enum class Status { MET, OPEN, REST, MISSED }

    private fun flexible(h: PkmObject) = freq(h) == "per_week" || freq(h) == "per_month"

    /** `habit_start`, else the earliest record day; null = no history. */
    private fun firstDay(h: PkmObject): LocalDate? = start(h) ?: h.properties.keys
        .filter { it.startsWith(HabitKeys.DAY_PREFIX) }
        .mapNotNull { runCatching { LocalDate.parse(it.removePrefix(HabitKeys.DAY_PREFIX)) }.getOrNull() }.minOrNull()

    private fun counted(h: PkmObject, d: LocalDate, first: LocalDate, today: LocalDate) =
        !d.isBefore(first) && !d.isAfter(today) && scheduled(h, d)

    private fun periodStart(h: PkmObject, d: LocalDate): LocalDate = when (freq(h)) {
        "per_week" -> d.with(DayOfWeek.MONDAY)
        "per_month" -> d.withDayOfMonth(1)
        else -> d
    }
    private fun periodEnd(h: PkmObject, ps: LocalDate): LocalDate = when (freq(h)) {
        "per_week" -> ps.plusDays(6)
        "per_month" -> ps.withDayOfMonth(ps.lengthOfMonth())
        else -> ps
    }

    private fun status(h: PkmObject, ps: LocalDate, first: LocalDate, today: LocalDate): Status {
        val target = if (flexible(h)) times(h) else 1
        var days = 0; var met = 0; var skips = 0
        var d = ps
        val end = periodEnd(h, ps)
        while (!d.isAfter(end)) {
            if (counted(h, d, first, today)) {
                days++
                if (isMet(h, d)) met++ else if (record(h, d) is DayRecord.Skip) skips++
            }
            d = d.plusDays(1)
        }
        return when {
            met >= target -> Status.MET
            ps == periodStart(h, today) -> Status.OPEN
            days == 0 || met + skips >= target -> Status.REST
            else -> Status.MISSED
        }
    }

    /** Consecutive met periods counting back from today's; the open period adds but never breaks it. */
    fun streak(h: PkmObject, today: LocalDate): Int {
        val first = firstDay(h) ?: return 0
        var n = 0
        var ps = periodStart(h, today)
        while (!periodEnd(h, ps).isBefore(first)) {
            when (status(h, ps, first, today)) {
                Status.MET -> n++
                Status.MISSED -> return n
                else -> Unit
            }
            ps = periodStart(h, ps.minusDays(1))
        }
        return n
    }

    fun bestStreak(h: PkmObject, today: LocalDate): Int {
        val first = firstDay(h) ?: return 0
        val current = periodStart(h, today)
        var best = 0; var run = 0
        var ps = periodStart(h, first)
        while (!ps.isAfter(current)) {
            when (status(h, ps, first, today)) {
                Status.MET -> { run++; best = maxOf(best, run) }
                Status.MISSED -> run = 0
                else -> Unit
            }
            ps = periodEnd(h, ps).plusDays(1)
        }
        return best
    }

    /** Integer percent over the last 30 days; skips and an unmet today are left out. */
    fun rate30(h: PkmObject, today: LocalDate): Int {
        val first = firstDay(h) ?: return 0
        var due = 0; var met = 0
        for (i in 0 until 30) {
            val d = today.minusDays(i.toLong())
            if (!counted(h, d, first, today) || record(h, d) is DayRecord.Skip) continue
            val ok = isMet(h, d)
            if (d == today && !ok) continue
            due++; if (ok) met++
        }
        if (due == 0) return 0
        val length = when (freq(h)) { "per_week" -> 7; "per_month" -> 30; else -> 1 }
        val target = if (length == 1) 1 else times(h)
        return Math.round(100.0 * met * length / (due * target)).toInt().coerceAtMost(100)
    }

    /** Met days that count, up to today. */
    fun total(h: PkmObject, today: LocalDate): Int {
        val first = firstDay(h) ?: return 0
        return h.properties.keys.count { k ->
            if (!k.startsWith(HabitKeys.DAY_PREFIX)) return@count false
            val d = runCatching { LocalDate.parse(k.removePrefix(HabitKeys.DAY_PREFIX)) }.getOrNull()
            d != null && counted(h, d, first, today) && isMet(h, d)
        }
    }

    // ---- writes (one key per day, so merges never collide) ----

    private fun withRecord(h: PkmObject, date: LocalDate, v: PropertyValue?): PkmObject {
        val key = HabitKeys.dayKey(date)
        val props = if (v == null) h.properties - key else h.properties + (key to v)
        return h.copy(properties = props, updatedAt = java.time.Instant.now().toString())
    }

    /** Tap: check toggles; count/time adds [step] (wraps to cleared once the goal is exceeded by a tap at goal). */
    fun tap(h: PkmObject, date: LocalDate, step: Double = 1.0): PkmObject {
        if (kind(h) == "check") {
            return withRecord(h, date, if (isMet(h, date)) null else PropertyValue.Checkbox(true))
        }
        val cur = (record(h, date) as? DayRecord.Done)?.amount ?: 0.0
        return if (cur >= goal(h)) withRecord(h, date, null) else withRecord(h, date, PropertyValue.Number(cur + step))
    }

    fun setAmount(h: PkmObject, date: LocalDate, amount: Double?): PkmObject =
        withRecord(h, date, amount?.let { if (kind(h) == "check") PropertyValue.Checkbox(it > 0) else PropertyValue.Number(it) })

    fun setSkip(h: PkmObject, date: LocalDate, skip: Boolean): PkmObject =
        withRecord(h, date, if (skip) PropertyValue.Select(HabitKeys.SKIP) else null)

    fun dueOn(all: List<PkmObject>, date: LocalDate): List<PkmObject> = dueToday(all, date)

    /** Active habits due today, ordered by slot (morning, afternoon, evening, any) then title. */
    fun dueToday(all: List<PkmObject>, today: LocalDate): List<PkmObject> {
        val order = mapOf("morning" to 0, "afternoon" to 1, "evening" to 2, "any" to 3)
        return all.filter { it.isHabit && !it.isTemplate && isDue(it, today) }
            .sortedWith(compareBy({ order[slot(it)] ?: 3 }, { it.plainTitle.lowercase() }))
    }
}
