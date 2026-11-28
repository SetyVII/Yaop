// The desktop shell of the design: sidebar, tab bar, one or two panes, inspector, status bar.
// It only routes: every behaviour lives in the view or in the workspace.

import { Suspense, lazy, useState } from 'react';
import { useApp, type Tab, type TabKind } from '../state/app';
import { IconButton, Orb, SplitButton, type OrbKind } from '../components/Primitives';
import { Editor } from './Editor';
import { Today } from './Today';

// One chunk per heavy view: the editor and the shell stay in the first load.
const Library = lazy(() => import('./Library').then((m) => ({ default: m.Library })));
const CalendarView = lazy(() => import('./Calendar').then((m) => ({ default: m.CalendarView })));
const TasksView = lazy(() => import('./Tasks').then((m) => ({ default: m.TasksView })));
const HabitsView = lazy(() => import('./Habits').then((m) => ({ default: m.HabitsView })));
const InboxView = lazy(() => import('./Inbox').then((m) => ({ default: m.InboxView })));
const SetsView = lazy(() => import('./Sets').then((m) => ({ default: m.SetsView })));
const TagsView = lazy(() => import('./Tags').then((m) => ({ default: m.TagsView })));
const TagPage = lazy(() => import('./TagPage').then((m) => ({ default: m.TagPage })));
const GraphView = lazy(() => import('./Graph').then((m) => ({ default: m.GraphView })));
const TrashView = lazy(() => import('./Trash').then((m) => ({ default: m.TrashView })));
const Inspector = lazy(() => import('./Inspector').then((m) => ({ default: m.Inspector })));
import { Popover } from '../components/Primitives';

const ORB_OF: Record<string, OrbKind> = {
  note: 'note',
  journal: 'journal',
  project: 'project',
  book: 'book',
  web: 'web',
  person: 'person',
  task: 'project',
  habit: 'journal',
  audio: 'audio',
  image: 'note',
  pdf: 'note',
  set: 'note',
  tag: 'tag',
  canvas: 'note',
};

const NAV = [
  { kind: 'today', label: 'Hoy', key: 'home' as const },
  { kind: 'calendar', label: 'Calendario', key: 'calendar' as const },
  { kind: 'tasks', label: 'Tareas', key: 'tasks' as const },
  { kind: 'habits', label: 'Hábitos', key: 'habits' as const },
  { kind: 'inbox', label: 'Por revisar', key: 'review' as const },
] as const;

