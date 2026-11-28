// Calendar date (+ optional time) picker with quick presets (Ayer / Hoy / Mañana / +1w / +2w).
// Used by both inline PropertyHeader and the right-hand Inspector for `date` properties.

import { useMemo, useState } from 'react';
import { Icon } from './Icon';
import { Popover } from './Primitives';
import { formatDay } from '../i18n';
import { useApp } from '../state/app';

export interface DatePickerProps {
  /** ISO date (`YYYY-MM-DD`) or datetime (`YYYY-MM-DDTHH:MM`), or empty string. */
  value: string;
  onChange: (next: string | undefined) => void;
  placeholder?: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function offsetIso(days: number): string {
  const now = new Date();
  return isoOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
}

function parseIsoParts(value: string): { date: string; time: string } {
  const clean = value.trim();
  if (clean === '') return { date: '', time: '' };
  const date = clean.slice(0, 10);
  const time = clean.length >= 16 && (clean[10] === 'T' || clean[10] === ' ') ? clean.slice(11, 16) : '';
  return { date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '', time };
}

export function DatePicker({ value, onChange, placeholder }: DatePickerProps) {
  const { t, lang } = useApp();
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const parsed = parseIsoParts(value);

  const initialMonth = useMemo(() => {
    if (parsed.date !== '') {
      const [y, m] = parsed.date.split('-').map(Number);
      if (y && m) return new Date(y, m - 1, 1);
    }
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }, [parsed.date]);

  const [cursor, setCursor] = useState<Date>(initialMonth);
  const [includeTime, setIncludeTime] = useState(parsed.time !== '');
  const [time, setTime] = useState(parsed.time || '09:00');

  const openPicker = (el: HTMLElement) => {
    const box = el.getBoundingClientRect();
    setCursor(initialMonth);
    setIncludeTime(parsed.time !== '');
    setTime(parsed.time || '09:00');
    setAnchor({ x: Math.min(box.left, window.innerWidth - 290), y: box.bottom + 6 });
  };

  const commit = (dateIso: string, withTime: boolean, timeStr: string) => {
    if (dateIso === '') {
      onChange(undefined);
    } else if (withTime && /^\d{2}:\d{2}$/.test(timeStr)) {
      onChange(`${dateIso}T${timeStr}`);
    } else {
      onChange(dateIso);
    }
    setAnchor(null);
  };

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const monthLabel = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' }).format(cursor);
  const firstDow = (new Date(year, month, 1).getDay() + 6) % 7; // 0 = Mon
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayIso = offsetIso(0);

  const cells: Array<{ iso: string; day: number } | null> = [];
  for (let i = 0; i < firstDow; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({ iso: `${year}-${pad2(month + 1)}-${pad2(day)}`, day });
  }

  const presets = [
    { label: t.editor.dateShortcuts.yesterday, iso: offsetIso(-1) },
    { label: t.editor.dateShortcuts.today, iso: offsetIso(0) },
    { label: t.editor.dateShortcuts.tomorrow, iso: offsetIso(1) },
    { label: t.editor.dateShortcuts.nextWeek, iso: offsetIso(7) },
  ];

  const weekdays = lang === 'es' ? ['L', 'M', 'X', 'J', 'V', 'S', 'D'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

  const display =
    parsed.date !== ''
      ? parsed.time !== ''
        ? `${formatDay(parsed.date, lang, { weekday: undefined, year: 'numeric' })} · ${parsed.time}`
        : formatDay(parsed.date, lang, { weekday: undefined, year: 'numeric' })
      : '';

  return (
    <>
      <button
        type="button"
        className={`datepicker-trigger${display === '' ? ' is-empty' : ''}`}
        onClick={(event) => openPicker(event.currentTarget)}
      >
        <Icon name="calendar" size={13} />
        <span>{display || placeholder || t.views.none}</span>
      </button>

      {anchor ? (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} width={276}>
          <div className="dp-root">
            <div className="dp-presets">
              {presets.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className={`dp-preset${parsed.date === p.iso ? ' is-active' : ''}`}
                  onClick={() => commit(p.iso, includeTime, time)}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="dp-nav">
              <button
                type="button"
                className="dp-nav-btn"
                aria-label={t.dayPanel.prevMonth}
                onClick={() => setCursor(new Date(year, month - 1, 1))}
              >
                <Icon name="back" size={13} />
              </button>
              <span className="dp-month">{monthLabel}</span>
              <button
                type="button"
                className="dp-nav-btn"
                aria-label={t.dayPanel.nextMonth}
                onClick={() => setCursor(new Date(year, month + 1, 1))}
              >
                <Icon name="forward" size={13} />
              </button>
            </div>

            <div className="dp-grid">
              {weekdays.map((w, idx) => (
                <span key={idx} className="dp-dow">
                  {w}
                </span>
              ))}
              {cells.map((cell, idx) =>
                cell === null ? (
                  <span key={`e-${idx}`} />
                ) : (
                  <button
                    key={cell.iso}
                    type="button"
                    className={`dp-day${cell.iso === todayIso ? ' is-today' : ''}${cell.iso === parsed.date ? ' is-selected' : ''}`}
                    onClick={() => commit(cell.iso, includeTime, time)}
                  >
                    {cell.day}
                  </button>
                ),
              )}
            </div>

            <div className="dp-foot">
              <label className="dp-time-toggle">
                <input
                  type="checkbox"
                  checked={includeTime}
                  onChange={(event) => setIncludeTime(event.target.checked)}
                />
                <span>{t.typesPage.includeTime}</span>
              </label>
              {includeTime ? (
                <input
                  type="time"
                  className="input dp-time-input"
                  value={time}
                  onChange={(event) => setTime(event.target.value)}
                />
              ) : null}
              <div className="dp-foot-actions">
                {parsed.date !== '' ? (
                  <button type="button" className="button" data-variant="ghost" onClick={() => commit('', false, '')}>
                    {t.actions.remove}
                  </button>
                ) : null}
                {includeTime && parsed.date !== '' ? (
                  <button
                    type="button"
                    className="button"
                    data-variant="primary"
                    onClick={() => commit(parsed.date, true, time)}
                  >
                    {t.actions.save}
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </Popover>
      ) : null}
    </>
  );
}
