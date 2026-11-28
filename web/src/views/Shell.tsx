// The desktop shell of the design: sidebar, tab bar, one or two panes, inspector, status bar.
// It only routes: every behaviour lives in the view or in the workspace.

import { Suspense, lazy, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useApp, type Tab, type TabKind } from '../state/app';
import { IconButton, Kbd, Orb, SplitButton, type OrbKind } from '../components/Primitives';
import { Icon, YaopMark, type IconName } from '../components/Icon';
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
  image: 'image',
  pdf: 'pdf',
  set: 'set',
  tag: 'tag',
  canvas: 'canvas',
};

const NAV = [
  { kind: 'today', key: 'home', icon: 'today', hint: 'D' },
  { kind: 'calendar', key: 'calendar', icon: 'calendar', hint: 'C' },
  { kind: 'tasks', key: 'tasks', icon: 'tasks', hint: 'T' },
  { kind: 'habits', key: 'habits', icon: 'habits', hint: 'H' },
  { kind: 'inbox', key: 'review', icon: 'inbox', hint: 'R' },
] as const satisfies ReadonlyArray<{ kind: TabKind; key: string; icon: IconName; hint: string }>;

const VIEW_ICON: Partial<Record<TabKind, IconName>> = {
  today: 'today',
  calendar: 'calendar',
  tasks: 'tasks',
  habits: 'habits',
  inbox: 'inbox',
  sets: 'sets',
  tags: 'tags',
  tag: 'tags',
  graph: 'graph',
  trash: 'trash',
  library: 'library',
};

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
  const pinned = ws ? ws.pinned().slice(0, 8) : [];
  const isView = (kind: TabKind, target?: string) =>
    active.kind === kind && (target === undefined ? !active.target : active.target === target) ? 'true' : undefined;

  const navButton = (
    kind: TabKind,
    label: string,
    icon: IconName,
    extra: { target?: string; count?: number; hint?: string; badge?: boolean } = {},
  ) => (
    <button
      key={`${kind}:${extra.target ?? ''}`}
      type="button"
      className="nav-item"
      aria-current={isView(kind, extra.target)}
      onClick={() => app.openView(kind, extra.target)}
    >
      {isView(kind, extra.target) ? (
        <motion.span layoutId="nav-active" className="nav-active" transition={SPRING} />
      ) : null}
      <Icon name={icon} size={15} className="nav-icon" />
      <span className="nav-label">{label}</span>
      {extra.badge && extra.count ? (
        <span className="badge">{extra.count}</span>
      ) : extra.count !== undefined ? (
        <span className="count">{extra.count}</span>
      ) : extra.hint ? (
        <span className="hint">{extra.hint}</span>
      ) : null}
    </button>
  );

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
            <YaopMark size={22} />
            <span className="vault-name">{t.app.name.toLowerCase()}</span>
            <Icon name="vaultSwitch" size={13} className="caret" />
          </button>
          <div className="spacer" />
          <IconButton label={t.nav.collapse} onClick={app.toggleSidebar}>
            <Icon name="sidebar" size={15} />
          </IconButton>
        </div>

        <div className="sidebar-actions">
          <SplitButton
            label={t.nav.new}
            icon={<Icon name="plus" size={14} />}
            onPrimary={() => void createObject('note')}
            onSecondary={(anchor) => {
              const rect = anchor.getBoundingClientRect();
              setNewMenu({ x: rect.left - 150, y: rect.bottom + 6 });
            }}
            secondaryLabel={t.actions.more}
          />
          <button
            type="button"
            className="round-button"
            aria-label={`${t.nav.search} (⌘K)`}
            title={`${t.nav.search} · ⌘K`}
            onClick={() => app.setPalette(true)}
          >
            <Icon name="search" size={15} />
          </button>
        </div>

        <LayoutGroup id="sidebar">
          <nav className="sidebar-scroll">
            {NAV.map((item) =>
              navButton(item.kind, t.nav[item.key], item.icon, {
                hint: item.hint,
                ...(item.kind === 'inbox' ? { count: reviewCount, badge: true } : {}),
              }),
            )}
            {navButton('library', t.nav.libraryAll, 'library', { hint: 'O' })}

            <div className="nav-heading">
              <span className="label">{t.nav.knowledge}</span>
            </div>
            {navButton('sets', t.nav.sets, 'sets', { count: ws ? ws.ofType('set').length : 0 })}
            {navButton('tags', t.nav.tags, 'tags', { count: ws ? ws.tagIndex().size : 0 })}
            {navButton('graph', t.nav.graph, 'graph')}
            {navButton('trash', t.nav.trash, 'trash', { count: ws ? ws.trashed().length : 0 })}

            <div className="nav-heading">
              <span className="label">{t.nav.pinned}</span>
              <button
                type="button"
                className="nav-heading-action"
                aria-label={t.nav.pinned}
                title={t.nav.pinned}
                onClick={() => app.openView('library', 'pinned')}
              >
                <Icon name="open" size={13} />
              </button>
            </div>
            {pinned.length === 0 ? (
              <p className="nav-empty">{t.nav.pinnedEmpty}</p>
            ) : (
              pinned.map((object) => (
                <button
                  key={object.id}
                  type="button"
                  className="nav-item nav-object"
                  aria-current={active.kind === 'object' && active.target === object.id ? 'true' : undefined}
                  onClick={() => app.openObject(object.id)}
                >
                  {active.kind === 'object' && active.target === object.id ? (
                    <motion.span layoutId="nav-active" className="nav-active" transition={SPRING} />
                  ) : null}
                  <Orb kind={ORB_OF[object.type_id] ?? 'note'} size={10} />
                  <span className="nav-label">{object.title || t.editor.untitled}</span>
                </button>
              ))
            )}

            <div className="nav-heading">
              <span className="label">{t.nav.types}</span>
            </div>
            {standardList(ws, app.lang).map(({ id, label }) => (
              <button
                key={id}
                type="button"
                className="nav-item"
                aria-current={isView('library', id)}
                onClick={() => app.openView('library', id)}
              >
                {isView('library', id) ? (
                  <motion.span layoutId="nav-active" className="nav-active" transition={SPRING} />
                ) : null}
                <TypeChip kind={ORB_OF[id] ?? 'note'} />
                <span className="nav-label">{label}</span>
                <span className="count">{ws ? ws.countOfType(id) : 0}</span>
              </button>
            ))}
          </nav>
        </LayoutGroup>

        <div className="sidebar-foot">
          <span className="foot-orb" title={app.syncing ? t.app.syncing : t.app.synced}>
            <Orb kind="journal" size={10} live={app.syncing} />
          </span>
          <IconButton label={t.nav.settings} onClick={() => app.setSettings(true)}>
            <Icon name="settings" size={15} />
          </IconButton>
          <IconButton
            label={t.nav.theme}
            onClick={() => app.setTheme(app.theme === 'light' ? 'dark' : 'light')}
          >
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={app.theme}
                className="theme-glyph"
                initial={{ rotate: -90, opacity: 0, scale: 0.6 }}
                animate={{ rotate: 0, opacity: 1, scale: 1 }}
                exit={{ rotate: 90, opacity: 0, scale: 0.6 }}
                transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
              >
                <Icon name={app.theme === 'light' ? 'sun' : 'moon'} size={15} />
              </motion.span>
            </AnimatePresence>
          </IconButton>
          <button
            type="button"
            className="e2ee-pill"
            data-state={app.syncing ? 'syncing' : app.pending > 0 ? 'pending' : 'ok'}
            title={`${t.app.vaultEncrypted} · XChaCha20-Poly1305 — ${t.nav.sync}`}
            onClick={() => void app.syncNow()}
          >
            {app.syncing ? <Icon name="sync" size={11} className="spin" /> : null}
            {t.app.e2ee} · {t.app.pending(app.pending)}
          </button>
          <span className="spacer" />
          <IconButton label={t.app.lock} onClick={app.lock}>
            <Icon name="logout" size={15} />
          </IconButton>
        </div>
      </aside>

      <div className="main">
        <div className="tabbar">
          <div className="tabbar-tools">
            {app.sidebarOpen ? null : (
              <IconButton label={t.nav.expand} onClick={app.toggleSidebar}>
                <Icon name="sidebar" />
              </IconButton>
            )}
            <IconButton label={t.nav.back} onClick={() => undefined} disabled>
              <Icon name="back" />
            </IconButton>
            <IconButton label={t.nav.forward} onClick={() => undefined} disabled>
              <Icon name="forward" />
            </IconButton>
          </div>
          <div className="tabs" role="tablist">
            <LayoutGroup id="tabs">
              <AnimatePresence initial={false}>
                {tabs.map((tab) => (
                  <motion.div
                    key={tab.id}
                    layout="position"
                    initial={{ opacity: 0, y: 4, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.12 } }}
                    transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                    role="tab"
                    aria-selected={tab.id === activeTab}
                    className="tab"
                    onClick={() => app.setActiveTab(tab.id)}
                    onAuxClick={(event) => {
                      if (event.button === 1) app.closeTab(tab.id);
                    }}
                  >
                    {tab.id === activeTab ? (
                      <motion.span layoutId="tab-active" className="tab-active" transition={SPRING} />
                    ) : null}
                    <TabIcon tab={tab} ws={ws} />
                    <span className="tab-title">{tabTitle(tab, app)}</span>
                    <button
                      type="button"
                      className="close"
                      aria-label={t.actions.close}
                      onClick={(event) => {
                        event.stopPropagation();
                        app.closeTab(tab.id);
                      }}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </motion.div>
                ))}
              </AnimatePresence>
            </LayoutGroup>
            <button
              type="button"
              className="tab-new"
              aria-label={t.nav.newHint}
              title={t.nav.newHint}
              onClick={() => void createObject('note')}
            >
              <Icon name="plus" size={15} />
            </button>
          </div>
          <div className="tabbar-tools">
            {app.sidebarOpen ? null : (
              <span className="sync-chip" data-state={app.pending > 0 ? 'pending' : 'ok'}>
                <span className="dot" />
                {t.app.e2ee} · {t.app.pending(app.pending)}
              </span>
            )}
            <IconButton
              label={t.nav.splitPane}
              onClick={() => app.setSplitTab(splitTab ? null : activeTab)}
              className={split ? 'is-on' : undefined}
            >
              <Icon name="split" />
            </IconButton>
            <IconButton
              label={t.nav.inspector}
              onClick={app.toggleInspector}
              className={app.inspectorOpen ? 'is-on' : undefined}
            >
              <Icon name="inspector" />
            </IconButton>
            {app.username !== '' ? (
              <button
                type="button"
                className="session-chip"
                title={t.settings.account}
                onClick={() => app.setSettings(true, 'account')}
              >
                <Icon name="person" size={13} />
                <span className="session-user">{app.username}</span>
              </button>
            ) : null}
            <IconButton label={t.app.lock} onClick={app.lock}>
              <Icon name="logout" size={15} />
            </IconButton>
          </div>
        </div>

        <div
          className="workspace"
          data-inspector={app.inspectorOpen ? 'open' : 'closed'}
          data-split={split ? 'true' : 'false'}
        >
          <div className="pane">
            <div className="pane-view" key={active.id}>
              <Suspense fallback={<PaneLoading />}>{renderTab(active)}</Suspense>
            </div>
          </div>
          {split ? (
            <div className="pane pane-split">
              <div className="pane-view" key={split.id}>
                <Suspense fallback={<PaneLoading />}>{renderTab(split)}</Suspense>
              </div>
            </div>
          ) : null}
          {app.inspectorOpen ? (
            <button type="button" className="inspector-backdrop" aria-label={t.actions.close} onClick={app.toggleInspector} />
          ) : null}
          {app.inspectorOpen ? (
            <div className="inspector">
              <Suspense fallback={null}>
                <Inspector tab={active} />
              </Suspense>
            </div>
          ) : null}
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
              <TypeChip kind={ORB_OF[id] ?? 'note'} />
              {label}
            </button>
          ))}
        </Popover>
      ) : null}
    </div>
  );
}

