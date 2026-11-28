// Natural-language date suggestions for `@` mentions (product §4.5).
// Exact TypeScript port of `pkmcore/editor/datequery.cpp` so desktop and web parse the same
// es/en phrases (`@hoy`, `@mañana 9`, `@vie 15:30`, `@+3`, `@-2w`, `@15:30`, `@1/12`, `@2026-12-01`).

export type DateSuggestionKey =
  | 'now'
  | 'today'
  | 'tomorrow'
  | 'yesterday'
  | 'weekday'
  | 'next-week'
  | 'offset'
  | 'time'
  | 'date';

export interface DateSuggestion {
  key: DateSuggestionKey;
  /** `YYYY-MM-DD`, or `YYYY-MM-DDTHH:MM` when `hasTime` is true. */
  iso: string;
  hasTime: boolean;
  dayOffset: number;
  /** True for a full word or number (shown before objects); false for a cut-short prefix. */
  exact: boolean;
}

interface Word {
  key: DateSuggestionKey;
  offset: number;
  /** 1 = Monday … 7 = Sunday, 0 = none */
  weekday: number;
  withTime: boolean;
  names: readonly string[];
}

const WORDS: readonly Word[] = [
  { key: 'now', offset: 0, weekday: 0, withTime: true, names: ['now', 'ahora', 'hour', 'hora', 'time'] },
  { key: 'today', offset: 0, weekday: 0, withTime: false, names: ['today', 'hoy'] },
  { key: 'tomorrow', offset: 1, weekday: 0, withTime: false, names: ['tomorrow', 'manana'] },
  { key: 'yesterday', offset: -1, weekday: 0, withTime: false, names: ['yesterday', 'ayer'] },
  { key: 'weekday', offset: 0, weekday: 1, withTime: false, names: ['monday', 'lunes'] },
  { key: 'weekday', offset: 0, weekday: 2, withTime: false, names: ['tuesday', 'martes'] },
  { key: 'weekday', offset: 0, weekday: 3, withTime: false, names: ['wednesday', 'miercoles'] },
  { key: 'weekday', offset: 0, weekday: 4, withTime: false, names: ['thursday', 'jueves'] },
  { key: 'weekday', offset: 0, weekday: 5, withTime: false, names: ['friday', 'viernes'] },
  { key: 'weekday', offset: 0, weekday: 6, withTime: false, names: ['saturday', 'sabado'] },
  { key: 'weekday', offset: 0, weekday: 7, withTime: false, names: ['sunday', 'domingo'] },
  { key: 'next-week', offset: 7, weekday: 0, withTime: false, names: ['next week', 'proxima semana', 'semana que viene'] },
];

function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function matches(typed: string, name: string): boolean {
  return typed === name || (typed.length >= 2 && name.startsWith(typed));
}

/** JS `getDay()` is 0=Sun..6=Sat; convert to ISO 1=Mon..7=Sun. */
function isoDayOfWeek(date: Date): number {
  const d = date.getDay();
  return d === 0 ? 7 : d;
}

function weekdayOffset(today: Date, weekday: number): number {
  const d = (weekday - isoDayOfWeek(today) + 7) % 7;
  return d === 0 ? 7 : d;
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
}

function daysBetween(from: Date, to: Date): number {
  const utcFrom = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const utcTo = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((utcTo - utcFrom) / 86_400_000);
}

function isoOf(d: Date): string {
  const y = String(d.getFullYear()).padStart(4, '0');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function makeValidDate(year: number, month: number, day: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d;
}

/** "15:30", "9:05", "9am", "3 pm", "21h", "9" (only after a day word) → minutes since 00:00. */
function parseTime(t: string, bareNumberOk: boolean): number {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm|h)?$/.exec(t);
  if (!m) return -1;
  const hasColon = m[2] !== undefined;
  const suffix = m[3] ?? '';
  if (!hasColon && suffix === '' && !bareNumberOk) return -1;
  const rawH = Number(m[1]);
  let h = rawH;
  const min = hasColon ? Number(m[2]) : 0;
  if (suffix === 'pm' && h < 12) h += 12;
  else if (suffix === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59 || ((suffix === 'am' || suffix === 'pm') && rawH > 12)) return -1;
  return h * 60 + min;
}

/** "2026-12-01", "1/12", "1/12/2027", "1-12" → Date or null. */
function parseDate(t: string, today: Date, dayFirst: boolean): Date | null {
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (isoMatch) {
    return makeValidDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }
  const m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/.exec(t);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const day = dayFirst ? a : b;
  const month = dayFirst ? b : a;
  let year = today.getFullYear();
  const hasYear = m[3] !== undefined;
  if (hasYear) {
    year = Number(m[3]);
    if (year < 100) year += 2000;
  }
  let d = makeValidDate(year, month, day);
  if (d && !hasYear && daysBetween(today, d) < 0) {
    d = makeValidDate(year + 1, month, day);
  }
  return d;
}

