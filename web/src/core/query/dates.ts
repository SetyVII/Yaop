// Dates of spec/query.md §Values and §Relative dates.
//
// A date is a bare `YYYY-MM-DD` (the first 10 chars of a timestamp or of a date string) or an
// object `{start, end?}`. Filters also accept `today`, `today+N` and `today-N`, resolved
// against the evaluation's `today` — the device's local day, never this machine's clock.

import { isJsonObject, type Json } from '../model/wire';

const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/** `YYYY-MM-DD` on the calendar, like Go's `time.Parse("2006-01-02", s)` (rejects 02-30). */
function isDay(s: string): boolean {
  if (!DAY.test(s)) return false;
  const year = Number(s.slice(0, 4));
  const month = Number(s.slice(5, 7));
  const day = Number(s.slice(8, 10));
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

/** The first 10 chars of `v` when they are a date (a timestamp uses its UTC date), else null. */
function dayOf(v: Json | undefined): string | null {
  if (typeof v !== 'string' || v.length < 10) return null;
  const day = v.slice(0, 10);
  return isDay(day) ? day : null;
}

/** `[start, end]` of a date value: `end` falls back to `start`; null when it is not a date. */
export type DateInterval = { start: string; end: string };

export function dateInterval(v: Json | undefined): DateInterval | null {
  if (isJsonObject(v)) {
    const start = dayOf(v['start']);
    if (start === null) return null;
    return { start, end: dayOf(v['end']) ?? start };
  }
  const day = dayOf(v);
  return day === null ? null : { start: day, end: day };
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

/** Calendar day arithmetic on a bare day; null when the result is out of range. */
function addDays(day: string, days: number): string | null {
  const date = new Date(Date.UTC(2000, 0, 1));
  // setUTCFullYear avoids the 0–99 → 1900s rule of the Date constructors.
  const month = Number(day.slice(5, 7)) - 1;
  date.setUTCFullYear(Number(day.slice(0, 4)), month, Number(day.slice(8, 10)));
  date.setUTCDate(date.getUTCDate() + days);
  if (!Number.isFinite(date.getTime())) return null;
  const year = pad(date.getUTCFullYear(), 4);
  return `${year}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}`;
}

/** Go's `strconv.Atoi` on the `+N` / `-N` suffix of a relative date. */
function dayOffset(s: string): number | null {
  if (!/^[+-]?[0-9]+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

/** `today`, `today+N`, `today-N` or a literal date, as `YYYY-MM-DD`; null when not a date. */
export function resolveDate(v: Json | undefined, today: string): string | null {
  if (typeof v !== 'string') return null;
  if (v.startsWith('today')) {
    if (!isDay(today)) return null;
    const rest = v.slice('today'.length);
    if (rest === '') return today;
    const offset = dayOffset(rest);
    return offset === null ? null : addDays(today, offset);
  }
  const interval = dateInterval(v);
  return interval === null ? null : interval.start;
}
