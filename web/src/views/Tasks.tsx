// Tasks (screens 16/25): three status columns built from `ws.ofType('task')`, due-date pills
// (overdue in --danger), a one-click done toggle through `ws.patch` and a quick "+ Task" input.

import { useMemo, useState } from 'react';
import { LayoutGroup, motion } from 'motion/react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, Pill } from '../components/Primitives';
import { Icon } from '../components/Icon';
import type { Json } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import './views.css';

type Column = 'not_started' | 'in_progress' | 'done';

export function TasksView() {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const [draft, setDraft] = useState('');

  const taskType = ws.typeDef('task');
  const options = taskType?.properties.find((property) => property.key === 'status')?.options ?? [];
  const openStatus = options.find((option) => option.id === 'not_started')?.id ?? options.find((option) => option.id === 'todo')?.id ?? 'not_started';
  const doneStatus = options.find((option) => option.id === 'done')?.id ?? 'done';

  const tasks = useMemo(() => {
    const list = ws.ofType('task');
    return [...list].sort((a, b) => {
      const dueA = dueDay(a);
      const dueB = dueDay(b);
      if (dueA !== dueB) {
        if (dueA === '') return 1;
        if (dueB === '') return -1;
        return dueA < dueB ? -1 : 1;
      }
      return a.title.localeCompare(b.title);
    });
  }, [ws, app.version]);

  const columns: Array<{ id: Column; label: string; tone: 'neutral' | 'ok' }> = [
    { id: 'not_started', label: optionLabel(options, ['not_started', 'todo'], t.tasks.open, lang), tone: 'neutral' },
    { id: 'in_progress', label: optionLabel(options, ['in_progress'], t.tasks.status, lang), tone: 'neutral' },
    { id: 'done', label: optionLabel(options, ['done'], t.tasks.done, lang), tone: 'ok' },
  ];

  const toggle = (task: WireObject) => {
    const isDone = columnOf(task) === 'done';
    void ws.patch(task.id, (object) => {
      object.properties = { ...object.properties, status: isDone ? openStatus : doneStatus };
    });
  };

  const statusOf = (column: Column): string => {
    if (column === 'done') return doneStatus;
    if (column === 'not_started') return openStatus;
    return options.find((option) => option.id === 'in_progress' || option.id === 'doing')?.id ?? 'in_progress';
  };
  const moveTo = (taskId: string, column: Column) => {
    const task = ws.get(taskId);
    if (!task || columnOf(task) === column) return;
    void ws.patch(taskId, (object) => {
      object.properties = { ...object.properties, status: statusOf(column) };
    });
  };
  const [over, setOver] = useState<Column | null>(null);
  const addIn = (column: Column) => {
    void ws.create({ typeId: 'task', properties: { status: statusOf(column) } }).then((object) => app.openObject(object.id));
  };

  const addTask = () => {
    const title = draft.trim();
    if (title === '') return;
    setDraft('');
    void ws.create({ typeId: 'task', title, properties: { status: openStatus } });
  };

  const done = tasks.filter((task) => columnOf(task) === 'done').length;
  const overdue = tasks.filter((task) => isOverdue(task)).length;

  return (
    <div className="page">
      <header className="page-head">
        <span className="type-orb type-chip-task">
          <Icon name="tasks" size={20} />
        </span>
        <div className="titles">
          <h1>{t.tasks.title}</h1>
          <span className="sub">
            {t.views.objectsCount(tasks.length)}
            {overdue > 0 ? ` · ${overdue} ${t.tasks.overdue.toLowerCase()}` : ''}
            {done > 0 ? ` · ${done} ${t.tasks.done.toLowerCase()}` : ''}
          </span>
        </div>
        <form
          className="tools task-add"
          onSubmit={(event) => {
            event.preventDefault();
            addTask();
          }}
        >
          <input
            className="input"
            value={draft}
            placeholder={`+ ${ws.typeLabel('task', lang)}`}
            aria-label={t.nav.new}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="button" data-variant="ghost" disabled={draft.trim() === ''}>
            {t.actions.create}
          </button>
        </form>
      </header>

      <div className="page-scroll">
        {tasks.length === 0 ? (
          <Empty title={t.views.empty} hint={t.tasks.emptyHint} />
        ) : (
          <LayoutGroup>
            <div className="task-board">
              {columns.map((column) => {
                const items = tasks.filter((task) => columnOf(task) === column.id);
                return (
                  <section
                    key={column.id}
                    className={`task-col task-col-${column.id}${over === column.id ? ' is-over' : ''}`}
                    aria-label={column.label}
                    onDragOver={(event) => {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                      if (over !== column.id) setOver(column.id);
                    }}
                    onDragLeave={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      setOver(null);
                      const id = event.dataTransfer.getData('text/x-yaop-task');
                      if (id) moveTo(id, column.id);
                    }}
                  >
                    <header className="task-col-head">
                      <span className={`task-col-dot task-col-dot-${column.id}`} aria-hidden="true" />
                      <span className="task-col-title">{column.label}</span>
                      <span className="pill">{items.length}</span>
                    </header>
                    <div className="task-col-body">
                      {items.map((task) => (
                        <motion.div
                          key={task.id}
                          layout
                          layoutId={`task-${task.id}`}
                          transition={{ type: 'spring', stiffness: 460, damping: 38 }}
                        >
                          <article
                            className="task-card"
                            draggable
                            onDragStart={(event) => {
                              event.dataTransfer.setData('text/x-yaop-task', task.id);
                              event.dataTransfer.effectAllowed = 'move';
                              event.currentTarget.classList.add('is-dragging');
                            }}
                            onDragEnd={(event) => event.currentTarget.classList.remove('is-dragging')}
                          >
                            <button
                              type="button"
                              className={`task-check${column.id === 'done' ? ' is-done' : ''}`}
                              aria-label={t.editor.checked}
                              aria-pressed={column.id === 'done'}
                              onClick={() => toggle(task)}
                            >
                              {column.id === 'done' ? <Icon name="check" size={12} stroke={3} className="todo-check" /> : null}
                            </button>
                            <div className="task-main">
                              <button type="button" className="task-title" onClick={() => app.openObject(task.id)}>
                                {task.title || t.editor.untitled}
                              </button>
                              <div className="task-meta">
                                {duePill(task, t, lang)}
                                {tagsOf(task).slice(0, 2).map((name) => (
                                  <span key={name} className="mono task-tag">
                                    #{name}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <Icon name="grip" size={14} className="task-grip" />
                          </article>
                        </motion.div>
                      ))}
                      {items.length === 0 ? <p className="muted task-col-empty">{t.tasks.dropHere}</p> : null}
                    </div>
                    <button type="button" className="task-col-add" onClick={() => addIn(column.id)}>
                      <Icon name="plus" size={14} /> {t.tasks.addIn(column.label)}
                    </button>
                  </section>
                );
              })}
            </div>
          </LayoutGroup>
        )}
      </div>
    </div>
  );
}

function duePill(
  task: WireObject,
  t: ReturnType<typeof useApp>['t'],
  lang: 'es' | 'en',
): React.ReactNode {
  const day = dueDay(task);
  if (day === '') return <Pill>{t.tasks.noDue}</Pill>;
  const done = columnOf(task) === 'done';
  const overdue = !done && day < todayString();
  const label = day === todayString() ? t.tasks.today : dateLabel(day, lang);
  if (overdue) return <Pill tone="danger">{`${t.tasks.overdue} · ${label}`}</Pill>;
  return <Pill tone={day === todayString() ? 'ok' : 'neutral'}>{label}</Pill>;
}

function columnOf(task: WireObject): Column {
  const status = typeof task.properties['status'] === 'string' ? task.properties['status'] : '';
  if (status === 'done' || status === 'completed') return 'done';
  if (status === 'in_progress' || status === 'doing') return 'in_progress';
  return 'not_started';
}

function isOverdue(task: WireObject): boolean {
  const day = dueDay(task);
  return day !== '' && columnOf(task) !== 'done' && day < todayString();
}

function dueDay(task: WireObject): string {
  const value: Json | undefined = task.properties['due_date'];
  if (typeof value === 'string') return value.slice(0, 10);
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const start = value['start'];
    return typeof start === 'string' ? start.slice(0, 10) : '';
  }
  return '';
}

function tagsOf(task: WireObject): string[] {
  const value = task.properties['tags'];
  if (Array.isArray(value)) return value.filter((tag): tag is string => typeof tag === 'string');
  return typeof value === 'string' && value !== '' ? [value] : [];
}

function optionLabel(
  options: Array<{ id: string; labels: Record<string, string> }>,
  ids: string[],
  fallback: string,
  lang: 'es' | 'en',
): string {
  for (const id of ids) {
    const option = options.find((item) => item.id === id);
    if (option) return option.labels[lang] ?? option.labels['en'] ?? option.id;
  }
  return fallback;
}

function dateLabel(day: string, lang: 'es' | 'en'): string {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)) return day;
  return new Intl.DateTimeFormat(lang === 'es' ? 'es-ES' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
}

function todayString(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
