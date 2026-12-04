pragma Singleton
import QtQuick

// Habit maths (spec §24), computed on display only. Mirrors mobile HabitMath.
QtObject {
    function iso(d) { return Qt.formatDate(d, "yyyy-MM-dd") }
    function kind(h) { return h.kind || "check" }
    function goal(h) { const g = Number(h.goal); return typeof h.goal === "number" && g > 0 ? g : 1 }
    function isDue(h, d) { return (h.state || "active") === "active" && scheduled(h, iso(d)) }
    function isSkip(h, d) { return !!h && !!h.rec && h.rec[iso(d)] === "skip" }
    function progress(h, d) {
        if (!h || !h.rec) return 0
        const v = h.rec[iso(d)]
        if (v === undefined || v === null || v === false) return 0
        if (v === "skip") return 1
        if (kind(h) === "check") return 1
        return Math.min(1, Number(v) / goal(h))
    }
    function met(h, d) { return metDay(h, iso(d)) }

    // ---- spec/habits.md (fixtures/habits, run by the selftest); days are "yyyy-MM-dd" ----
    function metDay(h, day) {
        const v = h.rec ? h.rec[day] : undefined
        return kind(h) === "check" ? v === true : typeof v === "number" && v >= goal(h)
    }
    function freq(h) { return h.freq || "daily" }
    function times(h) { return typeof h.times === "number" ? Math.max(1, Math.floor(h.times)) : 3 }
    function startDay(h) { return h.start ? String(h.start).substring(0, 10) : "" }
    function weekday(day) { const d = utc(day); return ["sun","mon","tue","wed","thu","fri","sat"][d.getUTCDay()] }
    function scheduled(h, day) {
        const s = startDay(h)
        if (s !== "" && day < s) return false
        if (freq(h) !== "weekdays") return true
        const days = (h.days || []).filter(x => typeof x === "string")
        return days.length === 0 || days.indexOf(weekday(day)) >= 0
    }
    function firstDay(h) {
        let first = startDay(h)
        if (first !== "") return first
        for (const k in (h.rec || {})) if (first === "" || k < first) first = k
        return first
    }
    function counted(h, day, first, today) { return first !== "" && day >= first && day <= today && scheduled(h, day) }
    function utc(day) { const p = day.split("-").map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])) }
    function addDays(day, n) { const d = utc(day); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().substring(0, 10) }
    function periodStart(h, day) {
        if (freq(h) === "per_week") return addDays(day, -((utc(day).getUTCDay() + 6) % 7))
        if (freq(h) === "per_month") return day.substring(0, 7) + "-01"
        return day
    }
    function periodEnd(h, start) {
        if (freq(h) === "per_week") return addDays(start, 6)
        if (freq(h) === "per_month") { const d = utc(start); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().substring(0, 10) }
        return start
    }
    function status(h, start, first, today) {
        const target = freq(h) === "per_week" || freq(h) === "per_month" ? times(h) : 1
        let days = 0, ok = 0, skips = 0
        for (let d = start, end = periodEnd(h, start); d <= end; d = addDays(d, 1)) {
            if (!counted(h, d, first, today)) continue
            days++
            if (metDay(h, d)) ok++
            else if (h.rec && h.rec[d] === "skip") skips++
        }
        if (ok >= target) return "met"
        if (start === periodStart(h, today)) return "open"
        if (days === 0 || ok + skips >= target) return "rest"
        return "missed"
    }
    function todayIso(today) { return iso(today || new Date()) }
    // Consecutive met periods counting back from today's; the open period adds but never breaks it.
    function streak(h, today) {
        if (!h) return 0
        const t = todayIso(today), first = firstDay(h)
        if (first === "") return 0
        let n = 0
        for (let s = periodStart(h, t); periodEnd(h, s) >= first; s = periodStart(h, addDays(s, -1))) {
            const st = status(h, s, first, t)
            if (st === "met") n++
            else if (st === "missed") break
        }
        return n
    }
    function bestStreak(h, today) {
        if (!h) return 0
        const t = todayIso(today), first = firstDay(h)
        if (first === "") return 0
        let best = 0, run = 0
        for (let s = periodStart(h, first), cur = periodStart(h, t); s <= cur; s = addDays(periodEnd(h, s), 1)) {
            const st = status(h, s, first, t)
            if (st === "met") best = Math.max(best, ++run)
            else if (st === "missed") run = 0
        }
        return best
    }
    // Integer percent over the last 30 days; skips and an unmet today are left out.
    function rate30(h, today) {
        if (!h) return 0
        const t = todayIso(today), first = firstDay(h)
        if (first === "") return 0
        let due = 0, ok = 0
        for (let i = 0; i < 30; i++) {
            const d = addDays(t, -i)
            if (!counted(h, d, first, t) || (h.rec && h.rec[d] === "skip")) continue
            const m = metDay(h, d)
            if (d === t && !m) continue
            due++; if (m) ok++
        }
        if (due === 0) return 0
        const len = freq(h) === "per_week" ? 7 : freq(h) === "per_month" ? 30 : 1
        return Math.min(100, Math.round(100 * ok * len / (due * (len === 1 ? 1 : times(h)))))
    }
    function total(h, today) {
        if (!h) return 0
        const t = todayIso(today), first = firstDay(h)
        let n = 0
        for (const k in (h.rec || {})) if (counted(h, k, first, t) && metDay(h, k)) n++
        return n
    }
    function tap(h, d) {
        const key = iso(d)
        if (kind(h) === "check") ws.setHabitDay(h.id, key, met(h, d) ? null : true)
        else {
            const cur = Number(h.rec[key] || 0)
            ws.setHabitDay(h.id, key, cur >= goal(h) ? null : cur + 1)
        }
    }
    function find(id) {
        const all = ws ? ws.habits() : []
        for (let i = 0; i < all.length; i++) if (all[i].id === id) return all[i]
        return null
    }
}
