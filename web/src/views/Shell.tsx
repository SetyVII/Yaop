// The desktop shell of the design: sidebar, tab bar, one or two panes, inspector, status bar.
// It only routes: every behaviour lives in the view or in the workspace.

import { Suspense, lazy, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp, type Tab, type TabKind } from '../state/app';
import { IconButton, Kbd, Orb, SplitButton } from '../components/Primitives';
import { Icon, TypeChip, YaopMark, type IconName } from '../components/Icon';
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
const TypesView = lazy(() => import('./Types').then((m) => ({ default: m.TypesView })));
const Inspector = lazy(() => import('./Inspector').then((m) => ({ default: m.Inspector })));
import { Popover } from '../components/Primitives';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { objectTitle } from '../i18n';

const NAV = [
  { kind: 'today', key: 'home', icon: 'today', hint: 'D' },
  { kind: 'tasks', key: 'tasks', icon: 'tasks', hint: 'T' },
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
  types: 'settings',
};

/** Width at which the sidebar becomes an overlay (`app.css` @media). */
const NARROW = 900;

export function Shell() {
  const app = useApp();
  const { t, ws, tabs, activeTab, splitTab } = app;
  const [newMenu, setNewMenu] = useState<{ x: number; y: number } | null>(null);
  const active = tabs.find((tab) => tab.id === activeTab) ?? tabs[0]!;
  const split = splitTab ? tabs.find((tab) => tab.id === splitTab) : undefined;

  const createObject = async (typeId: string, inNewTab = false) => {
    await app.requestCreate(typeId, { inNewTab });
  };

  // One O(N) pass over the vault whenever workspace version changes (instead of 16 scans per render).
  const stats = useMemo(() => {
    const counts = new Map<string, number>();
    let reviewCount = 0;
    let openTasksCount = 0;
    let trashCount = 0;
    const pinnedList: Array<{ id: string; type_id: string; title: string; updated_at: string }> = [];
    if (ws) {
      for (const object of ws.objects.values()) {
        if (object.trashed_at !== '') {
          trashCount += 1;
          continue;
        }
        if (object.properties['is_template'] === true) continue;
        counts.set(object.type_id, (counts.get(object.type_id) ?? 0) + 1);
        if (object.type_id === 'web' && object.properties['reviewed'] !== true) reviewCount += 1;
        if (
          object.type_id === 'task' &&
          object.properties['status'] !== 'done' &&
          object.properties['status'] !== 'completed'
        ) {
          openTasksCount += 1;
        }
        if (object.properties['pinned'] === true) pinnedList.push(object);
      }
      pinnedList.sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
    }
    return {
      counts,
      reviewCount,
      openTasksCount,
      trashCount,
      setsCount: counts.get('set') ?? 0,
      tagsCount: ws ? ws.tagIndex().size : 0,
      pinned: pinnedList.slice(0, 8),
    };
  }, [ws, app.version]);

  const { reviewCount, openTasksCount, pinned } = stats;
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
      {isView(kind, extra.target) ? <span className="nav-active" aria-hidden="true" /> : null}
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
      <aside
        className="sidebar"
        aria-label={t.nav.navigation}
        onClick={(event) => {
          // On a narrow window the sidebar is an overlay: picking a place closes it.
          if (window.innerWidth <= NARROW && (event.target as HTMLElement).closest('.nav-item')) app.toggleSidebar();
        }}
      >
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
          <div className="sidebar-cta-row">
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
              aria-label={`${t.nav.quickCapture} (Alt+N)`}
              title={`${t.nav.quickCapture} · Alt+N`}
              onClick={() => app.setQuickCapture(true)}
            >
              <Icon name="spark" size={15} />
            </button>
          </div>
          <button
            type="button"
            className="search-field"
            aria-label={`${t.nav.search} (⌘K)`}
            onClick={() => app.setPalette(true)}
          >
            <Icon name="search" size={14} />
            <span>{t.nav.searchPlaceholder}</span>
            <Kbd>⌘K</Kbd>
          </button>
        </div>

        <nav className="sidebar-scroll">
            {NAV.map((item) =>
              navButton(item.kind, t.nav[item.key], item.icon, {
                hint: item.hint,
                ...(item.kind === 'inbox' && reviewCount > 0 ? { count: reviewCount, badge: true } : {}),
                ...(item.kind === 'tasks' && openTasksCount > 0 ? { count: openTasksCount } : {}),
              }),
            )}

            {pinned.length > 0 ? (
              <>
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
                {pinned.map((object) => (
                  <button
                    key={object.id}
                    type="button"
                    className="nav-item nav-object"
                    aria-current={active.kind === 'object' && active.target === object.id ? 'true' : undefined}
                    onClick={() => app.openObject(object.id)}
                  >
                    {active.kind === 'object' && active.target === object.id ? (
                      <span className="nav-active" aria-hidden="true" />
                    ) : null}
                    <TypeChip typeId={object.type_id} size={16} />
                    <span className="nav-label">{objectTitle(object, app.lang, t.editor.untitled)}</span>
                  </button>
                ))}
              </>
            ) : null}

            <div className="nav-heading nav-heading-clickable">
              <button
                type="button"
                className="nav-heading-btn"
                aria-current={isView('library')}
                onClick={() => app.openView('library')}
              >
                <span className="label">{t.nav.allTypes}</span>
              </button>
              <button
                type="button"
                className="nav-heading-action"
                aria-label={t.nav.manageTypes}
                title={t.nav.manageTypes}
                onClick={() => app.openView('types')}
              >
                <Icon name="plus" size={13} />
              </button>
            </div>
            {allTypesList(ws, app.lang)
              .filter(({ id }) => id !== 'task' && id !== 'habit' && id !== 'journal')
              .map(({ id, label }) => {
                const count = stats.counts.get(id) ?? 0;
                if (count === 0 && !['note', 'project', 'book', 'web', 'person'].includes(id)) return null;
                return (
                  <button
                    key={id}
                    type="button"
                    className="nav-item nav-type-item"
                    aria-current={isView('library', id)}
                    onClick={() => app.openView('library', id)}
                  >
                    {isView('library', id) ? <span className="nav-active" aria-hidden="true" /> : null}
                    <TypeChip typeId={id} size={18} />
                    <span className="nav-label">{label}</span>
                    <span className="count is-always">{count}</span>
                  </button>
                );
              })}
            <button
              type="button"
              className="nav-item nav-type-item"
              aria-current={isView('tags')}
              onClick={() => app.openView('tags')}
            >
              {isView('tags') ? <span className="nav-active" aria-hidden="true" /> : null}
              <TypeChip typeId="tag" size={18} />
              <span className="nav-label">{t.nav.tags}</span>
              <span className="count is-always">{stats.tagsCount}</span>
            </button>
            <button
              type="button"
              className="nav-item nav-type-item"
              aria-current={isView('sets')}
              onClick={() => app.openView('sets')}
            >
              {isView('sets') ? <span className="nav-active" aria-hidden="true" /> : null}
              <TypeChip typeId="set" size={18} />
              <span className="nav-label">{t.nav.sets}</span>
              <span className="count is-always">{stats.setsCount}</span>
            </button>
          </nav>

        <div className="sidebar-foot">
          <div className="sidebar-foot-row">
            <button
              type="button"
              className="e2ee-pill"
              data-state={app.syncing ? 'syncing' : app.pending > 0 ? 'pending' : 'ok'}
              title={`${t.app.vaultEncrypted} · XChaCha20-Poly1305 — ${t.nav.sync}`}
              onClick={() => void app.syncNow()}
            >
              {app.syncing ? (
                <Icon name="sync" size={11} className="spin" />
              ) : (
                <Orb kind="journal" size={8} live={false} />
              )}
              <span>
                {t.app.e2ee} · {app.pending > 0 ? t.app.pending(app.pending) : t.app.synced}
              </span>
            </button>
            <span className="spacer" />
            <IconButton
              label={t.nav.graph}
              onClick={() => app.openView('graph')}
              className={active.kind === 'graph' ? 'is-on' : undefined}
            >
              <Icon name="graph" size={15} />
            </IconButton>
            <IconButton
              label={stats.trashCount > 0 ? `${t.nav.trash} (${stats.trashCount})` : t.nav.trash}
              onClick={() => app.openView('trash')}
              className={active.kind === 'trash' ? 'is-on' : undefined}
            >
              <Icon name="trash" size={15} />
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
            <IconButton label={t.nav.settings} onClick={() => app.setSettings(true)}>
              <Icon name="settings" size={15} />
            </IconButton>
          </div>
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
            <IconButton label={t.nav.back} onClick={app.goBack} disabled={!app.canGoBack}>
              <Icon name="back" />
            </IconButton>
            <IconButton label={t.nav.forward} onClick={app.goForward} disabled={!app.canGoForward}>
              <Icon name="forward" />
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
                {tab.id === activeTab ? <span className="tab-active" aria-hidden="true" /> : null}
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
              </div>
            ))}
            <button
              type="button"
              className="tab-new"
              aria-label={t.nav.newHint}
              title={t.nav.newHint}
              onClick={() => void createObject('note', true)}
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
              <ErrorBoundary lang={app.lang}>
                <Suspense fallback={<PaneLoading />}>{renderTab(active)}</Suspense>
              </ErrorBoundary>
            </div>
          </div>
          {split ? (
            <div className="pane pane-split">
              <div className="pane-split-bar">
                <span className="pane-split-title">{tabTitle(split, app)}</span>
                <IconButton label={t.actions.close} onClick={() => app.setSplitTab(null)}>
                  <Icon name="close" size={13} />
                </IconButton>
              </div>
              <div className="pane-view" key={split.id}>
                <ErrorBoundary lang={app.lang}>
                  <Suspense fallback={<PaneLoading />}>{renderTab(split)}</Suspense>
                </ErrorBoundary>
              </div>
            </div>
          ) : null}
          {app.inspectorOpen ? (
            <button type="button" className="inspector-backdrop" aria-label={t.actions.close} onClick={app.toggleInspector} />
          ) : null}
          {app.inspectorOpen ? (
            <div className="inspector">
              <ErrorBoundary lang={app.lang} key={active.id}>
                <Suspense fallback={null}>
                  <Inspector tab={active} />
                </Suspense>
              </ErrorBoundary>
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
          {allTypesList(ws, app.lang).map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className="menu-item"
              onClick={() => {
                setNewMenu(null);
                void createObject(id);
              }}
            >
              <TypeChip typeId={id} size={20} />
              {label}
            </button>
          ))}
        </Popover>
      ) : null}
    </div>
  );
}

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

