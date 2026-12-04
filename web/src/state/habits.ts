// Habit maths (docs/habits.md §3.3), computed on display only and never stored. Records are
// `properties["d:YYYY-MM-DD"]`: `true`, a number or `"skip"`. Mirrors desktop HabitMath.qml.

import type { Json } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const SLOT_ORDER: Record<string, number> = { morning: 0, afternoon: 1, evening: 2, any: 3 };

export function kindOf(habit: WireObject): string {
  return str(habit.properties['habit_kind']) || 'check';
}

export function goalOf(habit: WireObject): number {
  const goal = habit.properties['habit_goal'];
  return typeof goal === 'number' && goal > 0 ? goal : 1;
}

/** A met day (spec/habits.md): `check` → `true`; `count` / `time` → a number ≥ the goal. */
export function isMet(value: Json | undefined, habit: WireObject): boolean {
  if (kindOf(habit) === 'check') return value === true;
  return typeof value === 'number' && value >= goalOf(habit);
}

/** Whether the habit asks for something on `day`: active, started and (for `weekdays`) chosen. */
export function habitDue(habit: WireObject, day: string): boolean {
  if (habit.trashed_at !== '' || habit.properties['is_template'] === true) return false;
  const state = str(habit.properties['habit_state']) || 'active';
  return state === 'active' && scheduled(habit, day);
}

/** 0…1 toward the day's goal; a rest day (`skip`) reads as full. */
export function habitProgress(habit: WireObject, day: string): number {
  const value = habit.properties[`d:${day}`];
  if (value === undefined || value === null || value === false) return 0;
  if (value === 'skip') return 1;
  if (kindOf(habit) === 'check') return 1;
  if (typeof value !== 'number') return 0;
  return Math.min(1, Math.max(0, value / goalOf(habit)));
}

/**
 * The record a tap writes for `day` (undefined = remove the key): `check` toggles, `count` and
 * `time` add one until the goal and then clear (docs/habits.md §4: tap = check/uncheck or +1).
 */
export function nextHabitValue(habit: WireObject, day: string): Json | undefined {
  const value = habit.properties[`d:${day}`];
  if (kindOf(habit) === 'check') return value === true ? undefined : true;
  const current = typeof value === 'number' ? value : 0;
  return current >= goalOf(habit) ? undefined : current + 1;
}

/** The habits due on `day`, by time of day and then title (docs/habits.md: the slot only sorts). */
export function habitsDueOn(habits: WireObject[], day: string): WireObject[] {
  return habits
    .filter((habit) => habit.type_id === 'habit' && habitDue(habit, day))
    .sort((a, b) => {
      const slotA = SLOT_ORDER[str(a.properties['habit_slot']) || 'any'] ?? 3;
      const slotB = SLOT_ORDER[str(b.properties['habit_slot']) || 'any'] ?? 3;
      if (slotA !== slotB) return slotA - slotB;
      return a.title.localeCompare(b.title);
    });
}

// ---- spec/habits.md: streak, best streak, 30-day rate, total (fixtures/habits) ----

type Status = 'met' | 'open' | 'rest' | 'missed';

/** Consecutive met periods counting back from today's; the open period adds but never breaks it. */
export function streakOf(habit: WireObject, today: string): number {
  const first = firstDay(habit);
  if (first === '') return 0;
  let count = 0;
  for (let start = periodStart(habit, today); periodEnd(habit, start) >= first; start = periodStart(habit, addDays(start, -1))) {
    const status = periodStatus(habit, start, first, today);
    if (status === 'met') count += 1;
    else if (status === 'missed') break;
  }
  return count;
}

/** The longest run of met periods from the first day to today's period. */
export function bestStreakOf(habit: WireObject, today: string): number {
  const first = firstDay(habit);
  if (first === '') return 0;
  const current = periodStart(habit, today);
  let best = 0;
  let run = 0;
  for (let start = periodStart(habit, first); start <= current; start = addDays(periodEnd(habit, start), 1)) {
    const status = periodStatus(habit, start, first, today);
    if (status === 'met') best = Math.max(best, (run += 1));
    else if (status === 'missed') run = 0;
  }
  return best;
}