export function Shell() {
  const app = useApp();
  const { t, ws, tabs, activeTab, splitTab } = app;
  const [newMenu, setNewMenu] = useState<{ x: number; y: number } | null>(null);
  const active = tabs.find((tab) => tab.id === activeTab) ?? tabs[0]!;
  const split = splitTab ? tabs.find((tab) => tab.id === splitTab) : undefined;

  const createObject = async (typeId: string) => {
    if (!ws) return;
    const object = await ws.create({ typeId });
    app.openObject(object.id);
  };

  const reviewCount = ws
    ? [...ws.objects.values()].filter(
        (object) => object.type_id === 'web' && object.trashed_at === '' && object.properties['reviewed'] !== true,
      ).length
    : 0;

  return (
    <div className="shell" data-sidebar={app.sidebarOpen ? 'open' : 'closed'}>
      {app.sidebarOpen ? (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label={t.nav.collapse}
          onClick={app.toggleSidebar}
        />
      ) : null}
      <aside className="sidebar" aria-label={t.nav.navigation}>
        <div className="sidebar-head">
          <button type="button" className="vault-switch" onClick={() => app.setSettings(true, 'account')}>
            <Orb kind="journal" size={22} />
            <span>YAOP</span>
            <span className="caret">↕</span>
          </button>
          <div className="spacer" />
          <IconButton label={t.nav.collapse} onClick={app.toggleSidebar}>
            ‹
          </IconButton>
        </div>

        <div className="sidebar-actions">
          <SplitButton
            label={`+ ${t.nav.new}`}
            onPrimary={() => void createObject('note')}
            onSecondary={(anchor) => {
              const rect = anchor.getBoundingClientRect();
              setNewMenu({ x: rect.left, y: rect.bottom + 6 });
            }}
            secondaryLabel={t.actions.more}
          />
          <IconButton label={t.nav.search} onClick={() => app.setPalette(true)}>
            ⌕
          </IconButton>
        </div>

        <div className="sidebar-scroll">
          {NAV.map((item) => (
            <button
              key={item.kind}
              type="button"
              className="nav-item"
              aria-current={active.kind === item.kind ? 'true' : undefined}
              onClick={() => app.openView(item.kind)}
            >
              <span aria-hidden="true" className="nav-glyph">
                {item.kind === 'today' ? '☀' : item.kind === 'calendar' ? '▦' : item.kind === 'tasks' ? '☑' : item.kind === 'habits' ? '◍' : '⌂'}
              </span>
              {t.nav[item.key]}
              {item.kind === 'inbox' && reviewCount > 0 ? <span className="count">{reviewCount}</span> : null}
            </button>
          ))}

          <button
            type="button"
            className="nav-item"
            aria-current={active.kind === 'library' && !active.target ? 'true' : undefined}
            onClick={() => app.openView('library')}
          >
            <span aria-hidden="true" className="nav-glyph">▤</span>
            {t.nav.libraryAll}
          </button>
          <button
            type="button"
            className="nav-item"
            aria-current={active.kind === 'library' && active.target === 'pinned' ? 'true' : undefined}
            onClick={() => app.openView('library', 'pinned')}
          >
            <span aria-hidden="true" className="nav-glyph">⌖</span>
            {t.nav.pinned}
          </button>

          <div className="nav-heading">
            <span className="label">{t.nav.types}</span>
          </div>
          {standardList(ws, app.lang).map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className="nav-item"
              aria-current={active.kind === 'library' && active.target === id ? 'true' : undefined}
              onClick={() => app.openView('library', id)}
            >
              <Orb kind={ORB_OF[id] ?? 'note'} size={16} />
              {label}
              <span className="count">{ws ? ws.countOfType(id) : 0}</span>
            </button>
          ))}

          <div className="nav-heading">
            <span className="label">{t.nav.sets}</span>
          </div>
          <button
            type="button"
            className="nav-item"
            onClick={() => app.openView('sets')}
            aria-current={active.kind === 'sets' ? 'true' : undefined}
          >
            <span aria-hidden="true" className="nav-glyph">◫</span> {t.nav.sets}
            <span className="count">{ws ? ws.ofType('set').length : 0}</span>
          </button>
          <button
            type="button"
            className="nav-item"
            onClick={() => app.openView('tags')}
            aria-current={active.kind === 'tags' ? 'true' : undefined}
          >
            <span aria-hidden="true" className="nav-glyph">#</span> {t.nav.tags}
            <span className="count">{ws ? ws.tagIndex().size : 0}</span>
          </button>
          <button
            type="button"
            className="nav-item"
            onClick={() => app.openView('graph')}
            aria-current={active.kind === 'graph' ? 'true' : undefined}
          >
            <span aria-hidden="true" className="nav-glyph">✳</span> {t.nav.graph}
          </button>
          <button
            type="button"
            className="nav-item"
            onClick={() => app.openView('trash')}
            aria-current={active.kind === 'trash' ? 'true' : undefined}
          >
            <span aria-hidden="true" className="nav-glyph">⌫</span> {t.nav.trash}
            <span className="count">{ws ? ws.trashed().length : 0}</span>
          </button>
        </div>

        <div className="sidebar-foot">
          <span className="dot" data-sync={app.pending > 0 ? 'pending' : 'on'} />
          <span className="mono">
            {t.app.e2ee} · {t.app.pending(app.pending)}
          </span>
          <span className="spacer" />
          <IconButton label={t.nav.settings} onClick={() => app.setSettings(true)}>
            ⚙
          </IconButton>
          <IconButton
            label={t.nav.theme}
            onClick={() => app.setTheme(app.theme === 'light' ? 'dark' : 'light')}
          >
            {app.theme === 'light' ? '◐' : '◑'}
          </IconButton>
          <IconButton label={t.app.lock} onClick={app.lock}>
            ⏻
          </IconButton>
        </div>
      </aside>

      <div className="main">
        <div className="tabbar">
          <div className="tabbar-tools">
            {app.sidebarOpen ? null : (
              <IconButton label={t.nav.expand} onClick={app.toggleSidebar}>
                ☰
              </IconButton>
            )}
            <IconButton label={t.nav.back} onClick={() => undefined} disabled>
              ‹
            </IconButton>
            <IconButton label={t.nav.forward} onClick={() => undefined} disabled>
              ›
            </IconButton>
          </div>
          <div className="tabs" role="tablist">
            {tabs.map((tab) => (
              <div
                key={tab.id}
                role="tab"
                aria-selected={tab.id === activeTab}
                className="tab"
                onClick={() => app.setActiveTab(tab.id)}
                onAuxClick={(event) => {
                  if (event.button === 1) app.closeTab(tab.id);
                }}
              >
                <TabOrb tab={tab} />
                <span>{tabTitle(tab, app)}</span>
                <button
                  type="button"
                  className="close"
                  aria-label={t.actions.close}
                  onClick={(event) => {
                    event.stopPropagation();
                    app.closeTab(tab.id);
                  }}
                >
                  ×
                </button>
              </div>
            ))}
            <button
              type="button"
              className="tab-new"
              aria-label={t.nav.new}
              onClick={() => void createObject('note')}
            >
              +
            </button>
          </div>
          <div className="tabbar-tools">
            <IconButton
              label={t.nav.splitPane}
              onClick={() => app.setSplitTab(splitTab ? null : activeTab)}
            >
              ◫
            </IconButton>
            <IconButton label={t.nav.inspector} onClick={app.toggleInspector}>
              ☰
            </IconButton>
          </div>
        </div>

        <div
          className="workspace"
          data-inspector={app.inspectorOpen ? 'open' : 'closed'}
          data-split={split ? 'true' : 'false'}
        >
          <div className="pane">
            <Suspense fallback={<div className="loading">…</div>}>{renderTab(active)}</Suspense>
          </div>
          {split ? (
            <div className="pane">
              <Suspense fallback={<div className="loading">…</div>}>{renderTab(split)}</Suspense>
            </div>
          ) : null}
          {app.inspectorOpen ? (
            <div className="inspector">
              <Suspense fallback={null}>
                <Inspector tab={active} />
              </Suspense>
            </div>
          ) : null}
        </div>

        <div className="statusbar">
          <span>{app.syncing ? t.app.syncing : t.app.synced}</span>
          <span>·</span>
          <span>{t.app.e2ee} XChaCha20-Poly1305</span>
          <span className="spacer" />
          <span>{ws ? `${t.app.pending(app.pending)}` : ''}</span>
        </div>
      </div>

      {newMenu ? (
        <Popover
          anchor={newMenu}
          onClose={() => setNewMenu(null)}
          width={240}
        >
          <div className="menu-label">{t.editor.types}</div>
          {standardList(ws, app.lang).map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className="menu-item"
              onClick={() => {
                setNewMenu(null);
                void createObject(id);
              }}
            >
              <Orb kind={ORB_OF[id] ?? 'note'} size={14} />
              {label}
            </button>
          ))}
        </Popover>
      ) : null}
    </div>
  );
}

