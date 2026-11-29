// Calendar (screen 15): month, week, three days and day views over the same objects. The day view
// is the door to the daily note: it is created on demand (`ws.ensureDaily`) and only then opened.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, IconButton, Orb, Pill, type OrbKind, Segmented } from '../components/Primitives';
import { Icon } from '../components/Icon';
import { formatDay, isoWeek } from '../i18n';
import { dailyId, localDate } from '../state/workspace';
import type { Json, JsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import './views.css';

type Mode = 'month' | 'week' | 'three' | 'day';
const CREATED_PAGE = 12;
const NOTE_PAGE = 12;
// Marker line in the daily-note preview for a divider block.
const DIVIDER = '\u0000divider';
type DayTab = 'all' | 'note' | 'created';
type Texts = ReturnType<typeof useApp>['t'];

// Same type → orb mapping the sidebar uses; kept local so views stay independent.
const ORB_KIND: Record<string, OrbKind> = {
  note: 'note',
  journal: 'journal',
  project: 'project',
  book: 'book',
  web: 'web',
  person: 'person',
  task: 'task',
  habit: 'habit',
  audio: 'audio',
  image: 'image',
  pdf: 'pdf',
  set: 'set',
  tag: 'tag',
  whiteboard: 'canvas',
  canvas: 'canvas',
  collection: 'note',
};

function orbOf(typeId: string | undefined): OrbKind {
  return (typeId && ORB_KIND[typeId]) || 'note';
}

// A daily note's stored title is its ISO date; in the calendar the friendly label reads better.
function displayTitle(object: WireObject, t: Texts): string {
  if (object.id.startsWith('daily-')) return t.views.dailyNote;
  return object.title || t.editor.untitled;
}

const MONTH_ROWS = 6;

interface CalendarEntry {
  object: WireObject;
  day: string;
  time: string;
  isTask: boolean;
  done: boolean;
}

function parseDateTimeField(value: Json | undefined): { day: string; time: string } | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim();
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}/.test(clean)) return null;
  const day = clean.slice(0, 10);
  const time = clean.length >= 16 && (clean[10] === 'T' || clean[10] === ' ') ? clean.slice(11, 16) : '';
  return { day, time };
}

function scheduledFieldOf(object: WireObject): { day: string; time: string } | null {
  if (object.type_id === 'journal' || object.type_id === 'image' || object.type_id === 'tag' || object.type_id === 'set') {
    return null;
  }
  const keys = ['due_date', 'date', 'start_date', 'event_date', 'reminder_at'] as const;
  for (const key of keys) {
    const parsed = parseDateTimeField(object.properties[key]);
    if (parsed) return parsed;
  }
  return null;
}

