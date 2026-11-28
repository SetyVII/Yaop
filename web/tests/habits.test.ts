// Habit maths shown by the Habits view and the day panel (src/state/habits.ts, docs/habits.md §3.3).

import { describe, expect, it } from 'vitest';
import { readWireObject } from '../src/core/model/wireobject';
import type { Json } from '../src/core/model/wire';
import { habitDue, habitProgress, habitsDueOn, nextHabitValue, streakOf } from '../src/state/habits';

const habit = (id: string, properties: Record<string, Json>, title = id) =>
  readWireObject({ id, type_id: 'habit', title, properties });

describe('habitDue', () => {
  it('follows state, start day and chosen weekdays', () => {
    expect(habitDue(habit('a', {}), '2026-11-28')).toBe(true);
    expect(habitDue(habit('a', { habit_state: 'paused' }), '2026-11-28')).toBe(false);
    expect(habitDue(habit('a', { habit_start: '2026-11-29' }), '2026-11-28')).toBe(false);
    // 2026-11-28 is a Saturday
    expect(habitDue(habit('a', { habit_freq: 'weekdays', habit_days: ['mon', 'sat'] }), '2026-11-28')).toBe(true);
    expect(habitDue(habit('a', { habit_freq: 'weekdays', habit_days: ['mon'] }), '2026-11-28')).toBe(false);
  });

  it('sorts the day by time slot, then title', () => {
    const list = habitsDueOn(
      [habit('z', { habit_slot: 'evening' }, 'Leer'), habit('y', {}, 'Agua'), habit('x', { habit_slot: 'morning' }, 'Correr')],
      '2026-11-28',
    );
    expect(list.map((item) => item.title)).toEqual(['Correr', 'Leer', 'Agua']);
  });
});

describe('tap and progress', () => {
  it('toggles a check habit', () => {
    const h = habit('a', {});
    expect(nextHabitValue(h, '2026-11-28')).toBe(true);
    const done = habit('a', { 'd:2026-11-28': true });
    expect(habitProgress(done, '2026-11-28')).toBe(1);
    expect(nextHabitValue(done, '2026-11-28')).toBeUndefined();
  });

  it('adds one to a count habit until the goal, then clears', () => {
    const h = habit('a', { habit_kind: 'count', habit_goal: 2, 'd:2026-11-28': 1 });
    expect(habitProgress(h, '2026-11-28')).toBe(0.5);
    expect(nextHabitValue(h, '2026-11-28')).toBe(2);
    const full = habit('a', { habit_kind: 'count', habit_goal: 2, 'd:2026-11-28': 2 });
    expect(nextHabitValue(full, '2026-11-28')).toBeUndefined();
    const rest = habit('a', { habit_kind: 'count', habit_goal: 2, 'd:2026-11-28': 'skip' });
    expect(nextHabitValue(rest, '2026-11-28')).toBe(1);
  });
});

describe('streakOf', () => {
  it('counts back from today; an unmet today and a rest day do not break it', () => {
    const h = habit('a', { 'd:2026-11-27': true, 'd:2026-11-26': 'skip', 'd:2026-11-25': true });
    expect(streakOf(h, '2026-11-28')).toBe(2);
    const gap = habit('a', { 'd:2026-11-28': true, 'd:2026-11-26': true });
    expect(streakOf(gap, '2026-11-28')).toBe(1);
  });
});