function TabOrb({ tab }: { tab: Tab }) {
  if (tab.kind === 'object' && tab.target?.startsWith('tag_')) return <Orb kind="tag" size={14} />;
  if (tab.kind === 'library') return <Orb kind={ORB_OF[tab.target ?? 'note'] ?? 'note'} size={14} />;
  return <span aria-hidden="true">{tab.kind === 'today' ? '☀' : tab.kind === 'calendar' ? '▦' : '·'}</span>;
}

function tabTitle(tab: Tab, app: ReturnType<typeof useApp>): string {
  const { t, ws } = app;
  if (tab.kind === 'object' && tab.target) {
    const object = ws?.get(tab.target);
    return object?.title || t.editor.untitled;
  }
  if (tab.kind === 'tag' && tab.target) return `#${tab.target}`;
  if (tab.kind === 'library' && tab.target) {
    return tab.target === 'pinned' ? t.nav.pinned : ws?.typeLabel(tab.target, app.lang) ?? tab.target;
  }
  const byKind: Partial<Record<Tab['kind'], string>> = {
    today: t.nav.home,
    calendar: t.nav.calendar,
    tasks: t.nav.tasks,
    habits: t.nav.habits,
    inbox: t.nav.review,
    sets: t.nav.sets,
    tags: t.nav.tags,
    tag: t.nav.tags,
    graph: t.nav.graph,
    trash: t.nav.trash,
    library: t.nav.libraryAll,
  };
  return byKind[tab.kind] ?? tab.kind;
}

function renderTab(tab: Tab) {
  switch (tab.kind) {
    case 'object':
      return <Editor objectId={tab.target ?? ''} />;
    case 'today':
      return <Today />;
    case 'library':
      return <Library typeId={tab.target} />;
    case 'calendar':
      return <CalendarView />;
    case 'tasks':
      return <TasksView />;
    case 'habits':
      return <HabitsView />;
    case 'inbox':
      return <InboxView />;
    case 'sets':
      return <SetsView setId={tab.target} />;
    case 'tags':
      return <TagsView />;
    case 'tag':
      return <TagPage name={tab.target ?? ''} />;
    case 'graph':
      return <GraphView />;
    case 'trash':
      return <TrashView />;
    default:
      return null;
  }
}

const STANDARD_IDS = [
  'note',
  'journal',
  'project',
  'book',
  'web',
  'person',
  'task',
  'habit',
  'image',
  'audio',
  'pdf',
];

function standardList(ws: ReturnType<typeof useApp>['ws'], lang: 'es' | 'en' = 'es'): Array<{ id: string; label: string }> {
  return STANDARD_IDS.map((id) => ({ id, label: ws?.typeLabel(id, lang) ?? id }));
}
