// App session and UI state. One provider owns the vault handle, the theme, the language and the
// open tabs; components read it through `useApp()`.
//
// The Vault Key only lives in `Workspace.session`: it is never written to localStorage,
// sessionStorage or IndexedDB, and locking zeroes it (product §18).

import { browserName } from '../views/loginflow';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { VaultDb, databaseName, deleteDatabase } from '../core/storage/vaultdb';
import {
  deleteAccountByVaultId,
  listAccounts,
  loginWithPassword,
  saveAccount,
  wrapVaultKey,
  type AccountSummary,
} from '../core/storage/keystore';
import { forgetDeviceVault, loadDeviceVault, saveDeviceVault } from '../core/storage/devicekey';
import { openVault, vaultFromPhrase, vaultPhrase, vaultIdOf, type VaultSession } from '../core/vault';
import { Workspace, readDayStartsAtHour, writeDayStartsAtHour } from './workspace';
import { connectServer, describeSyncError, loadSyncSettings, syncWorkspace } from './sync';
import { takeSetupTokenFromLocation } from '../core/sync/setuplink';
import { I18nProvider, objectTitle, translator, type Lang } from '../i18n';
import type { Shape } from '../i18n';
import { es } from '../i18n/es';
import { forgetAssets, uploadPendingAssets } from './assets';
import { resetLinkPreviewState } from './linkpreview';
import { retargetTabs } from './tabs';
import type { WireObject } from '../core/model/wireobject';

export type SpecialCreateType = 'image' | 'web' | 'audio' | 'pdf';

const SPECIAL_TYPES = new Set<string>(['image', 'web', 'audio', 'pdf']);

export interface CreateModalState {
  typeId: SpecialCreateType;
  inNewTab?: boolean;
  initialUrl?: string;
  onCreated?: (object: WireObject) => void;
}

export type Theme = 'light' | 'dark';
export type AppStatus = 'loading' | 'onboarding' | 'locked' | 'ready';

export type TabKind =
  | 'object'
  | 'today'
  | 'calendar'
  | 'tasks'
  | 'habits'
  | 'inbox'
  | 'sets'
  | 'tags'
  | 'tag'
  | 'graph'
  | 'trash'
  | 'library'
  | 'types';

export interface Tab {
  id: string;
  kind: TabKind;
  /** Object id, type id or tag name depending on kind. */
  target?: string;
  title?: string;
}

export interface AppApi {
  status: AppStatus;
  ws: Workspace | null;
  version: number;
  theme: Theme;
  lang: Lang;
  t: Shape<typeof es>;
  tabs: Tab[];
  activeTab: string;
  splitTab: string | null;
  sidebarOpen: boolean;
  inspectorOpen: boolean;
  paletteOpen: boolean;
  quickCaptureOpen: boolean;
  settingsOpen: boolean;
  settingsSection: string;
  createModal: CreateModalState | null;
  closeCreateModal: () => void;
  peek: { ids: string[]; index: number } | null;
  openPeek: (ids: string[], index: number) => void;
  closePeek: () => void;
  stepPeek: (delta: -1 | 1) => void;
  requestCreate: (
    typeId: string,
    options?: {
      inNewTab?: boolean;
      title?: string;
      initialUrl?: string;
      onCreated?: (object: WireObject) => void;
    },
  ) => Promise<WireObject | null>;
  /** Auto-lock timeout in minutes; 0 disables it. */
  autoLock: number;
  /** Hour (0–12) at which a new journal day starts (`docs/product.md` §20). */
  dayStartsAt: number;
  setDayStartsAt: (hour: number) => void;
  openTab: (tab: Tab) => void;
  /** Shows `tab` in the active tab's place (another day of the daily note), or focuses it. */
  navigateTab: (tab: Tab) => void;
  openObject: (id: string, split?: boolean) => void;
  openView: (kind: TabKind, target?: string) => void;
  closeTab: (id: string) => void;
  setActiveTab: (id: string) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  goBack: () => void;
  goForward: () => void;
  setSplitTab: (id: string | null) => void;
  toggleSidebar: () => void;
  toggleInspector: () => void;
  setPalette: (open: boolean) => void;
  setQuickCapture: (open: boolean) => void;
  setSettings: (open: boolean, section?: string) => void;
  setTheme: (theme: Theme) => void;
  setLang: (lang: Lang) => void;
  setAutoLock: (minutes: number) => void;
  toast: (message: string) => void;
  toastMessage: string;
  lock: () => void;
  accounts: AccountSummary[];
  username: string;
  login: (username: string, password: string) => Promise<void>;
  /** Opens `vk` and keeps it on this browser: with a password when given, else device-held. */
  registerVault: (vk: Uint8Array, username?: string, password?: string) => Promise<void>;
  /** True when this browser holds the VK itself (no password): the lock screen only reopens. */
  deviceHeld: boolean;
  /** Master token from start.sh's `#setup=` link ('' when the app was not opened from it). */
  setupToken: string;
  openDeviceVault: () => Promise<void>;
  recoverWithPhrase: (phrase: string, username: string, password: string) => Promise<void>;
  updateCredentials: (username: string, password: string) => Promise<void>;
  openOnboarding: () => void;
  openLogin: () => void;
  forgetVault: (vaultId: string) => Promise<void>;
  createVault: (name: string) => Promise<string>;
  restoreVault: (phrase: string) => Promise<void>;
  unlock: (phrase: string) => Promise<void>;
  syncNow: () => Promise<void>;
  syncing: boolean;
  pending: number;
}

