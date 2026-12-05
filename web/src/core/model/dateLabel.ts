// Short label of a date pill (spec/text.md, date run; fixture spec/fixtures/date_label/short.json).
// Display only: the run keeps its ISO value.

export type DayOrder = 'dmy' | 'mdy';

const pad = (n: number) => String(n).padStart(2, '0');

/** The device's local wall-clock time as `YYYY-MM-DDTHH:MM`. */
export function localNowIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/** `14:10` for a time today, else `05/12`, `03/01/27` or `06/12 09:00`. */
export function shortDateLabel(date: string, hasTime: boolean, nowIso: string, order: DayOrder = 'dmy'): string {
  const day = date.slice(0, 10);
  const time = hasTime || date.includes('T') ? date.slice(11, 16) : '';
  if (time !== '' && day === nowIso.slice(0, 10)) return time;
  const [y, m, d] = [day.slice(0, 4), day.slice(5, 7), day.slice(8, 10)];
  let label = order === 'mdy' ? `${m}/${d}` : `${d}/${m}`;
  if (y !== nowIso.slice(0, 4)) label += `/${y.slice(2)}`;
  return time === '' ? label : `${label} ${time}`;
}

/**
 * The pill's text in the editor: the short label padded with word joiners (U+2060: zero-width, no
 * line break) to `length`, so caret offsets still count the full value (`displayOf`). The full form
 * when the label does not fit or the value is not a date.
 */
export function chipText(date: string, hasTime: boolean, length: number, nowIso: string, order: DayOrder): string {
  const full = date.replace('T', ' ');
  if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return full;
  const label = shortDateLabel(date, hasTime, nowIso, order);
  return label.length > length ? full : label + '\u2060'.repeat(length - label.length);
}

/** The locale's day/month order (`dmy`: 05/12, `mdy`: 12/05). */
export function localeDayOrder(locale?: string): DayOrder {
  const parts = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' }).formatToParts(new Date(2026, 11, 5));
  const day = parts.findIndex((part) => part.type === 'day');
  const month = parts.findIndex((part) => part.type === 'month');
  return month >= 0 && day >= 0 && month < day ? 'mdy' : 'dmy';
}
