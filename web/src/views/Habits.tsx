// Habits (screen 15): a weekly grid Mon–Sun over `ws.ofType('habit')`. Clicking a cell writes
// `properties["d:YYYY-MM-DD"]` (spec/object.md §Habits) and clicking again removes the key.
// Streak is computed when shown; nothing is stored.

import { useMemo, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, IconButton, Orb, Pill } from '../components/Primitives';
import { Icon } from '../components/Icon';
import { localDate } from '../state/workspace';
import type { Json } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import './views.css';

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const SLOT_ORDER: Record<string, number> = { morning: 0, afternoon: 1, evening: 2, any: 3 };

export function HabitsView() {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const today = localDate(new Date());
  const [weekStart, setWeekStart] = useState(() => startOfWeek(today));
  const [draft, setDraft] = useState('');

  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)), [weekStart]);

  const habits = useMemo(() => {
    const list = ws
      .ofType('habit')
      .filter((habit) => habit.properties['habit_state'] !== 'archived');
    return list.sort((a, b) => {
      const slotA = SLOT_ORDER[str(a.properties['habit_slot']) || 'any'] ?? 3;
      const slotB = SLOT_ORDER[str(b.properties['habit_slot']) || 'any'] ?? 3;
      if (slotA !== slotB) return slotA - slotB;
      return a.title.localeCompare(b.title);
    });
  }, [ws, app.version]);

  const toggle = (habit: WireObject, day: string) => {
    if (day > today) return;
    const key = `d:${day}`;
    const had = habit.properties[key] !== undefined;
    void ws.patch(habit.id, (object) => {
      const properties = { ...object.properties };
      if (had) {
        delete properties[key];
      } else {
        properties[key] = kindOf(habit) === 'check' ? true : goalOf(habit);
      }
      object.properties = properties;
    });
  };

  const addHabit = () => {
    const title = draft.trim();
    if (title === '') return;
    setDraft('');
    void ws.create({ typeId: 'habit', title, properties: { habit_kind: 'check', habit_freq: 'daily' } });
  };

  return (
    <div className="page">
      <header className="page-head">
        <span className="type-orb">
          <Orb kind="habit" size={40} />
        </span>
        <div className="titles">
          <h1>{t.habits.title}</h1>
          <span className="sub">
            {t.views.objectsCount(habits.length)} · {shortDay(weekStart, lang)} – {shortDay(addDays(weekStart, 6), lang)}
          </span>
        </div>
        <div className="tools">
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              addHabit();
            }}
          >
            <input
              className="input"
              value={draft}
              placeholder={`+ ${ws.typeLabel('habit', lang)}`}
              aria-label={t.nav.new}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button type="submit" className="button">
              {t.actions.create}
            </button>
          </form>
          <div className="cal-nav">
            <IconButton label={t.actions.previous} onClick={() => setWeekStart(addDays(weekStart, -7))}>
              <Icon name="back" />
            </IconButton>
            <button type="button" className="button" data-variant="ghost" onClick={() => setWeekStart(startOfWeek(today))}>
              {t.habits.week}
            </button>
            <IconButton label={t.actions.next} onClick={() => setWeekStart(addDays(weekStart, 7))}>
              <Icon name="forward" />
            </IconButton>
          </div>
        </div>
      </header>

      <div className="page-scroll">
        {habits.length > 0 ? <HabitStats habits={habits} days={days} today={today} /> : null}
        {habits.length === 0 ? (
          <Empty title={t.habits.noHabits} hint={t.views.emptyHint} />
        ) : (
          <div className="habit-grid" role="table" aria-label={t.habits.title}>
            <div className="habit-row habit-row-head" role="row">
              <span className="habit-name-cell kicker" role="columnheader">
                {t.tags.name}
              </span>
              {days.map((day) => (
                <span
                  key={day}
                  role="columnheader"
                  className={`habit-day-head${day === today ? ' is-today' : ''}`}
                >
                  <span className="kicker">{shortWeekday(day, lang)}</span>
                  <span className="habit-daynum">{Number(day.slice(8, 10))}</span>
                </span>
              ))}
              <span className="kicker habit-streak-head" role="columnheader">
                {t.habits.streak}
              </span>
            </div>

            {habits.map((habit) => {
              const state = str(habit.properties['habit_state']);
              return (
                <div className="habit-row" role="row" key={habit.id}>
                  <span className="habit-name-cell" role="cell">
                    <button type="button" className="habit-name" onClick={() => app.openObject(habit.id)}>
                      <Orb kind="habit" size={16} />
                      <span>{habit.title || t.editor.untitled}</span>
                    </button>
                    <span className="habit-sub">
                      <span className="mono">
                        {goalLabel(habit, t, lang)}
                      </span>
                      {state === 'paused' ? <Pill tone="neutral">{t.habits.paused}</Pill> : null}
                    </span>
                  </span>
                  {days.map((day) => {
                    const value = habit.properties[`d:${day}`];
                    const met = isMet(value, habit);
                    const skip = value === 'skip';
                    const future = day > today;
                    return (
                      <span key={day} role="cell" className={`habit-cell${day === today ? ' is-today' : ''}`}>
                        <button
                          type="button"
                          className={`habit-mark${met ? ' is-met' : ''}${skip ? ' is-skip' : ''}${day === today && !met && !skip ? ' is-pending' : ''}${typeof value === 'number' && !met ? ' is-count' : ''}`}
                          disabled={future}
                          aria-label={`${habit.title} ${day}`}
                          aria-pressed={met}
                          onClick={() => toggle(habit, day)}
                        >
                          {skip ? t.habits.skip : met ? null : typeof value === 'number' ? `${value}/${goalOf(habit)}` : null}
                        </button>
                      </span>
                    );
                  })}
                  <span className="habit-streak" role="cell">
                    <strong>{streakOf(habit, today)}</strong>
                    <span className="mono">{t.habits.streak}</span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/** Three numbers on top of the grid (screen 16): best streak, this week's rate, today. */
function HabitStats({ habits, days, today }: { habits: WireObject[]; days: string[]; today: string }) {
  const { t } = useApp();
  const best = habits.reduce(
    (top, habit) => {
      const streak = streakOf(habit, today);
      return streak > top.streak ? { streak, title: habit.title } : top;
    },
    { streak: 0, title: '' },
  );
  const elapsed = days.filter((day) => day <= today);
  const slots = habits.length * elapsed.length;
  let met = 0;
  for (const habit of habits) for (const day of elapsed) if (isMet(habit.properties[`d:${day}`], habit)) met += 1;
  const rate = slots === 0 ? 0 : Math.round((met / slots) * 100);
  const doneToday = habits.filter((habit) => isMet(habit.properties[`d:${today}`], habit)).length;
  return (
    <div className="habit-stats anim-stagger">
      <div className="stat-card">
        <span className="kicker">{t.habits.longest}</span>
        <strong>{t.habits.days(best.streak)}</strong>
        <span className="stat-note is-ok">{best.title}</span>
      </div>
      <div className="stat-card">
        <span className="kicker">{t.habits.weekRate}</span>
        <strong>{rate}%</strong>
        <span className="stat-bar">
          <span style={{ transform: `scaleX(${rate / 100})` }} />
        </span>
      </div>
      <div className="stat-card">
        <span className="kicker">{t.habits.todayProgress}</span>
        <strong>
          {doneToday} / {habits.length}
        </strong>
        <span className="stat-note">{t.views.objectsCount(habits.length)}</span>
      </div>
    </div>
  );
}

function kindOf(habit: WireObject): string {
  return str(habit.properties['habit_kind']) || 'check';
}

function goalOf(habit: WireObject): number {
  const goal = habit.properties['habit_goal'];
  return typeof goal === 'number' && goal > 0 ? goal : 1;
}

function isMet(value: Json | undefined, habit: WireObject): boolean {
  if (value === true) return true;
  if (typeof value === 'number') return value >= goalOf(habit);
  return false;
}

function goalLabel(habit: WireObject, t: ReturnType<typeof useApp>['t'], lang: 'es' | 'en'): string {
  const kind = kindOf(habit);
  if (kind === 'check') return '';
  const unit = str(habit.properties['habit_unit']);
  const goal = goalOf(habit);
  return unit === '' ? `${t.habits.goal} ${goal}` : `${t.habits.goal} ${goal} ${unit}`;
}

function streakOf(habit: WireObject, today: string): number {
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
    start = period === 'week' ? addDays(start, -7) : addMonths(start, -1);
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

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

function fromUtc(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function addDays(iso: string, days: number): string {
  const date = toUtc(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return fromUtc(date);
}

function addMonths(iso: string, months: number): string {
  const date = toUtc(iso);
  date.setUTCMonth(date.getUTCMonth() + months, 1);
  return fromUtc(date);
}

function endOfMonth(iso: string): string {
  const date = toUtc(iso);
  return fromUtc(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)));
}

function startOfWeek(iso: string): string {
  const day = (toUtc(iso).getUTCDay() + 6) % 7;
  return addDays(iso, -day);
}

function shortWeekday(iso: string, lang: 'es' | 'en'): string {
  return new Intl.DateTimeFormat(lang === 'es' ? 'es-ES' : 'en-GB', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(toUtc(iso));
}

function shortDay(iso: string, lang: 'es' | 'en'): string {
  return new Intl.DateTimeFormat(lang === 'es' ? 'es-ES' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(toUtc(iso));
}