const AppContext = createContext<AppApi | null>(null);

export function useApp(): AppApi {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp outside AppProvider');
  return value;
}

export function useWorkspace(): Workspace {
  const { ws } = useApp();
  if (!ws) throw new Error('workspace not ready');
  return ws;
}

const THEME_KEY = 'yaop.theme';
const LANG_KEY = 'yaop.lang';
const LOCK_KEY = 'yaop.autolock';
const VAULT_KEY = 'yaop.hasVault';
const INSPECTOR_KEY = 'yaop.inspector';

function readPref<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(key) as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: the pref just does not persist */
  }
}

const VIEW_TITLES: Record<string, string> = {
  today: 'nav.home',
  calendar: 'nav.calendar',
  tasks: 'nav.tasks',
  habits: 'nav.habits',
  inbox: 'nav.review',
  sets: 'nav.sets',
  tags: 'nav.tags',
  graph: 'nav.graph',
  trash: 'nav.trash',
  library: 'nav.library',
  types: 'nav.types',
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AppStatus>('loading');
  const [ws, setWs] = useState<Workspace | null>(null);
  const [version, setVersion] = useState(0);
  const [theme, setThemeState] = useState<Theme>(() => readPref<Theme>(THEME_KEY, 'light'));
  const [lang, setLangState] = useState<Lang>(() => readPref<Lang>(LANG_KEY, browserLang()));
  const [autoLock, setAutoLockState] = useState<number>(() => Number(readPref(LOCK_KEY, '15')) || 0);
  const [dayStartsAt, setDayStartsAtState] = useState<number>(() => readDayStartsAtHour());
  const setDayStartsAt = useCallback(
    (hour: number) => {
      const clamped = Math.max(0, Math.min(6, Math.trunc(hour)));
      writeDayStartsAtHour(clamped);
      setDayStartsAtState(clamped);
      if (ws) void ws.setDayStartsAt(clamped);
    },
    [ws],
  );

  // Keep `dayStartsAt` synced whenever the encrypted vault settings object changes (boot or remote sync).
  useEffect(() => {
    if (!ws) return;
    const synced = ws.getDayStartsAt();
    setDayStartsAtState((prev) => (prev === synced ? prev : synced));
    writeDayStartsAtHour(synced);
  }, [ws, version]);
  const [tabs, setTabs] = useState<Tab[]>([{ id: 'today', kind: 'today' }]);
  const [activeTab, setActiveTabRaw] = useState('today');
  const [history, setHistory] = useState<{ stack: Tab[]; index: number }>({
    stack: [{ id: 'today', kind: 'today' }],
    index: 0,
  });
  const [splitTab, setSplitTab] = useState<string | null>(null);

  const pushHistory = useCallback((tab: Tab) => {
    setHistory((prev) => {
      if (prev.stack[prev.index]?.id === tab.id) return prev;
      const nextStack = [...prev.stack.slice(0, prev.index + 1), tab].slice(-40);
      return { stack: nextStack, index: nextStack.length - 1 };
    });
  }, []);

  const setActiveTab = useCallback(
    (id: string) => {
      setActiveTabRaw(id);
      setTabs((current) => {
        const found = current.find((item) => item.id === id);
        if (found) pushHistory(found);
        return current;
      });
    },
    [pushHistory],
  );

  const canGoBack = history.index > 0;
  const canGoForward = history.index < history.stack.length - 1;

  const restoreHistoryTab = useCallback((target: Tab) => {
    setTabs((current) => {
      if (current.some((item) => item.id === target.id)) return current;
      return retargetTabs(current, activeTab, target);
    });
    setActiveTabRaw(target.id);
  }, [activeTab]);

  const goBack = useCallback(() => {
    setHistory((prev) => {
      if (prev.index <= 0) return prev;
      const nextIdx = prev.index - 1;
      const target = prev.stack[nextIdx];
      if (target) restoreHistoryTab(target);
      return { ...prev, index: nextIdx };
    });
  }, [restoreHistoryTab]);

  const goForward = useCallback(() => {
    setHistory((prev) => {
      if (prev.index >= prev.stack.length - 1) return prev;
      const nextIdx = prev.index + 1;
      const target = prev.stack[nextIdx];
      if (target) restoreHistoryTab(target);
      return { ...prev, index: nextIdx };
    });
  }, [restoreHistoryTab]);
  // Narrow windows start with the chrome out of the way; both panes stay one click away.
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 900);
  // The side pane starts closed so every view opens full width; once toggled, the choice is kept
  // (only on windows wide enough to show it beside the page).
  const [inspectorOpen, setInspectorOpen] = useState(
    () => window.innerWidth >= 1100 && readPref<'open' | 'closed'>(INSPECTOR_KEY, 'closed') === 'open',
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState('account');
  const [createModal, setCreateModal] = useState<CreateModalState | null>(null);
  const [peek, setPeek] = useState<{ ids: string[]; index: number } | null>(null);
  const [toastMessage, setToastMessage] = useState('');
  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [username, setUsername] = useState('');
  const [deviceHeld, setDeviceHeld] = useState(false);
  const [setupToken, setSetupToken] = useState(takeSetupTokenFromLocation);
  const setupUsed = useRef(false);
  // Pasting the link into a tab already on this page only changes the fragment (no reload).
  useEffect(() => {
    const onHash = () => {
      const token = takeSetupTokenFromLocation();
      if (token === '') return;
      setupUsed.current = false;
      setSetupToken(token);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const toastTimer = useRef<number | null>(null);
  const lockTimer = useRef<number | null>(null);

  const t = useMemo(() => translator(lang), [lang]);

  useEffect(() => {
    document.documentElement.dataset['theme'] = theme;
    writePref(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
    writePref(LANG_KEY, lang);
  }, [lang]);

  useEffect(() => {
    writePref(LOCK_KEY, String(autoLock));
  }, [autoLock]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let hasVault = false;
      try {
        hasVault = localStorage.getItem(VAULT_KEY) === '1';
      } catch {
        hasVault = false;
      }
      let known: AccountSummary[] = [];
      try {
        known = await listAccounts();
      } catch {
        known = [];
      }
      let held: Uint8Array | null = null;
      try {
        held = await loadDeviceVault();
      } catch {
        held = null;
      }
      if (cancelled) {
        held?.fill(0);
        return;
      }
      setAccounts(known);
      if (held) {
        // No password on this browser: open straight into the vault (product §15.2).
        setDeviceHeld(true);
        try {
          await bootRef.current(await openVault(held));
          return;
        } catch {
          setStatus('locked');
          return;
        } finally {
          held.fill(0);
        }
      }
      setStatus(known.length > 0 || hasVault ? 'locked' : 'onboarding');
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Re-render on every workspace change (save, merge, sync).
  useEffect(() => {
    if (!ws) return;
    return ws.subscribe(() => setVersion((value) => value + 1));
  }, [ws]);

  const toast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMessage(''), 2600);
  }, []);

  // Client-side E2EE reminder notifications (Capacities Release 73/74 parity):
  // checks timed due_date values locally every 30s without exposing dates to the blind server.
  const firedReminders = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!ws || status !== 'ready') return;
    const check = () => {
      const now = Date.now();
      for (const obj of ws.all()) {
        if (obj.trashed_at !== '' || obj.properties['is_template'] === true) continue;
        if (obj.properties['status'] === 'done' || obj.properties['completed'] === true) continue;
        const raw = obj.properties['due_date'] ?? obj.properties['reminder_at'];
        if (typeof raw !== 'string' || !/[T ]\d{2}:\d{2}/.test(raw)) continue;
        const ts = Date.parse(raw.replace(' ', 'T'));
        if (Number.isNaN(ts)) continue;
        const diff = now - ts;
        if (diff >= 0 && diff < 120_000) {
          const key = `${obj.id}:${raw}`;
          if (firedReminders.current.has(key)) continue;
          firedReminders.current.add(key);
          const label = objectTitle(obj, lang, t.calendar.reminder);
          toast(`🔔 ${label}`);
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try {
              new Notification(`${t.calendar.reminder} · YAOP`, { body: label });
            } catch {
              /* ignore */
            }
          }
        }
      }
    };
    check();
    const id = window.setInterval(check, 30_000);
    return () => window.clearInterval(id);
  }, [ws, status, lang, t, toast]);

  const refreshPending = useCallback(async () => {
    if (!ws) return;
    setPending(await ws.outboxCount());
  }, [ws]);

  useEffect(() => {
    void refreshPending();
  }, [refreshPending, version]);

  const boot = useCallback(async (session: VaultSession): Promise<Workspace> => {
    const db = await VaultDb.open(vaultIdOf(session));
    const workspace = await Workspace.open({ session, db });
    setWs(workspace);
    setStatus('ready');
    setTabs([{ id: 'today', kind: 'today' }]);
    setActiveTab('today');
    try {
      localStorage.setItem(VAULT_KEY, '1');
    } catch {
      /* ignore */
    }
    setPending(await workspace.outboxCount());
    return workspace;
  }, []);
  const bootRef = useRef(boot);
  bootRef.current = boot;

  const openDeviceVault = useCallback(async () => {
    const vk = await loadDeviceVault();
    if (!vk) throw new Error('no vault on this browser');
    try {
      await boot(await openVault(vk));
    } finally {
      vk.fill(0);
    }
  }, [boot]);

  const createVault = useCallback(
    async (name: string) => {
      const session = await openVault(newKey());
      const workspace = await boot(session);
      await workspace.setMeta('vault_name', name);
      return vaultPhrase(session.vk);
    },
    [boot],
  );

  const restoreVault = useCallback(
    async (phrase: string) => {
      const vk = await vaultFromPhrase(phrase);
      await boot(await openVault(vk));
    },
    [boot],
  );

  const unlock = useCallback(
    async (phrase: string) => {
      const vk = await vaultFromPhrase(phrase);
      await boot(await openVault(vk));
    },
    [boot],
  );

  const login = useCallback(
    async (user: string, password: string) => {
      const { vk, account } = await loginWithPassword(user, password);
      try {
        const session = await openVault(vk);
        setUsername(account.displayName);
        await boot(session);
      } finally {
        vk.fill(0);
      }
    },
    [boot],
  );

  const registerVault = useCallback(
    async (vk: Uint8Array, user = '', password = '') => {
      const session = await openVault(vk);
      const vaultId = vaultIdOf(session);
      if (password === '') {
        await saveDeviceVault(session.vk, vaultId);
        setDeviceHeld(true);
      } else {
        const wrapped = await wrapVaultKey(session.vk, user, password, vaultId);
        await saveAccount(wrapped);
        await forgetDeviceVault(vaultId);
        setDeviceHeld(false);
        setAccounts(await listAccounts());
        setUsername(wrapped.displayName);
      }
      await boot(session);
    },
    [boot],
  );

  const recoverWithPhrase = useCallback(
    async (phrase: string, user: string, password: string) => {
      const vk = await vaultFromPhrase(phrase);
      try {
        await registerVault(vk, user, password);
      } finally {
        vk.fill(0);
      }
    },
    [registerVault],
  );

  const updateCredentials = useCallback(
    async (user: string, password: string) => {
      if (!ws) throw new Error('workspace not ready');
      const vaultId = vaultIdOf(ws.session);
      const wrapped = await wrapVaultKey(ws.session.vk, user, password, vaultId);
      await saveAccount(wrapped);
      // A password now guards this browser: the device-held copy would bypass it.
      await forgetDeviceVault(vaultId);
      setDeviceHeld(false);
      const known = await listAccounts();
      setAccounts(known);
      setUsername(wrapped.displayName);
    },
    [ws],
  );

  const lock = useCallback(() => {
    if (ws) {
      ws.lock();
      setWs(null);
    }
    forgetAssets();
    resetLinkPreviewState();
    setUsername('');
    setStatus('locked');
    setTabs([{ id: 'today', kind: 'today' }]);
    setActiveTab('today');
    setSplitTab(null);
  }, [ws]);

  const openOnboarding = useCallback(() => {
    setStatus('onboarding');
  }, []);

  const openLogin = useCallback(() => {
    setStatus('locked');
  }, []);

  const forgetVault = useCallback(
    async (vaultId: string) => {
      lock();
      try {
        await deleteDatabase(vaultId);
      } catch {
        /* ignore */
      }
      try {
        await deleteAccountByVaultId(vaultId);
      } catch {
        /* ignore */
      }
      try {
        await forgetDeviceVault(vaultId);
      } catch {
        /* ignore */
      }
      setDeviceHeld(false);
      let remaining: AccountSummary[] = [];
      try {
        remaining = await listAccounts();
      } catch {
        remaining = [];
      }
      setAccounts(remaining);
      if (remaining.length === 0) {
        try {
          localStorage.removeItem(VAULT_KEY);
        } catch {
          /* ignore */
        }
        setStatus('onboarding');
      }
    },
    [lock],
  );

  // Idle lock: any interaction resets the timer (product §18).
  useEffect(() => {
    // Idle lock guards a password; a device-held vault would just reopen with one click.
    if (status !== 'ready' || autoLock <= 0 || deviceHeld) return;
    const reset = () => {
      if (lockTimer.current) window.clearTimeout(lockTimer.current);
      lockTimer.current = window.setTimeout(() => lock(), autoLock * 60_000);
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'focus'] as const;
    for (const event of events) window.addEventListener(event, reset, { passive: true });
    reset();
    return () => {
      for (const event of events) window.removeEventListener(event, reset);
      if (lockTimer.current) window.clearTimeout(lockTimer.current);
    };
  }, [authLockKey(status, autoLock), deviceHeld, lock]);

  const openTab = useCallback(
    (tab: Tab) => {
      setTabs((current) => (current.some((item) => item.id === tab.id) ? current : [...current, tab]));
      setActiveTabRaw(tab.id);
      pushHistory(tab);
    },
    [pushHistory],
  );

  const navigateTab = useCallback(
    (tab: Tab) => {
      setTabs((current) => retargetTabs(current, activeTab, tab));
      if (splitTab === activeTab) setSplitTab(tab.id);
      setActiveTabRaw(tab.id);
      pushHistory(tab);
    },
    [activeTab, splitTab, pushHistory],
  );

  const openObject = useCallback(
    (id: string, split = false) => {
      const tab: Tab = { id: `object:${id}`, kind: 'object', target: id };
      if (split) {
        setTabs((current) => (current.some((item) => item.id === tab.id) ? current : [...current, tab]));
        setSplitTab(tab.id);
        return;
      }
      navigateTab(tab);
    },
    [navigateTab],
  );

  const openView = useCallback(
    (kind: TabKind, target?: string) => {
      const id = target ? `${kind}:${target}` : kind;
      navigateTab({ id, kind, target });
    },
    [navigateTab],
  );

  const closeTab = useCallback(
    (id: string) => {
      setTabs((current) => {
        const next = current.filter((tab) => tab.id !== id);
        const safe = next.length > 0 ? next : [{ id: 'today', kind: 'today' as TabKind }];
        if (activeTab === id) setActiveTab(safe[safe.length - 1]!.id);
        if (splitTab === id) setSplitTab(null);
        return safe;
      });
    },
    [activeTab, splitTab],
  );

  const syncNow = useCallback(async () => {
    if (!ws) return;
    setSyncing(true);
    try {
      const settings = await loadSyncSettings(ws);
      // Offline is the normal state of a local-first vault: it is not an error to report.
      if (settings.url === '') return;
      const round = await syncWorkspace(ws);
      // Media sealed while offline (or before a server existed) goes up once there is one.
      await uploadPendingAssets(ws);
      if (round) toast(`${t.toast.synced} · ${round.pulled}↓ ${round.pushed}↑`);
    } catch (error) {
      toast(describeSyncError(error, t));
    } finally {
      setSyncing(false);
      setPending(await ws.outboxCount());
    }
  }, [ws, t, toast]);

  // start.sh's `#setup=` link opened on a browser that already holds a vault: connect it to the
  // server that serves this page, unless it already has a server. Onboarding handles the link
  // itself when the vault is created there, so that path never reaches this effect.
  useEffect(() => {
    if (status === 'onboarding') setupUsed.current = true;
    if (!ws || status !== 'ready' || setupToken === '' || setupUsed.current) return;
    setupUsed.current = true;
    void (async () => {
      try {
        if ((await loadSyncSettings(ws)).url !== '') return;
        await connectServer(ws, window.location.origin, setupToken, browserName());
        await syncNow();
      } catch (error) {
        toast(describeSyncError(error, t));
      }
    })();
  }, [ws, status, setupToken, syncNow, t, toast]);

  // One sync round on unlock and then every two minutes; offline is a normal state.
  useEffect(() => {
    if (!ws) return;
    let cancelled = false;
    const run = async () => {
      if (cancelled) return;
      try {
        await syncNow();
      } catch {
        /* already toasted */
      }
    };
    void run();
    const interval = window.setInterval(run, 120_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [ws, syncNow]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        setQuickCaptureOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Non-secret session cookie so the YAOP browser extension can detect an active web session.
  useEffect(() => {
    try {
      if (status === 'ready' && username !== '') {
        document.cookie = `yaop_web_session=${encodeURIComponent(username)}; path=/; SameSite=Lax`;
      } else {
        document.cookie = 'yaop_web_session=; path=/; Max-Age=0; SameSite=Lax';
      }
    } catch {
      /* ignore */
    }
  }, [status, username]);

  // Extension bridge (same-window postMessage injected by the browser extension).
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const msg = event.data as Record<string, unknown> | null;
      if (!msg || typeof msg !== 'object') return;
      const replyId = typeof msg['id'] === 'string' ? msg['id'] : '';

      if (msg['type'] === 'yaop-ext-ping') {
        window.postMessage(
          {
            type: 'yaop-ext-pong',
            id: replyId,
            signedIn: status === 'ready' && ws !== null,
            locked: status === 'locked',
            username,
          },
          '*',
        );
        return;
      }

      if (msg['type'] === 'yaop-ext-login') {
        const u = typeof msg['username'] === 'string' ? msg['username'] : '';
        const p = typeof msg['password'] === 'string' ? msg['password'] : '';
        void login(u, p)
          .then(() => {
            window.postMessage({ type: 'yaop-ext-login-result', id: replyId, ok: true, username: u.trim() }, '*');
          })
          .catch(() => {
            window.postMessage({ type: 'yaop-ext-login-result', id: replyId, ok: false, error: 'invalid_credentials' }, '*');
          });
        return;
      }

      if (msg['type'] === 'yaop-ext-capture') {
        if (!ws || status !== 'ready') {
          window.postMessage({ type: 'yaop-ext-capture-result', id: replyId, ok: false, error: 'locked' }, '*');
          return;
        }
        const kind = msg['kind'] === 'note' ? 'note' : 'web';
        const payload = (msg['payload'] as Record<string, unknown> | undefined) ?? {};
        const title = typeof payload['title'] === 'string' ? payload['title'] : '';
        const url = typeof payload['url'] === 'string' ? payload['url'] : typeof payload['source_url'] === 'string' ? payload['source_url'] : '';
        const text =
          typeof payload['text'] === 'string'
            ? payload['text']
            : typeof payload['note'] === 'string'
              ? payload['note']
              : typeof payload['highlight'] === 'string'
                ? payload['highlight']
                : typeof payload['description'] === 'string'
                  ? payload['description']
                  : '';
        const tags = Array.isArray(payload['tags']) ? payload['tags'].filter((v): v is string => typeof v === 'string') : [];
        void (async () => {
          const created = await ws.create({
            typeId: kind,
            title: title || url,
            properties: {
              ...(url ? { url } : {}),
              ...(tags.length > 0 ? { tags } : {}),
              ...(kind === 'web' ? { reviewed: Boolean(payload['reviewed']) } : {}),
              ...(text && kind === 'web' ? { description: text } : {}),
              ...(text
                ? {
                    blocks: [
                      {
                        id: crypto.randomUUID(),
                        type: 'paragraph',
                        indent: 0,
                        runs: [{ kind: 'text', text, marks: [] }],
                      },
                    ],
                  }
                : {}),
            },
          });
          window.postMessage({ type: 'yaop-ext-capture-result', id: replyId, ok: true, objectId: created.id }, '*');
        })().catch(() => {
          window.postMessage({ type: 'yaop-ext-capture-result', id: replyId, ok: false, error: 'save_failed' }, '*');
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [status, ws, username, login]);

  // Warn before closing the tab: the VK dies with the document (product §18).
  useEffect(() => {
    if (status !== 'ready') return;
    const onUnload = () => {
      try {
        document.cookie = 'yaop_web_session=; path=/; Max-Age=0; SameSite=Lax';
      } catch {
        /* ignore */
      }
      ws?.lock();
    };
    window.addEventListener('pagehide', onUnload);
    return () => window.removeEventListener('pagehide', onUnload);
  }, [status, ws]);

  const closeCreateModal = useCallback(() => setCreateModal(null), []);

  const requestCreate = useCallback(
    async (
      typeId: string,
      options?: {
        inNewTab?: boolean;
        title?: string;
        initialUrl?: string;
        onCreated?: (object: WireObject) => void;
      },
    ): Promise<WireObject | null> => {
      if (!ws) return null;
      if (SPECIAL_TYPES.has(typeId)) {
        setCreateModal({
          typeId: typeId as SpecialCreateType,
          inNewTab: options?.inNewTab,
          initialUrl: options?.initialUrl,
          onCreated: options?.onCreated,
        });
        return null;
      }
      const created = await ws.create({ typeId, title: options?.title });
      if (options?.onCreated) {
        options.onCreated(created);
      } else if (options?.inNewTab) {
        openTab({ id: `object:${created.id}`, kind: 'object', target: created.id });
      } else {
        openObject(created.id);
      }
      return created;
    },
    [ws, openTab, openObject],
  );

  const openPeek = useCallback((ids: string[], index: number) => {
    if (ids.length === 0) return;
    setPeek({ ids, index: Math.max(0, Math.min(index, ids.length - 1)) });
  }, []);

  const closePeek = useCallback(() => setPeek(null), []);

  const stepPeek = useCallback((delta: -1 | 1) => {
    setPeek((prev) => {
      if (!prev) return null;
      const next = prev.index + delta;
      if (next < 0 || next >= prev.ids.length) return prev;
      return { ...prev, index: next };
    });
  }, []);

  const api: AppApi = {
    status,
    ws,
    version,
    theme,
    lang,
    t,
    tabs,
    activeTab,
    splitTab,
    sidebarOpen,
    inspectorOpen,
    paletteOpen,
    quickCaptureOpen,
    settingsOpen,
    settingsSection,
    createModal,
    closeCreateModal,
    peek,
    openPeek,
    closePeek,
    stepPeek,
    requestCreate,
    autoLock,
    dayStartsAt,
    setDayStartsAt,
    openTab,
    navigateTab,
    openObject,
    openView,
    closeTab,
    setActiveTab,
    canGoBack,
    canGoForward,
    goBack,
    goForward,
    setSplitTab,
    toggleSidebar: () => setSidebarOpen((open) => !open),
    toggleInspector: () =>
      setInspectorOpen((open) => {
        writePref(INSPECTOR_KEY, open ? 'closed' : 'open');
        return !open;
      }),
    setPalette: setPaletteOpen,
    setQuickCapture: setQuickCaptureOpen,
    setSettings: (open, section) => {
      setSettingsOpen(open);
      if (section) setSettingsSection(section);
    },
    setTheme: setThemeState,
    setLang: setLangState,
    setAutoLock: setAutoLockState,
    toast,
    toastMessage,
    lock,
    accounts,
    username,
    login,
    registerVault,
    deviceHeld,
    setupToken,
    openDeviceVault,
    recoverWithPhrase,
    updateCredentials,
    openOnboarding,
    openLogin,
    forgetVault,
    createVault,
    restoreVault,
    unlock,
    syncNow,
    syncing,
    pending,
  };

  return (
    <AppContext.Provider value={api}>
      <I18nProvider lang={lang}>{children}</I18nProvider>
    </AppContext.Provider>
  );
}

/** First visit: the browser's language when we have it, English otherwise. */
function browserLang(): Lang {
  const tags = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]);
  for (const tag of tags) {
    const base = tag.toLowerCase().split('-')[0];
    if (base === 'es' || base === 'en') return base;
  }
  return 'en';
}

function newKey(): Uint8Array {
  const vk = new Uint8Array(32);
  globalThis.crypto.getRandomValues(vk);
  return vk;
}

/** A changing dependency for the idle timer, so changing the timeout re-arms it. */
function authLockKey(status: AppStatus, minutes: number): string {
  return `${status}:${minutes}`;
}

export { databaseName, VIEW_TITLES };
