// Calendar (screen 15): month, week, three days and day views over the same objects. The day view
// is the door to the daily note: it is created on demand (`ws.ensureDaily`) and only then opened.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, IconButton, Orb, Pill, type OrbKind } from '../components/Primitives';
import { formatDay } from '../i18n';
import { dailyId, localDate } from '../state/workspace';
import type { Json, JsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import './views.css';

type Mode = 'month' | 'week' | 'three' | 'day';
const CREATED_PAGE = 12;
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

export function CalendarView() {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const today = localDate(new Date());
  const [mode, setMode] = useState<Mode>('month');
  const [selected, setSelected] = useState<string>(() => today);
  const [tab, setTab] = useState<DayTab>('all');
  const surface = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (document.activeElement === document.body) surface.current?.focus();
  }, []);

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
  }, [ws, app.version]);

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
        <span className="type-orb">
          <Orb kind="journal" size={40} />
        </span>
        <div className="titles">
          <h1>{t.calendar.title}</h1>
          <span className="sub">{periodLabel}</span>
        </div>
        <div className="tools">
          <div className="segmented" role="group" aria-label={t.views.calendar}>
            {(['month', 'week', 'three', 'day'] as const).map((kind) => (
              <button key={kind} type="button" aria-pressed={mode === kind} onClick={() => setMode(kind)}>
                {kind === 'month' ? t.views.month : kind === 'week' ? t.views.week : kind === 'three' ? t.views.threeDays : t.views.day}
              </button>
            ))}
          </div>
          <div className="cal-nav">
            <IconButton label={t.actions.previous} onClick={() => stepPeriod(-1)}>
              ‹
            </IconButton>
            <button type="button" className="button" data-variant="ghost" onClick={() => setSelected(today)}>
              {t.actions.today}
            </button>
            <IconButton label={t.actions.next} onClick={() => stepPeriod(1)}>
              ›
            </IconButton>
          </div>
        </div>
      </header>

      <div className="page-scroll cal-scroll">
        {mode === 'day' ? (
          <DayView
            day={selected}
            today={today}
            tab={tab}
            setTab={setTab}
            onOpenDaily={() => openDaily(selected)}
            created={created.get(selected) ?? []}
            note={noteObject(ws, selected)}
          />
        ) : mode === 'month' ? (
          <MonthGrid
            selected={selected}
            today={today}
            lang={lang}
            notes={notes}
            created={created}
            texts={t}
            onPick={openDay}
          />
        ) : (
          <div className="cal-cols" style={{ gridTemplateColumns: `repeat(${days}, minmax(0, 1fr))` }}>
            {Array.from({ length: days }, (_, index) => {
              const day = addDays(mode === 'week' ? startOfWeek(selected) : selected, index);
              return (
                <div key={day} className={`cal-col${day === today ? ' is-today' : ''}${day === selected ? ' is-selected' : ''}`}>
                  <button type="button" className="cal-col-head" onClick={() => openDay(day)} aria-label={dateTitle(day, lang)}>
                    <span className="kicker">{formatDay(day, lang, { month: undefined, day: undefined, weekday: 'short' })}</span>
                    <span className="cal-daynum">{Number(day.slice(8, 10))}</span>
                    {notes.has(day) ? <span className="cal-dot note" aria-hidden="true" /> : null}
                  </button>
                  <div className="cal-col-body">
                    {(created.get(day) ?? []).slice(0, 6).map((object) => (
                      <button key={object.id} type="button" className="cal-chip" onClick={() => app.openObject(object.id)}>
                        <Orb kind={orbOf(object.type_id)} size={10} />
                        <span>{displayTitle(object, t)}</span>
                      </button>
                    ))}
                    {(created.get(day) ?? []).length === 0 ? (
                      <button type="button" className="cal-empty" onClick={() => openDaily(day)}>
                        {t.calendar.openDay}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function MonthGrid({
  selected,
  today,
  lang,
  notes,
  created,
  texts,
  onPick,
}: {
  selected: string;
  today: string;
  lang: 'es' | 'en';
  notes: Set<string>;
  created: Map<string, WireObject[]>;
  texts: Texts;
  onPick: (day: string) => void;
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
          const items = created.get(day) ?? [];
          return (
            <button
              key={day}
              type="button"
              aria-pressed={day === selected}
              className={`cal-cell${outside ? ' is-outside' : ''}${day === today ? ' is-today' : ''}${day === selected ? ' is-selected' : ''}`}
              onClick={() => onPick(day)}
            >
              <span className="cal-daynum">{Number(day.slice(8, 10))}</span>
              <span className="cal-dots" aria-hidden="true">
                {notes.has(day) ? <span className="cal-dot note" /> : null}
                {items.length > 0 ? <span className="cal-dot created" /> : null}
              </span>
              <span className="cal-cell-titles">
                {items.slice(0, 2).map((object) => (
                  <span key={object.id}>{displayTitle(object, texts)}</span>
                ))}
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
  note,
}: {
  day: string;
  today: string;
  tab: DayTab;
  setTab: (tab: DayTab) => void;
  onOpenDaily: () => void;
  created: WireObject[];
  note: WireObject | undefined;
}) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const [limit, setLimit] = useState(CREATED_PAGE);
  const dueTasks = useMemo(
    () =>
      ws
        .ofType('task')
        .filter((task) => dueDay(task.properties['due_date']) === day),
    [ws, day, app.version],
  );
  const lines = note ? blockLines(note) : [];
  const emptyDay = created.length === 0 && dueTasks.length === 0 && lines.length === 0;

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
        <div className="segmented" role="tablist" aria-label={t.calendar.title}>
          {(['all', 'note', 'created'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              role="tab"
              aria-selected={tab === kind}
              onClick={() => setTab(kind)}
            >
              {kind === 'all' ? t.views.todayTab : kind === 'note' ? t.views.dailyNote : t.views.createdToday}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <button type="button" className="button" onClick={onOpenDaily}>
          {note ? t.actions.open : t.calendar.openDay}
        </button>
      </div>

      <div className="day-body">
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
                <ul className="day-note">
                  {lines.slice(0, 8).map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ul>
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
                        {task.properties['status'] === 'done' ? <span className="mono">✓</span> : null}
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
    const text = typeof block['text'] === 'string' ? block['text'] : runsText(block);
    if (text.trim() !== '') out.push(text.trim());
  }
  return out;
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

function isoWeek(iso: string): number {
  const date = toUtcDate(iso);
  const target = new Date(date.getTime());
  target.setUTCDate(target.getUTCDate() + 3 - ((target.getUTCDay() + 6) % 7));
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() + 3 - ((firstThursday.getUTCDay() + 6) % 7));
  const diff = target.getTime() - firstThursday.getTime();
  return 1 + Math.round(diff / (7 * 86_400_000));
}

function dateTitle(iso: string, lang: 'es' | 'en'): string {
  return formatDay(iso, lang, { year: undefined });
}

function shortDay(iso: string, lang: 'es' | 'en'): string {
  return formatDay(iso, lang, { weekday: undefined, year: undefined });
}