/** Integer percent over the last 30 days; skips and an unmet today are left out. */
export function rate30Of(habit: WireObject, today: string): number {
  const first = firstDay(habit);
  if (first === '') return 0;
  let due = 0;
  let met = 0;
  for (let i = 0; i < 30; i += 1) {
    const day = addDays(today, -i);
    const value = habit.properties[`d:${day}`];
    if (!counted(habit, day, first, today) || value === 'skip') continue;
    const ok = isMet(value, habit);
    if (day === today && !ok) continue;
    due += 1;
    if (ok) met += 1;
  }
  if (due === 0) return 0;
  const freq = freqOf(habit);
  const length = freq === 'per_week' ? 7 : freq === 'per_month' ? 30 : 1;
  const target = length === 1 ? 1 : timesOf(habit);
  return Math.min(100, Math.round((100 * met * length) / (due * target)));
}

/** Met days that count, up to today. */
export function totalOf(habit: WireObject, today: string): number {
  const first = firstDay(habit);
  let total = 0;
  for (const [key, value] of Object.entries(habit.properties)) {
    if (key.startsWith('d:') && counted(habit, key.slice(2), first, today) && isMet(value, habit)) total += 1;
  }
  return total;
}

function periodStatus(habit: WireObject, start: string, first: string, today: string): Status {
  const freq = freqOf(habit);
  const target = freq === 'per_week' || freq === 'per_month' ? timesOf(habit) : 1;
  let days = 0;
  let met = 0;
  let skips = 0;
  for (let day = start, end = periodEnd(habit, start); day <= end; day = addDays(day, 1)) {
    if (!counted(habit, day, first, today)) continue;
    const value = habit.properties[`d:${day}`];
    days += 1;
    if (isMet(value, habit)) met += 1;
    else if (value === 'skip') skips += 1;
  }
  if (met >= target) return 'met';
  if (start === periodStart(habit, today)) return 'open';
  if (days === 0 || met + skips >= target) return 'rest';
  return 'missed';
}

function scheduled(habit: WireObject, day: string): boolean {
  const start = str(habit.properties['habit_start']).slice(0, 10);
  if (start !== '' && day < start) return false;
  return freqOf(habit) !== 'weekdays' || weekdaySet(habit).has(weekdayId(day));
}

function counted(habit: WireObject, day: string, first: string, today: string): boolean {
  return first !== '' && day >= first && day <= today && scheduled(habit, day);
}

/** `habit_start`, else the earliest record day; '' = no history. */
function firstDay(habit: WireObject): string {
  const start = str(habit.properties['habit_start']).slice(0, 10);
  if (start !== '') return start;
  let first = '';
  for (const key of Object.keys(habit.properties)) {
    if (key.startsWith('d:') && (first === '' || key.slice(2) < first)) first = key.slice(2);
  }
  return first;
}

function freqOf(habit: WireObject): string {
  return str(habit.properties['habit_freq']) || 'daily';
}

function timesOf(habit: WireObject): number {
  const times = habit.properties['habit_times'];
  return typeof times === 'number' ? Math.max(1, Math.floor(times)) : 3;
}

function periodStart(habit: WireObject, day: string): string {
  const freq = freqOf(habit);
  if (freq === 'per_week') return addDays(day, -((toUtc(day).getUTCDay() + 6) % 7));
  if (freq === 'per_month') return `${day.slice(0, 7)}-01`;
  return day;
}

function periodEnd(habit: WireObject, start: string): string {
  const freq = freqOf(habit);
  if (freq === 'per_week') return addDays(start, 6);
  if (freq === 'per_month') return endOfMonth(start);
  return start;
}

function weekdaySet(habit: WireObject): Set<string> {
  const value = habit.properties['habit_days'];
  if (!Array.isArray(value)) return new Set(WEEKDAYS);
  const days = value.filter((item): item is string => typeof item === 'string');
  return new Set(days.length > 0 ? days : WEEKDAYS);
}

function weekdayId(day: string): string {
  return WEEKDAYS[(toUtc(day).getUTCDay() + 6) % 7] ?? 'mon';
}

function str(value: Json | undefined): string {
  return typeof value === 'string' ? value : '';
}

function toUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

function fromUtc(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function addDays(iso: string, days: number): string {
  const date = toUtc(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return fromUtc(date);
}

function endOfMonth(iso: string): string {
  const date = toUtc(iso);
  return fromUtc(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)));
}