export function CalendarView() {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const today = localDate(new Date(), app.dayStartsAt);
  const [mode, setMode] = useState<Mode>('month');
  const [selected, setSelected] = useState<string>(() => today);
  const [tab, setTab] = useState<DayTab>('all');
  const [showCreated, setShowCreated] = useState(false);
  const [hideCompleted, setHideCompleted] = useState(false);
  const surface = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (document.activeElement === document.body) surface.current?.focus();
  }, []);

  // Scheduled items: tasks/reminders with `due_date` + any object with an explicit `date` property.
  const scheduled = useMemo(() => {
    const map = new Map<string, CalendarEntry[]>();
    for (const object of ws.all()) {
      if (object.trashed_at !== '' || object.properties['is_template'] === true) continue;
      const found = scheduledFieldOf(object);
      if (!found) continue;
      const isTask = object.type_id === 'task';
      const done = isTask && object.properties['status'] === 'done';
      if (hideCompleted && done) continue;
      const entry: CalendarEntry = { object, day: found.day, time: found.time, isTask, done };
      const list = map.get(found.day);
      if (list) list.push(entry);
      else map.set(found.day, [entry]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        if (a.time !== b.time) {
          if (a.time === '') return 1;
          if (b.time === '') return -1;
          return a.time < b.time ? -1 : 1;
        }
        return (a.object.title || '').localeCompare(b.object.title || '');
      });
    }
    return map;
  }, [ws, app.version, hideCompleted]);

  const created = useMemo(() => {
    const map = new Map<string, WireObject[]>();
    for (const object of ws.all()) {
      if (object.trashed_at !== '' || object.properties['is_template'] === true) continue;
      const day = object.created_at.slice(0, 10);
      if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)) continue;
      const list = map.get(day);
      if (list) list.push(object);
      else map.set(day, [object]);
    }
    for (const list of map.values()) list.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    return map;
  }, [ws, app.version, hideCompleted]);

  const toggleTask = (object: WireObject) => {
    const next = object.properties['status'] === 'done' ? 'not_started' : 'done';
    void ws.patch(object.id, (draft) => {
      draft.properties = { ...draft.properties, status: next };
    });
  };

  const addReminder = async (day: string, title: string, time: string) => {
    const clean = title.trim();
    if (clean === '') return;
    const due = time !== '' ? `${day}T${time}` : day;
    await ws.create({
      typeId: 'task',
      title: clean,
      properties: { status: 'not_started', due_date: due },
    });
    app.toast(t.toast.saved);
  };

  const notes = useMemo(() => {
    const set = new Set<string>();
    for (const object of ws.all()) {
      if (object.trashed_at !== '' || object.type_id !== 'journal') continue;
      if (object.id.startsWith('daily-')) set.add(object.id.slice('daily-'.length));
      const date = object.properties['date'];
      if (typeof date === 'string' && date.length >= 10) set.add(date.slice(0, 10));
      if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(object.title)) set.add(object.title);
    }
    return set;
  }, [ws, app.version]);

  const shift = (days: number) => setSelected((day) => addDays(day, days));

  const openDay = (day: string) => {
    setSelected(day);
    setMode('day');
    surface.current?.focus();
  };

  const openDaily = (day: string) => {
    void ws.ensureDaily(day).then(() => app.openObject(dailyId(day)));
  };

  const stepPeriod = (direction: 1 | -1) => {
    if (mode === 'month') {
      const next = addMonths(selected, direction);
      setSelected(next);
    } else if (mode === 'week') {
      shift(7 * direction);
    } else if (mode === 'three') {
      shift(3 * direction);
    } else {
      shift(direction);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A') return;
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        shift(-1);
        break;
      case 'ArrowRight':
        event.preventDefault();
        shift(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        shift(-7);
        break;
      case 'ArrowDown':
        event.preventDefault();
        shift(7);
        break;
      case 'PageUp':
        event.preventDefault();
        stepPeriod(-1);
        break;
      case 'PageDown':
        event.preventDefault();
        stepPeriod(1);
        break;
      case 'Home':
      case 't':
        event.preventDefault();
        setSelected(today);
        break;
      case 'Enter':
        event.preventDefault();
        if (mode === 'day') openDaily(selected);
        else setMode('day');
        break;
      case 'm':
        event.preventDefault();
        setMode('month');
        break;
      case 'w':
        event.preventDefault();
        setMode('week');
        break;
      case '3':
        event.preventDefault();
        setMode('three');
        break;
      case 'd':
        event.preventDefault();
        setMode('day');
        break;
      default:
        break;
    }
  };

  const periodLabel =
    mode === 'month'
      ? formatDay(`${selected.slice(0, 7)}-01`, lang, {
          weekday: undefined,
          day: undefined,
          month: 'long',
          year: 'numeric',
        })
      : mode === 'day'
        ? dateTitle(selected, lang)
        : mode === 'week'
          ? `${shortDay(startOfWeek(selected), lang)} – ${shortDay(addDays(startOfWeek(selected), 6), lang)} · ${t.views.weekN(isoWeek(selected))}`
          : `${shortDay(selected, lang)} – ${shortDay(addDays(selected, 2), lang)} · ${t.views.weekN(isoWeek(selected))}`;

  const days = mode === 'week' ? 7 : 3;

  return (
    <div className="page cal-page" ref={surface} tabIndex={0} onKeyDown={onKeyDown}>
      <header className="page-head">
        <span className="type-orb type-chip-journal">
          <Icon name="calendar" size={20} />
        </span>
        <div className="titles">
          <h1>{t.calendar.title}</h1>
          <span className="sub">{periodLabel}</span>
        </div>
        <div className="tools">
          <button
            type="button"
            className="button"
            data-variant={hideCompleted ? 'primary' : 'ghost'}
            aria-pressed={hideCompleted}
            onClick={() => setHideCompleted((v) => !v)}
          >
            {lang === 'es' ? 'Ocultar completadas' : 'Hide completed'}
          </button>
          <button
            type="button"
            className="button"
            data-variant={showCreated ? 'primary' : 'ghost'}
            onClick={() => setShowCreated((v) => !v)}
          >
            {t.calendar.showCreated}
          </button>
          <Segmented
            label={t.views.calendar}
            value={mode}
            onChange={setMode}
            options={(['month', 'week', 'three', 'day'] as const).map((kind) => ({
              value: kind,
              label: kind === 'month' ? t.views.month : kind === 'week' ? t.views.week : kind === 'three' ? t.views.threeDays : t.views.day,
            }))}
          />
          <div className="cal-nav">
            <IconButton label={t.actions.previous} onClick={() => stepPeriod(-1)}>
              <Icon name="back" />
            </IconButton>
            <button type="button" className="button" data-variant="ghost" onClick={() => setSelected(today)}>
              {t.actions.today}
            </button>
            <IconButton label={t.actions.next} onClick={() => stepPeriod(1)}>
              <Icon name="forward" />
            </IconButton>
          </div>
        </div>
      </header>

      <div className="page-scroll cal-scroll">
        {mode === 'day' ? (
          <DayView
            key={selected}
            day={selected}
            today={today}
            tab={tab}
            setTab={setTab}
            onOpenDaily={() => openDaily(selected)}
            created={created.get(selected) ?? []}
            scheduled={scheduled.get(selected) ?? []}
            onToggleTask={toggleTask}
            onAddReminder={(title, time) => void addReminder(selected, title, time)}
            note={noteObject(ws, selected)}
          />
        ) : (
          <div className="cal-split">
            <div className="cal-split-grid">
              {mode === 'month' ? (
                <MonthGrid
                  selected={selected}
                  today={today}
                  lang={lang}
                  notes={notes}
                  scheduled={scheduled}
                  created={showCreated ? created : null}
                  texts={t}
                  onSelect={(day) => setSelected(day)}
                  onOpenDay={openDay}
                />
              ) : (
                <div className="cal-cols" style={{ gridTemplateColumns: `repeat(${days}, minmax(0, 1fr))` }}>
                  {Array.from({ length: days }, (_, index) => {
                    const day = addDays(mode === 'week' ? startOfWeek(selected) : selected, index);
                    const entries = scheduled.get(day) ?? [];
                    return (
                      <div key={day} className={`cal-col${day === today ? ' is-today' : ''}${day === selected ? ' is-selected' : ''}`}>
                        <button type="button" className="cal-col-head" onClick={() => setSelected(day)} aria-label={dateTitle(day, lang)}>
                          <span className="kicker">{formatDay(day, lang, { month: undefined, day: undefined, weekday: 'short' })}</span>
                          <span className="cal-daynum">{Number(day.slice(8, 10))}</span>
                          {notes.has(day) ? <span className="cal-dot note" aria-hidden="true" /> : null}
                        </button>
                        <div className="cal-col-body">
                          {entries.map((entry) => (
                            <button
                              key={entry.object.id}
                              type="button"
                              className={`cal-chip${entry.done ? ' is-done' : ''}${!entry.done && entry.day < today ? ' is-overdue' : ''}`}
                              onClick={() => app.openPeek(entries.map((e) => e.object.id), entries.indexOf(entry))}
                            >
                              <Orb kind={orbOf(entry.object.type_id)} size={10} />
                              {entry.time !== '' ? <span className="mono cal-chip-time">{entry.time}</span> : null}
                              <span>{displayTitle(entry.object, t)}</span>
                            </button>
                          ))}
                          {entries.length === 0 ? (
                            <button type="button" className="cal-empty" onClick={() => setSelected(day)}>
                              {t.calendar.noScheduled}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <AgendaSidebar
              day={selected}
              today={today}
              lang={lang}
              entries={scheduled.get(selected) ?? []}
              hasNote={notes.has(selected)}
              onOpenDaily={() => openDaily(selected)}
              onOpenDayView={() => openDay(selected)}
              onToggleTask={toggleTask}
              onAddReminder={(title, time) => void addReminder(selected, title, time)}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function AgendaSidebar({
  day,
  today,
  lang,
  entries,
  hasNote,
  onOpenDaily,
  onOpenDayView,
  onToggleTask,
  onAddReminder,
}: {
  day: string;
  today: string;
  lang: 'es' | 'en';
  entries: CalendarEntry[];
  hasNote: boolean;
  onOpenDaily: () => void;
  onOpenDayView: () => void;
  onToggleTask: (object: WireObject) => void;
  onAddReminder: (title: string, time: string) => void;
}) {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('');

  const reminders = entries.filter((e) => e.isTask);
  const events = entries.filter((e) => !e.isTask);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (title.trim() === '') return;
    onAddReminder(title, time);
    setTitle('');
    setTime('');
  };

  return (
    <aside className="cal-agenda" aria-label={dateTitle(day, lang)}>
      <div className="cal-agenda-head">
        <div>
          <h2 className="cal-agenda-day">{formatDay(day, lang, { month: 'long', day: 'numeric', weekday: 'long' })}</h2>
          <span className="mono muted">{t.views.weekN(isoWeek(day))}</span>
        </div>
        {day === today ? <Pill tone="ok">{t.actions.today}</Pill> : null}
      </div>

      <form className="cal-quick-add" onSubmit={submit}>
        <input
          className="input"
          value={title}
          placeholder={t.calendar.addReminderPlaceholder}
          aria-label={t.calendar.addReminder}
          onChange={(e) => setTitle(e.target.value)}
        />
        <div className="cal-quick-add-row">
          <input
            type="time"
            className="input cal-time-input"
            value={time}
            aria-label={t.typesPage.includeTime}
            onChange={(e) => setTime(e.target.value)}
          />
          <button type="submit" className="button" data-variant="primary" disabled={title.trim() === ''}>
            <Icon name="plus" size={13} /> {t.actions.create}
          </button>
        </div>
      </form>

      <div className="cal-agenda-section">
        <div className="cal-agenda-label">
          <span>{t.calendar.reminders}</span>
          <span className="mono">{reminders.length}</span>
        </div>
        {reminders.length === 0 ? (
          <p className="muted cal-agenda-empty">{t.calendar.noScheduled}</p>
        ) : (
          <ul className="cal-agenda-list">
            {reminders.map((entry, idx) => (
              <li key={entry.object.id} className={`cal-agenda-item${entry.done ? ' is-done' : ''}`}>
                <input
                  type="checkbox"
                  checked={entry.done}
                  aria-label={entry.done ? t.dayPanel.reopen : t.dayPanel.markDone}
                  onChange={() => onToggleTask(entry.object)}
                />
                <button
                  type="button"
                  className="cal-agenda-item-btn"
                  onClick={() => app.openPeek(reminders.map((r) => r.object.id), idx)}
                >
                  <span className="cal-agenda-title">{entry.object.title || t.editor.untitled}</span>
                  {entry.time !== '' ? <span className="mono cal-agenda-time">{entry.time}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {events.length > 0 ? (
        <div className="cal-agenda-section">
          <div className="cal-agenda-label">
            <span>{t.calendar.events}</span>
            <span className="mono">{events.length}</span>
          </div>
          <ul className="cal-agenda-list">
            {events.map((entry, idx) => (
              <li key={entry.object.id} className="cal-agenda-item">
                <Orb kind={orbOf(entry.object.type_id)} size={10} />
                <button
                  type="button"
                  className="cal-agenda-item-btn"
                  onClick={() => app.openPeek(events.map((e) => e.object.id), idx)}
                >
                  <span className="cal-agenda-title">{entry.object.title || t.editor.untitled}</span>
                  <span className="mono muted">
                    {entry.time !== '' ? entry.time : ws.typeLabel(entry.object.type_id, lang)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="cal-agenda-foot">
        <button type="button" className="button" onClick={onOpenDaily}>
          <Icon name="today" size={14} /> {hasNote ? t.views.dailyNote : t.calendar.openDay}
        </button>
        <button type="button" className="button" data-variant="ghost" onClick={onOpenDayView}>
          {t.views.day}
        </button>
      </div>
    </aside>
  );
}

function MonthGrid({
  selected,
  today,
  lang,
  notes,
  scheduled,
  created,
  texts,
  onSelect,
  onOpenDay,
}: {
  selected: string;
  today: string;
  lang: 'es' | 'en';
  notes: Set<string>;
  scheduled: Map<string, CalendarEntry[]>;
  created: Map<string, WireObject[]> | null;
  texts: Texts;
  onSelect: (day: string) => void;
  onOpenDay: (day: string) => void;
}) {
  const first = `${selected.slice(0, 7)}-01`;
  const start = startOfWeek(first);
  const cells = Array.from({ length: 7 * MONTH_ROWS }, (_, index) => addDays(start, index));
  const month = selected.slice(0, 7);
  return (
    <div className="cal-month" aria-label={formatDay(first, lang, { weekday: undefined, day: undefined, year: 'numeric' })}>
      <div className="cal-dows">
        {Array.from({ length: 7 }, (_, index) => (
          <span key={index} className="kicker">
            {formatDay(addDays('2026-01-05', index), lang, { month: undefined, day: undefined, weekday: 'short' })}
          </span>
        ))}
      </div>
      <div className="cal-grid">
        {cells.map((day) => {
          const outside = day.slice(0, 7) !== month;
          const entries = scheduled.get(day) ?? [];
          const extraCreated = created ? (created.get(day) ?? []).filter((o) => !entries.some((e) => e.object.id === o.id)) : [];
          const totalCount = entries.length + extraCreated.length;
          return (
            <button
              key={day}
              type="button"
              aria-pressed={day === selected}
              className={`cal-cell${outside ? ' is-outside' : ''}${day === today ? ' is-today' : ''}${day === selected ? ' is-selected' : ''}`}
              onClick={() => onSelect(day)}
              onDoubleClick={() => onOpenDay(day)}
            >
              <span className="cal-cell-head">
                <span className="cal-daynum">{Number(day.slice(8, 10))}</span>
                <span className="cal-dots" aria-hidden="true">
                  {notes.has(day) ? <Orb kind="journal" size={6} /> : null}
                </span>
              </span>
              <span className="cal-cell-titles">
                {entries.slice(0, 3).map((entry) => (
                  <span
                    key={entry.object.id}
                    className={`cal-ev type-chip-${orbOf(entry.object.type_id)}${entry.done ? ' is-done' : ''}${!entry.done && entry.day < today ? ' is-overdue' : ''}`}
                  >
                    <i aria-hidden="true" />
                    {entry.time !== '' ? <span className="mono cal-ev-time">{entry.time}</span> : null}
                    <span className="cal-ev-text">{displayTitle(entry.object, texts)}</span>
                  </span>
                ))}
                {extraCreated.slice(0, Math.max(0, 3 - entries.length)).map((object) => (
                  <span key={object.id} className={`cal-ev is-created type-chip-${orbOf(object.type_id)}`}>
                    <i aria-hidden="true" />
                    <span className="cal-ev-text">{displayTitle(object, texts)}</span>
                  </span>
                ))}
                {totalCount > 3 ? <span className="cal-more">+{totalCount - 3}</span> : null}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DayView({
  day,
  today,
  tab,
  setTab,
  onOpenDaily,
  created,
  scheduled,
  onToggleTask,
  onAddReminder,
  note,
}: {
  day: string;
  today: string;
  tab: DayTab;
  setTab: (tab: DayTab) => void;
  onOpenDaily: () => void;
  created: WireObject[];
  scheduled: CalendarEntry[];
  onToggleTask: (object: WireObject) => void;
  onAddReminder: (title: string, time: string) => void;
  note: WireObject | undefined;
}) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const [limit, setLimit] = useState(CREATED_PAGE);
  const [noteLimit, setNoteLimit] = useState(NOTE_PAGE);
  const [newTitle, setNewTitle] = useState('');
  const [newTime, setNewTime] = useState('');
  const dueTasks = useMemo(
    () => scheduled.filter((e) => e.isTask).map((e) => e.object),
    [scheduled],
  );
  const lines = note ? blockLines(note) : [];
  const emptyDay = created.length === 0 && scheduled.length === 0 && lines.length === 0;

  return (
    <div className="day-view">
      <header className="day-head">
        <div className="day-headline">
          <h2>{formatDay(day, lang, { day: undefined, month: undefined })}</h2>
          {day === today ? <Pill tone="ok">{t.actions.today}</Pill> : null}
        </div>
        <div className="day-sub">
          <span>{formatDay(day, lang, { weekday: undefined, year: undefined })}</span>
          <span className="mono">· {t.views.weekN(isoWeek(day))}</span>
        </div>
      </header>

      <div className="day-tabs">
        <Segmented
          size="sm"
          label={t.calendar.title}
          value={tab}
          onChange={setTab}
          options={(['all', 'note', 'created'] as const).map((kind) => ({
            value: kind,
            label: kind === 'all' ? t.views.todayTab : kind === 'note' ? t.views.dailyNote : t.views.createdToday,
          }))}
        />
        <span className="spacer" />
        <button type="button" className="button" onClick={onOpenDaily}>
          {note ? t.actions.open : t.calendar.openDay}
        </button>
      </div>

      <div className="day-body">
        <form
          className="cal-quick-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (newTitle.trim() === '') return;
            onAddReminder(newTitle, newTime);
            setNewTitle('');
            setNewTime('');
          }}
        >
          <div className="cal-quick-add-row">
            <input
              className="input"
              style={{ flex: '1 1 220px' }}
              value={newTitle}
              placeholder={t.calendar.addReminderPlaceholder}
              aria-label={t.calendar.addReminder}
              onChange={(e) => setNewTitle(e.target.value)}
            />
            <input
              type="time"
              className="input cal-time-input"
              style={{ maxWidth: 120 }}
              value={newTime}
              aria-label={t.typesPage.includeTime}
              onChange={(e) => setNewTime(e.target.value)}
            />
            <button type="submit" className="button" data-variant="primary" disabled={newTitle.trim() === ''}>
              <Icon name="plus" size={13} /> {t.actions.create}
            </button>
          </div>
        </form>

        {scheduled.length > 0 ? (
          <section className="day-section">
            <h3 className="kicker">
              {t.calendar.reminders} · {scheduled.length}
            </h3>
            <ul className="cal-agenda-list">
              {scheduled.map((entry, idx) => (
                <li key={entry.object.id} className={`cal-agenda-item${entry.done ? ' is-done' : ''}`}>
                  {entry.isTask ? (
                    <input
                      type="checkbox"
                      checked={entry.done}
                      aria-label={entry.done ? t.dayPanel.reopen : t.dayPanel.markDone}
                      onChange={() => onToggleTask(entry.object)}
                    />
                  ) : (
                    <Orb kind={orbOf(entry.object.type_id)} size={10} />
                  )}
                  <button
                    type="button"
                    className="cal-agenda-item-btn"
                    onClick={() => app.openPeek(scheduled.map((s) => s.object.id), idx)}
                  >
                    <span className="cal-agenda-title">{entry.object.title || t.editor.untitled}</span>
                    {entry.time !== '' ? <span className="mono cal-agenda-time">{entry.time}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {tab === 'all' && emptyDay ? (
          <Empty
            title={t.views.empty}
            hint={t.calendar.noNote}
            action={
              <button type="button" className="button" onClick={onOpenDaily}>
                {t.calendar.openDay}
              </button>
            }
          />
        ) : (
          <>
          {tab === 'all' || tab === 'note' ? (
            <section className="day-section">
              <h3 className="kicker">{t.views.dailyNote}</h3>
              {note && lines.length > 0 ? (
                <>
                  <ul className="day-note">
                    {lines.slice(0, noteLimit).map((line, index) =>
                      line === DIVIDER ? <li key={index} className="day-note-divider" aria-hidden /> : <li key={index}>{line}</li>,
                    )}
                  </ul>
                  {lines.length > noteLimit ? (
                    <div className="load-more">
                      <button type="button" className="button" data-variant="ghost" onClick={() => setNoteLimit(lines.length)}>
                        {t.views.seeAll}
                      </button>
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="muted">{note ? t.views.empty : t.calendar.noNote}</p>
              )}
            </section>
          ) : null}

          {tab === 'created' || (tab === 'all' && created.length > 0) ? (
            <section className="day-section">
              <h3 className="kicker">{t.views.createdToday}</h3>
              {created.length === 0 ? (
                <p className="muted">{t.views.empty}</p>
              ) : (
                <ul className="day-list">
                  {created.slice(0, limit).map((object) => (
                    <li key={object.id}>
                      <button type="button" className="cal-chip" onClick={() => app.openObject(object.id)}>
                        <Orb kind={orbOf(object.type_id)} size={12} />
                        <span>{displayTitle(object, t)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {created.length > limit ? (
                <div className="load-more">
                  <button type="button" className="button" data-variant="ghost" onClick={() => setLimit(created.length)}>
                    {t.views.seeAll}
                  </button>
                </div>
              ) : null}
            </section>
          ) : null}

          {tab === 'all' ? (
            <section className="day-section">
              <h3 className="kicker">{t.tasks.title}</h3>
              {dueTasks.length === 0 ? (
                <p className="muted">{t.views.empty}</p>
              ) : (
                <ul className="day-list">
                  {dueTasks.map((task) => (
                    <li key={task.id}>
                      <button type="button" className="cal-chip" onClick={() => app.openObject(task.id)}>
                        <Orb kind="task" size={12} />
                        <span>{task.title || t.editor.untitled}</span>
                        {task.properties['status'] === 'done' ? <Icon name="check" size={12} /> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          </>
        )}
      </div>
    </div>
  );
}

function noteObject(ws: ReturnType<typeof useWorkspace>, day: string): WireObject | undefined {
  const object = ws.get(dailyId(day));
  if (object && object.trashed_at === '') return object;
  return undefined;
}

function dueDay(value: Json | undefined): string {
  if (typeof value === 'string') return value.slice(0, 10);
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const start = value['start'];
    return typeof start === 'string' ? start.slice(0, 10) : '';
  }
  return '';
}

function blockLines(object: WireObject): string[] {
  const blocks = Array.isArray(object.properties['blocks']) ? object.properties['blocks'] : [];
  const out: string[] = [];
  for (const block of blocks) {
    if (!isObject(block)) continue;
    if (block['type'] === 'divider') {
      if (out.length > 0 && out[out.length - 1] !== DIVIDER) out.push(DIVIDER);
      continue;
    }
    const text = block['type'] === 'bookmark' ? bookmarkText(block) : blockText(block);
    const clean = text.replace(/[\u200b\ufeff]/g, '').trim();
    if (clean !== '') out.push(clean);
  }
  if (out[out.length - 1] === DIVIDER) out.pop();
  return out;
}

function blockText(block: JsonObject): string {
  return typeof block['text'] === 'string' ? block['text'] : runsText(block);
}

function bookmarkText(block: JsonObject): string {
  for (const key of ['title', 'url', 'domain']) {
    const value = block[key];
    if (typeof value === 'string' && value.trim() !== '') return value;
  }
  return blockText(block);
}

function runsText(block: JsonObject): string {
  const runs = Array.isArray(block['runs']) ? block['runs'] : [];
  return runs.map((run) => (isObject(run) && typeof run['text'] === 'string' ? run['text'] : '')).join('');
}

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toUtcDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

function fromUtcDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function addDays(iso: string, days: number): string {
  const date = toUtcDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return fromUtcDate(date);
}

function addMonths(iso: string, months: number): string {
  const date = toUtcDate(iso);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return fromUtcDate(date);
}

function startOfWeek(iso: string): string {
  const date = toUtcDate(iso);
  const mondayIndex = (date.getUTCDay() + 6) % 7;
  return addDays(iso, -mondayIndex);
}


function dateTitle(iso: string, lang: 'es' | 'en'): string {
  return formatDay(iso, lang, { year: undefined });
}

function shortDay(iso: string, lang: 'es' | 'en'): string {
  return formatDay(iso, lang, { weekday: undefined, year: undefined });
}