function TabIcon({ tab, ws }: { tab: Tab; ws: ReturnType<typeof useApp>['ws'] }) {
  if (tab.kind === 'object' && tab.target) {
    const object = ws?.get(tab.target);
    return <TypeChip typeId={object?.type_id} size={16} />;
  }
  if (tab.kind === 'library' && tab.target && tab.target !== 'pinned') {
    return <TypeChip typeId={tab.target} size={16} />;
  }
  return <Icon name={VIEW_ICON[tab.kind] ?? 'note'} size={14} className="tab-icon" />;
}

function tabTitle(tab: Tab, app: ReturnType<typeof useApp>): string {
  const { t, ws } = app;
  if (tab.kind === 'object' && tab.target) {
    return objectTitle(ws?.get(tab.target), app.lang, t.editor.untitled);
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
    types: t.nav.types,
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
    case 'types':
      return <TypesView initialTypeId={tab.target} />;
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

function allTypesList(
  ws: ReturnType<typeof useApp>['ws'],
  lang: 'es' | 'en' = 'es',
): Array<{ id: string; label: string }> {
  const standard = STANDARD_IDS.map((id) => ({ id, label: ws?.typeLabel(id, lang) ?? id }));
  const custom = (ws?.customTypes() ?? []).map((def) => ({
    id: def.id,
    label: ws?.typeLabel(def.id, lang) ?? def.id,
  }));
  return [...standard, ...custom];
}