/** "+3", "-2", "+2w", "in 3 days", "en 2 semanas", "3 days ago", "hace 3 dias" → days or null. */
function parseOffset(t: string): number | null {
  const unit = (u?: string) => (u && (u.startsWith('w') || u.startsWith('s')) ? 7 : 1);
  const sign = /^([+-])\s*(\d{1,3})\s*([dws]?)$/.exec(t);
  if (sign) {
    return Number(sign[2]) * unit(sign[3]) * (sign[1] === '-' ? -1 : 1);
  }
  const inMatch = /^(?:in|en|dentro de)\s+(\d{1,3})\s*(d|days?|dias?|w|weeks?|semanas?)?$/.exec(t);
  if (inMatch) {
    return Number(inMatch[1]) * unit(inMatch[2]);
  }
  const agoMatch = /^(?:hace\s+(\d{1,3})\s*(d|dias?|semanas?)?|(\d{1,3})\s*(d|days?|w|weeks?)\s+ago)$/.exec(t);
  if (agoMatch) {
    const isEs = agoMatch[1] !== undefined;
    return -(isEs ? Number(agoMatch[1]) * unit(agoMatch[2]) : Number(agoMatch[3]) * unit(agoMatch[4]));
  }
  return null;
}

export function dateSuggestions(
  query: string,
  now: Date = new Date(),
  dayFirst = true,
  max = 5,
): DateSuggestion[] {
  const out: DateSuggestion[] = [];
  const q = fold(query);
  if (q === '') return out;

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  let exact = true;

  const add = (key: DateSuggestionKey, day: Date, minutes: number, offset: number): void => {
    if (out.length >= max) return;
    let iso = isoOf(day);
    let hasTime = false;
    if (minutes >= 0) {
      hasTime = true;
      const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
      const mm = String(minutes % 60).padStart(2, '0');
      iso += `T${hh}:${mm}`;
    }
    if (out.some((o) => o.iso === iso)) return;
    out.push({ key, iso, hasTime, dayOffset: offset, exact });
  };

  const dayOfWord = (w: Word) => (w.weekday > 0 ? weekdayOffset(today, w.weekday) : w.offset);

  // 1) a time alone: today at that time
  const soloTime = parseTime(q, false);
  if (soloTime >= 0) {
    add('time', today, soloTime, 0);
    return out;
  }

  // 2) a number of days
  const offsetDays = parseOffset(q);
  if (offsetDays !== null) {
    add('offset', addDays(today, offsetDays), -1, offsetDays);
    return out;
  }

  // 3) a date, maybe with a time after it
  const space = q.indexOf(' ');
  const parsedDate = parseDate(space < 0 ? q : q.slice(0, space), today, dayFirst);
  if (parsedDate) {
    const time = space < 0 ? -1 : parseTime(q.slice(space + 1), true);
    if (space < 0 || time >= 0) {
      add('date', parsedDate, time, daysBetween(today, parsedDate));
    }
    return out;
  }

  // 4) words, maybe followed by a time ("mañana 9", "friday 15:30")
  for (const w of WORDS) {
    for (const name of w.names) {
      if (matches(q, name)) {
        exact = q === name;
        const offset = dayOfWord(w);
        add(w.key, addDays(today, offset), w.withTime ? nowMinutes : -1, offset);
        break;
      }
      if (q.startsWith(`${name} `) && !w.withTime) {
        const time = parseTime(q.slice(name.length + 1), true);
        if (time >= 0) {
          exact = true;
          const offset = dayOfWord(w);
          add(w.key, addDays(today, offset), time, offset);
          break;
        }
      }
    }
  }
  return out;
}

/** True when `query` is or is becoming a multi-word date phrase (so `@` stays open across spaces). */
export function mayBecomeDate(query: string, now: Date = new Date()): boolean {
  const q = fold(query);
  if (q === '') return false;
  if (dateSuggestions(q, now, true, 1).length > 0) return true;
  if (
    /^(?:(?:in|en|dentro|dentro de|hace)(?: \d{1,3}(?: [a-z]*)?)?|next(?: [a-z]*)?|proxima(?: [a-z]*)?|semana(?: q[a-z]*)?(?: v[a-z]*)?|\d{1,3} [a-z]*(?: a[a-z]*)?)$/.test(
      q,
    )
  ) {
    return true;
  }
  const space = q.lastIndexOf(' ');
  return (
    space > 0 &&
    /^\d{1,2}:?\d{0,2}$/.test(q.slice(space + 1)) &&
    dateSuggestions(q.slice(0, space), now, true, 1).length > 0
  );
}

/** Normalized slug for `@type/` filtering (lowercase, no accents, hyphens for spaces). */
export function typeSlug(label: string): string {
  return fold(label).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
