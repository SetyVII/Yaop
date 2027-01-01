// Side panel of the daily note (desktop CalendarPage side: MiniMonth + DayHabits, plus the
// "On this day" lists; design screens 15/29). The month jumps between days in the same tab; a
// day without a note is only shown here until "Start the daily note", so browsing never fills
// the vault with empty notes.

import { useMemo, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { IconButton, Orb, type OrbKind } from '../components/Primitives';
import { Icon } from '../components/Icon';
import { formatDay } from '../i18n';
import { dailyId, localDate } from '../state/workspace';
import { habitProgress, habitsDueOn, isMet, nextHabitValue, streakOf } from '../state/habits';
import { addDays, createdOn, dayMarks, monthCells, noteDay, shiftMonth, taskDone, tasksDueOn, type DayMarks } from './journalday';
import type { WireObject } from '../core/model/wireobject';
import './views.css';

const CREATED_PAGE = 8;
const MAX_VISIBLE_TASKS = 5;
const MAX_VISIBLE_HABITS = 5;
const MARK_KINDS = ['note', 'tasks', 'created', 'refs'] as const;
type MarkKind = (typeof MARK_KINDS)[number];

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

export function DayPanel({ day: noteIso }: { day: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const today = localDate(new Date());
  const [day, setDay] = useState(noteIso);
  const [month, setMonth] = useState(noteIso.slice(0, 7));
  const [monthOpen, setMonthOpen] = useState(false);

  const monthGrid = useMemo(() => monthCells(month), [month]);
  const weekCells = useMemo(() => {
    const idx = monthGrid.indexOf(day);
    if (idx >= 0) {
      const start = Math.floor(idx / 7) * 7;
      return monthGrid.slice(start, start + 7);
    }
    const base = monthCells(day.slice(0, 7));
    const at = base.indexOf(day);
    const start = at >= 0 ? Math.floor(at / 7) * 7 : 0;
    return base.slice(start, start + 7);
  }, [monthGrid, day]);
  const cells = monthOpen ? monthGrid : weekCells;
  const marks = useMemo(() => dayMarks(ws.all(), cells), [ws, app.version, cells]);

  const shiftPeriod = (dir: -1 | 1) => {
    if (monthOpen) {
      setMonth(shiftMonth(month, dir));
    } else {
      const next = addDays(day, dir * 7);
      setDay(next);
      setMonth(next.slice(0, 7));
    }
  };

  const hasNote = (iso: string) => {
    const object = ws.get(dailyId(iso));
    return Boolean(object && object.trashed_at === '');
  };

  const goTo = (iso: string) => {
    if (iso === today) app.navigateTab({ id: 'today', kind: 'today' });
    else app.navigateTab({ id: `object:${dailyId(iso)}`, kind: 'object', target: dailyId(iso) });
  };

  const pick = (iso: string) => {
    setMonth(iso.slice(0, 7));
    if (iso === noteIso) {
      setDay(iso);
      return;
    }
    if (iso === today || hasNote(iso)) goTo(iso);
    else setDay(iso);
  };

  const startNote = () => {
    void ws.ensureDaily(day).then(() => goTo(day));
  };

  const markLabel: Record<MarkKind, string> = {
    note: t.views.dailyNote,
    tasks: t.tasks.title,
    created: t.dayPanel.created,
    refs: t.dayPanel.refs,
  };

  const kicker = day === today ? t.actions.today : day < today ? t.dayPanel.past : t.dayPanel.upcoming;

  return (
    <div className="dayp">
      <section className="dayp-month" aria-label={t.views.calendar}>
        <div className="dayp-month-head">
          <button
            type="button"
            className="dayp-month-toggle"
            aria-expanded={monthOpen}
            title={t.dayPanel.toggleMonth}
            onClick={() => setMonthOpen((open) => !open)}
          >
            <strong>
              {capitalize(
                formatDay(`${(monthOpen ? month : day.slice(0, 7))}-01`, lang, {
                  weekday: undefined,
                  day: undefined,
                  month: 'long',
                  year: 'numeric',
                }),
              )}
            </strong>
            <Icon name="chevron" size={13} className={`dayp-month-caret${monthOpen ? ' is-open' : ''}`} />
          </button>
          <IconButton
            label={monthOpen ? t.dayPanel.prevMonth : t.dayPanel.prevWeek}
            size={26}
            onClick={() => shiftPeriod(-1)}
          >
            <Icon name="back" size={14} />
          </IconButton>
          <button
            type="button"
            className="dayp-today"
            disabled={noteIso === today && day === today && month === today.slice(0, 7)}
            onClick={() => pick(today)}
          >
            {t.actions.today}
          </button>
          <IconButton
            label={monthOpen ? t.dayPanel.nextMonth : t.dayPanel.nextWeek}
            size={26}
            onClick={() => shiftPeriod(1)}
          >
            <Icon name="forward" size={14} />
          </IconButton>
        </div>
        <div className="dayp-grid" role="grid">
          {cells.slice(0, 7).map((iso) => (
            <span key={`dow-${iso}`} className="dayp-dow" aria-hidden="true">
              {formatDay(iso, lang, { weekday: 'narrow', day: undefined, month: undefined })}
            </span>
          ))}
          {cells.map((iso) => {
            const mark = marks.get(iso);
            const kinds = MARK_KINDS.filter((kind) => markOn(mark, kind));
            const tip = kinds.map((kind) => (kind === 'note' ? markLabel[kind] : `${markLabel[kind]} · ${mark?.[kind]}`)).join('\n');
            const label = formatDay(iso, lang, { year: 'numeric' });
            return (
              <button
                key={iso}
                type="button"
                className={`dayp-cell${monthOpen && iso.slice(0, 7) !== month ? ' is-outside' : ''}${iso === today ? ' is-today' : ''}${iso === day ? ' is-selected' : ''}`}
                aria-pressed={iso === day}
                aria-label={tip ? `${label} · ${tip.replace(/\n/g, ', ')}` : label}
                title={tip || undefined}
                onClick={() => pick(iso)}
              >
                <span className="dayp-num">{Number(iso.slice(8, 10))}</span>
                <span className="dayp-dots" aria-hidden="true">
                  {kinds.map((kind) => (
                    <i key={kind} className={`dayp-dot is-${kind}`} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        {monthOpen ? (
          <div className="dayp-legend" aria-hidden="true">
            {MARK_KINDS.map((kind) => (
              <span key={kind}>
                <i className={`dayp-dot is-${kind}`} />
                {markLabel[kind]}
              </span>
            ))}
          </div>
        ) : null}
      </section>

      {day !== noteIso ? (
        <section className="dayp-section dayp-dayhead">
          <span className="kicker">{kicker}</span>
          <strong>{capitalize(formatDay(day, lang, { month: 'long' }))}</strong>
          <div className="dayp-nonote">
            <span className="muted">{t.dayPanel.noNote}</span>
            <button type="button" className="button" data-variant="ghost" onClick={startNote}>
              <Icon name="plus" size={14} />
              {t.dayPanel.startNote}
            </button>
          </div>
        </section>
      ) : null}

      <DayTasks day={day} />
      <DayHabits day={day} today={today} />
      <DayCreated day={day} />
      <DayRefs day={day} />
    </div>
  );
}

function DayHabits({ day, today }: { day: string; today: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [showDone, setShowDone] = useState(false);
  const [showAllPending, setShowAllPending] = useState(false);
  const due = useMemo(() => habitsDueOn(ws.ofType('habit'), day), [ws, app.version, day]);
  const pendingHabits = useMemo(
    () => due.filter((habit) => !isMet(habit.properties[`d:${day}`], habit)),
    [due, day],
  );
  const completedHabits = useMemo(
    () => due.filter((habit) => isMet(habit.properties[`d:${day}`], habit)),
    [due, day],
  );
  const visiblePending = showAllPending ? pendingHabits : pendingHabits.slice(0, MAX_VISIBLE_HABITS);
  const done = completedHabits.length;
  const future = day > today;

  const tap = (habit: WireObject) => {
    if (future) return;
    const key = `d:${day}`;
    const next = nextHabitValue(habit, day);
    void ws.patch(habit.id, (object) => {
      const properties = { ...object.properties };
      if (next === undefined) delete properties[key];
      else properties[key] = next;
      object.properties = properties;
    });
  };

  const add = () => {
    const title = draft.trim();
    if (title === '') return;
    setDraft('');
    setAdding(false);
    void ws.create({ typeId: 'habit', title, properties: { habit_kind: 'check', habit_freq: 'daily' } });
  };

  const renderHabitRow = (habit: WireObject) => {
    const progress = habitProgress(habit, day);
    const skip = habit.properties[`d:${day}`] === 'skip';
    const met = progress >= 1 && !skip;
    const streak = streakOf(habit, today);
    return (
      <li key={habit.id} className={`dayp-row${met ? ' is-done' : ''}`}>
        <button
          type="button"
          className={`dayp-ring${met ? ' is-met' : ''}${skip ? ' is-skip' : ''}`}
          disabled={future}
          aria-pressed={met}
          aria-label={`${habit.title || t.editor.untitled} · ${t.habits.check}`}
          onClick={() => tap(habit)}
        >
          <Ring progress={skip ? 0 : progress} />
          {met ? <Icon name="check" size={12} stroke={2.5} /> : null}
        </button>
        <button type="button" className="dayp-title" onClick={() => app.openObject(habit.id)}>
          {habit.title || t.editor.untitled}
        </button>
        {streak > 0 ? (
          <span className="dayp-streak" title={t.habits.streak}>
            {t.habits.days(streak)}
          </span>
        ) : null}
      </li>
    );
  };

  return (
    <section className="dayp-section" aria-label={t.habits.title}>
      <div className="dayp-head">
        <Icon name="habits" size={15} />
        <h3>{t.habits.title}</h3>
        {due.length > 0 ? <span className="dayp-count">{`${done}/${due.length}`}</span> : null}
        <span className="spacer" />
        <button type="button" className="insp-link" onClick={() => app.openView('habits')}>
          {t.dayPanel.allHabits} →
        </button>
      </div>
      {due.length === 0 ? <p className="dayp-empty">{t.dayPanel.noHabits}</p> : null}
      {visiblePending.length > 0 ? <ul className="dayp-list">{visiblePending.map(renderHabitRow)}</ul> : null}
      {pendingHabits.length > MAX_VISIBLE_HABITS && !showAllPending ? (
        <button type="button" className="dayp-collapse-btn" onClick={() => setShowAllPending(true)}>
          +{pendingHabits.length - MAX_VISIBLE_HABITS} {t.views.seeAll.toLowerCase()}
        </button>
      ) : null}
      {completedHabits.length > 0 ? (
        <div className="dayp-done-group">
          <button
            type="button"
            className="dayp-collapse-btn"
            aria-expanded={showDone}
            onClick={() => setShowDone((open) => !open)}
          >
            <span>{t.dayPanel.completedCount(completedHabits.length)}</span>
            <Icon name="chevron" size={11} className={`dayp-month-caret${showDone ? ' is-open' : ''}`} />
          </button>
          {showDone ? <ul className="dayp-list">{completedHabits.map(renderHabitRow)}</ul> : null}
        </div>
      ) : null}
      {adding ? (
        <form
          className="dayp-add"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <input
            className="input"
            autoFocus
            value={draft}
            placeholder={t.dayPanel.habitName}
            aria-label={t.dayPanel.newHabit}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setAdding(false);
            }}
            onBlur={() => {
              if (draft.trim() === '') setAdding(false);
            }}
          />
        </form>
      ) : (
        <button type="button" className="dayp-new" onClick={() => setAdding(true)}>
          <Icon name="plus" size={13} />
          {t.dayPanel.newHabit}
        </button>
      )}
    </section>
  );
}

/** Progress toward the day's goal as a ring (docs/habits.md §5: the ring fills toward the goal). */
function Ring({ progress }: { progress: number }) {
  const length = 2 * Math.PI * 9;
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <circle className="dayp-ring-track" cx="11" cy="11" r="9" />
      {progress > 0 ? (
        <circle
          className="dayp-ring-fill"
          cx="11"
          cy="11"
          r="9"
          strokeDasharray={`${length * progress} ${length}`}
          transform="rotate(-90 11 11)"
        />
      ) : null}
    </svg>
  );
}

function DayTasks({ day }: { day: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const [draft, setDraft] = useState('');
  const tasks = useMemo(() => tasksDueOn(ws.all(), day), [ws, app.version, day]);
  const options = ws.typeDef('task')?.properties.find((property) => property.key === 'status')?.options ?? [];
  const openStatus = options.find((option) => option.id === 'not_started' || option.id === 'todo')?.id ?? 'not_started';
  const doneStatus = options.find((option) => option.id === 'done')?.id ?? 'done';

  const toggle = (task: WireObject) => {
    const done = taskDone(task);
    void ws.patch(task.id, (object) => {
      object.properties = { ...object.properties, status: done ? openStatus : doneStatus };
    });
  };

  const add = () => {
    const title = draft.trim();
    if (title === '') return;
    setDraft('');
    void ws.create({ typeId: 'task', title, properties: { status: openStatus, due_date: day } });
  };

  return (
    <section className="dayp-section" aria-label={t.dayPanel.tasksDue}>
      <div className="dayp-head">
        <Icon name="tasks" size={15} />
        <h3>{t.dayPanel.tasksDue}</h3>
        {tasks.length > 0 ? <span className="dayp-count">{tasks.length}</span> : null}
        <span className="spacer" />
        <button type="button" className="insp-link" onClick={() => app.openView('tasks')}>
          {t.dayPanel.allTasks} →
        </button>
      </div>
      {tasks.length === 0 ? <p className="dayp-empty">{t.dayPanel.noTasks}</p> : null}
      <ul className="dayp-list">
        {tasks.slice(0, MAX_VISIBLE_TASKS).map((task) => {
          const done = taskDone(task);
          return (
            <li key={task.id} className={`dayp-row${done ? ' is-done' : ''}`}>
              <button
                type="button"
                className="dayp-check"
                aria-pressed={done}
                aria-label={`${task.title || t.editor.untitled} · ${done ? t.dayPanel.reopen : t.dayPanel.markDone}`}
                onClick={() => toggle(task)}
              >
                {done ? <Icon name="check" size={12} stroke={2.5} /> : null}
              </button>
              <button type="button" className="dayp-title" onClick={() => app.openObject(task.id)}>
                {task.title || t.editor.untitled}
              </button>
            </li>
          );
        })}
      </ul>
      {tasks.length > MAX_VISIBLE_TASKS ? (
        <button type="button" className="dayp-collapse-btn" onClick={() => app.openView('tasks')}>
          +{tasks.length - MAX_VISIBLE_TASKS} · {t.dayPanel.allTasks} →
        </button>
      ) : null}
      <form
        className="dayp-add"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <input
          className="input"
          value={draft}
          placeholder={`+ ${t.dayPanel.addTask}`}
          aria-label={t.dayPanel.addTask}
          onChange={(event) => setDraft(event.target.value)}
        />
      </form>
    </section>
  );
}

function DayCreated({ day }: { day: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const [limit, setLimit] = useState(CREATED_PAGE);
  const [filter, setFilter] = useState('');
  const created = useMemo(() => createdOn(ws.all(), day), [ws, app.version, day]);
  const needle = filter.trim().toLowerCase();
  const filtered = useMemo(
    () => (needle === '' ? created : created.filter((o) => (o.title || '').toLowerCase().includes(needle))),
    [created, needle],
  );
  return (
    <section className="dayp-section" aria-label={t.dayPanel.createdDay}>
      <div className="dayp-head">
        <Icon name="plus" size={15} />
        <h3>{t.dayPanel.createdDay}</h3>
        {created.length > 0 ? <span className="dayp-count">{created.length}</span> : null}
      </div>
      {created.length > 6 ? (
        <input
          className="input dayp-filter"
          value={filter}
          placeholder={t.dayPanel.filterItems}
          aria-label={t.dayPanel.filterItems}
          onChange={(event) => setFilter(event.target.value)}
        />
      ) : null}
      {filtered.length === 0 ? <p className="dayp-empty">{t.dayPanel.noCreated}</p> : null}
      <ObjectList objects={filtered.slice(0, limit)} />
      {filtered.length > limit ? (
        <button type="button" className="dayp-new" onClick={() => setLimit(filtered.length)}>
          {t.views.seeAll} ({filtered.length})
        </button>
      ) : null}
    </section>
  );
}

function DayRefs({ day }: { day: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const refs = ws
    .backlinks(dailyId(day))
    .map((id) => ws.get(id))
    .filter((object): object is WireObject => Boolean(object) && noteDay(object) !== day);
  return (
    <section className="dayp-section" aria-label={t.dayPanel.refs}>
      <div className="dayp-head">
        <Icon name="link" size={15} />
        <h3>{t.dayPanel.refs}</h3>
        {refs.length > 0 ? <span className="dayp-count">{refs.length}</span> : null}
      </div>
      {refs.length === 0 ? <p className="dayp-empty">{t.dayPanel.noRefs}</p> : null}
      <ObjectList objects={refs} />
    </section>
  );
}

function ObjectList({ objects }: { objects: WireObject[] }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  if (objects.length === 0) return null;
  return (
    <ul className="dayp-list">
      {objects.map((object) => {
        const daily = noteDay(object);
        return (
          <li key={object.id}>
            <button type="button" className="dayp-object" onClick={() => app.openObject(object.id)}>
              <Orb kind={ORB_KIND[object.type_id] ?? 'note'} size={10} />
              <span>{daily ? capitalize(formatDay(daily, lang)) : object.title || t.editor.untitled}</span>
              <span className="mono">{ws.typeLabel(object.type_id, lang)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function markOn(mark: DayMarks | undefined, kind: MarkKind): boolean {
  if (!mark) return false;
  return kind === 'note' ? mark.note : mark[kind] > 0;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
