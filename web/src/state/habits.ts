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

export function isMet(value: Json | undefined, habit: WireObject): boolean {
  if (value === true) return true;
  if (typeof value === 'number') return value >= goalOf(habit);
  return false;
}

/** Whether the habit asks for something on `day`: active, started and (for `weekdays`) chosen. */
export function habitDue(habit: WireObject, day: string): boolean {
  if (habit.trashed_at !== '' || habit.properties['is_template'] === true) return false;
  const state = str(habit.properties['habit_state']) || 'active';
  if (state !== 'active') return false;
  const start = str(habit.properties['habit_start']).slice(0, 10);
  if (start !== '' && day < start) return false;
  if ((str(habit.properties['habit_freq']) || 'daily') === 'weekdays') return weekdaySet(habit).has(weekdayId(day));
  return true;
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

/** Consecutive due periods met, counting back from today; today adds but never breaks it. */
export function streakOf(habit: WireObject, today: string): number {
  const freq = str(habit.properties['habit_freq']) || 'daily';
  const times = typeof habit.properties['habit_times'] === 'number' ? Number(habit.properties['habit_times']) : 3;
  if (freq === 'per_week') return periodStreak(habit, today, 'week', times);
  if (freq === 'per_month') return periodStreak(habit, today, 'month', times);
  const days = weekdaySet(habit);
  let streak = 0;
  let day = today;
  for (let guard = 0; guard < 730; guard += 1) {
    const due = freq !== 'weekdays' || days.has(weekdayId(day));
    if (due) {
      const value = habit.properties[`d:${day}`];
      if (isMet(value, habit)) streak += 1;
      else if (value === 'skip') {
        /* a rest day neither adds nor breaks */
      } else if (day !== today) break;
    }
    day = addDays(day, -1);
  }
  return streak;
}

function periodStreak(habit: WireObject, today: string, period: 'week' | 'month', times: number): number {
  let count = 0;
  let start = period === 'week' ? startOfWeek(today) : `${today.slice(0, 7)}-01`;
  for (let guard = 0; guard < 60; guard += 1) {
    const end = period === 'week' ? addDays(start, 6) : endOfMonth(start);
    const records = countRecords(habit, start, end);
    if (records >= times) count += 1;
    else if (end < today) break;
    start = period === 'week' ? addDays(start, -7) : previousMonth(start);
  }
  return count;
}

function countRecords(habit: WireObject, start: string, end: string): number {
  let total = 0;
  for (const [key, value] of Object.entries(habit.properties)) {
    if (!key.startsWith('d:')) continue;
    const day = key.slice(2);
    if (day < start || day > end) continue;
    if (isMet(value, habit)) total += 1;
  }
  return total;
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

function previousMonth(iso: string): string {
  const date = toUtc(iso);
  date.setUTCMonth(date.getUTCMonth() - 1, 1);
  return fromUtc(date);
}

function endOfMonth(iso: string): string {
  const date = toUtc(iso);
  return fromUtc(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)));
}

function startOfWeek(iso: string): string {
  return addDays(iso, -((toUtc(iso).getUTCDay() + 6) % 7));
}
