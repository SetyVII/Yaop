// The daily note's side panel (desktop CalendarPage side + MiniMonth): which month cells to draw,
// what each day holds (note, tasks due, objects created, references) and the day's lists.
// Pure: every input is the object list, so tests need no workspace.

import type { Json } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';

export interface DayMarks {
  note: boolean;
  tasks: number;
  created: number;
  refs: number;
}

const ISO_DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

/** The day a journal object stands for ('' when it is not a daily note). */
export function noteDay(object: WireObject | undefined): string {
  if (!object || object.type_id !== 'journal') return '';
  if (object.id.startsWith('daily-') && ISO_DAY.test(object.id.slice(6))) return object.id.slice(6);
  const date = object.properties['date'];
  if (typeof date === 'string' && ISO_DAY.test(date.slice(0, 10))) return date.slice(0, 10);
  return ISO_DAY.test(object.title) ? object.title : '';
}

/** Local calendar day of a stored timestamp (`created_at` is UTC; "created today" is local). */
export function createdDay(stamp: string): string {
  const date = new Date(stamp);
  if (Number.isNaN(date.getTime())) return ISO_DAY.test(stamp.slice(0, 10)) ? stamp.slice(0, 10) : '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Due day of a task (`due_date` is a day or a `{start, end}` range). */
export function dueDay(value: Json | undefined): string {
  if (typeof value === 'string') return value.slice(0, 10);
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const start = value['start'];
    return typeof start === 'string' ? start.slice(0, 10) : '';
  }
  return '';
}

export function taskDone(task: WireObject): boolean {
  const status = task.properties['status'];
  return status === 'done' || status === 'completed';
}

/**
 * The month's cells, Monday first: 35 when the month fits in five weeks, else 42 (the desktop
 * hides the sixth row when it holds no day of the month).
 */
export function monthCells(month: string): string[] {
  const first = `${month.slice(0, 7)}-01`;
  const lead = (toUtc(first).getUTCDay() + 6) % 7;
  const start = addDays(first, -lead);
  const cells = Array.from({ length: 42 }, (_, index) => addDays(start, index));
  return cells[35]!.slice(0, 7) === month.slice(0, 7) ? cells : cells.slice(0, 35);
}

/** `YYYY-MM` moved by whole months. */
export function shiftMonth(month: string, months: number): string {
  const date = toUtc(`${month.slice(0, 7)}-01`);
  date.setUTCMonth(date.getUTCMonth() + months, 1);
  return fromUtc(date).slice(0, 7);
}

/** What each day in `days` holds; days with nothing are left out. */
export function dayMarks(objects: Iterable<WireObject>, days: string[]): Map<string, DayMarks> {
  const wanted = new Set(days);
  const marks = new Map<string, DayMarks>();
  const at = (day: string): DayMarks => {
    let mark = marks.get(day);
    if (!mark) {
      mark = { note: false, tasks: 0, created: 0, refs: 0 };
      marks.set(day, mark);
    }
    return mark;
  };
  for (const object of objects) {
    if (!visible(object)) continue;
    const daily = noteDay(object);
    if (daily !== '') {
      if (wanted.has(daily)) at(daily).note = true;
    } else {
      const created = createdDay(object.created_at);
      if (wanted.has(created)) at(created).created += 1;
    }
    if (object.type_id === 'task') {
      const due = dueDay(object.properties['due_date']);
      if (wanted.has(due)) at(due).tasks += 1;
    }
    const seen = new Set<string>();
    for (const link of object.links) {
      if (!link.startsWith('daily-') || link === object.id || seen.has(link)) continue;
      seen.add(link);
      const day = link.slice(6);
      if (wanted.has(day)) at(day).refs += 1;
    }
  }
  return marks;
}

/** Tasks due on `day`: open ones first, then by title. */
export function tasksDueOn(objects: Iterable<WireObject>, day: string): WireObject[] {
  const out: WireObject[] = [];
  for (const object of objects) {
    if (object.type_id === 'task' && visible(object) && dueDay(object.properties['due_date']) === day) out.push(object);
  }
  return out.sort((a, b) => Number(taskDone(a)) - Number(taskDone(b)) || a.title.localeCompare(b.title));
}

/** Objects created on `day` (local), oldest first; daily notes are the day itself, not content. */
export function createdOn(objects: Iterable<WireObject>, day: string): WireObject[] {
  const out: WireObject[] = [];
  for (const object of objects) {
    if (!visible(object) || noteDay(object) !== '') continue;
    if (createdDay(object.created_at) === day) out.push(object);
  }
  return out.sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
}

function visible(object: WireObject): boolean {
  return object.trashed_at === '' && object.properties['is_template'] !== true;
}

export function addDays(iso: string, days: number): string {
  const date = toUtc(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return fromUtc(date);
}

function toUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

function fromUtc(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}
