// The daily note's side panel: month cells, day marks and the day's lists (src/views/journalday.ts).

import { describe, expect, it } from 'vitest';
import { readWireObject } from '../src/core/model/wireobject';
import type { Json } from '../src/core/model/wire';
import { createdOn, dayMarks, monthCells, noteDay, shiftMonth, tasksDueOn } from '../src/views/journalday';
import { retargetTabs } from '../src/state/tabs';

const obj = (fields: Record<string, Json>) => readWireObject(fields);

describe('monthCells', () => {
  it('starts on Monday and drops the sixth row when the month fits in five weeks', () => {
    const cells = monthCells('2026-11');
    expect(cells[0]).toBe('2026-10-26');
    expect(cells).toHaveLength(42); // November 2026 starts on a Sunday and needs six weeks
    expect(cells[41]).toBe('2026-12-06');
    const feb = monthCells('2027-02');
    expect(feb[0]).toBe('2027-02-01');
    expect(feb).toHaveLength(35);
  });

  it('moves by whole months across years', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });
});

describe('noteDay', () => {
  it('reads the day of a daily note and nothing else', () => {
    expect(noteDay(obj({ id: 'daily-2026-11-28', type_id: 'journal', title: '2026-11-28' }))).toBe('2026-11-28');
    expect(noteDay(obj({ id: 'j1', type_id: 'journal', properties: { date: '2026-11-02' } }))).toBe('2026-11-02');
    expect(noteDay(obj({ id: 'n1', type_id: 'note', title: '2026-11-28' }))).toBe('');
    expect(noteDay(undefined)).toBe('');
  });
});

describe('dayMarks', () => {
  const objects = [
    obj({ id: 'daily-2026-11-10', type_id: 'journal', title: '2026-11-10', created_at: '2026-11-10T08:00:00' }),
    obj({ id: 't1', type_id: 'task', title: 'a', properties: { due_date: '2026-11-12' }, created_at: '2026-11-10T09:00:00' }),
    obj({ id: 't2', type_id: 'task', title: 'b', properties: { due_date: { start: '2026-11-12' } }, created_at: '2026-11-11T09:00:00' }),
    obj({ id: 'n1', type_id: 'note', title: 'c', links: ['daily-2026-11-12', 'daily-2026-11-12'], created_at: '2026-11-10T10:00:00' }),
    obj({ id: 'gone', type_id: 'note', title: 'd', trashed_at: '2026-11-11T00:00:00Z', created_at: '2026-11-10T11:00:00' }),
    obj({ id: 'tpl', type_id: 'note', title: 'e', properties: { is_template: true }, created_at: '2026-11-10T12:00:00' }),
  ];

  it('counts note, tasks due, objects created and references per day', () => {
    const marks = dayMarks(objects, monthCells('2026-11'));
    expect(marks.get('2026-11-10')).toEqual({ note: true, tasks: 0, created: 2, refs: 0 });
    expect(marks.get('2026-11-11')).toEqual({ note: false, tasks: 0, created: 1, refs: 0 });
    expect(marks.get('2026-11-12')).toEqual({ note: false, tasks: 2, created: 0, refs: 1 });
    expect(marks.has('2026-11-13')).toBe(false);
  });

  it('ignores days outside the asked range', () => {
    expect(dayMarks(objects, ['2026-11-12']).size).toBe(1);
  });

  it('lists the tasks of a day open first and what was created that day without the note', () => {
    const done = obj({ id: 't0', type_id: 'task', title: 'a done', properties: { due_date: '2026-11-12', status: 'done' } });
    expect(tasksDueOn([...objects, done], '2026-11-12').map((task) => task.id)).toEqual(['t1', 't2', 't0']);
    expect(createdOn(objects, '2026-11-10').map((object) => object.id)).toEqual(['t1', 'n1']);
  });
});

describe('retargetTabs', () => {
  const tabs = [
    { id: 'today', kind: 'today' as const },
    { id: 'object:x', kind: 'object' as const, target: 'x' },
  ];

  it('puts the new day in the place of the active tab', () => {
    const next = retargetTabs(tabs, 'today', { id: 'object:daily-2026-11-27', kind: 'object', target: 'daily-2026-11-27' });
    expect(next.map((tab) => tab.id)).toEqual(['object:daily-2026-11-27', 'object:x']);
  });

  it('keeps the list when the day is already open', () => {
    expect(retargetTabs(tabs, 'today', { id: 'object:x', kind: 'object', target: 'x' })).toBe(tabs);
  });
});