const SPRING = { type: 'spring', stiffness: 520, damping: 42, mass: 0.7 } as const;

function PaneLoading() {
  return (
    <div className="pane-loading" aria-hidden="true">
      <span className="skeleton skeleton-kicker" />
      <span className="skeleton skeleton-title" />
      <span className="skeleton skeleton-line" />
      <span className="skeleton skeleton-line short" />
    </div>
  );
}

/** Sidebar type marker: a tinted rounded square holding the type's colour (design rows 9–12). */
function TypeChip({ kind }: { kind: OrbKind }) {
  return (
    <span className={`type-chip type-chip-${kind}`} aria-hidden="true">
      <span />
    </span>
  );
}

function TabIcon({ tab, ws }: { tab: Tab; ws: ReturnType<typeof useApp>['ws'] }) {
  if (tab.kind === 'object' && tab.target) {
    const object = ws?.get(tab.target);
    return <Orb kind={ORB_OF[object?.type_id ?? 'note'] ?? 'note'} size={10} />;
  }
  if (tab.kind === 'library' && tab.target && tab.target !== 'pinned') {
    return <Orb kind={ORB_OF[tab.target] ?? 'note'} size={10} />;
  }
  return <Icon name={VIEW_ICON[tab.kind] ?? 'note'} size={14} className="tab-icon" />;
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
