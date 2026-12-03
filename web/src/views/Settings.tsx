// Settings modal (docs/web-plan.md Fase 4 §5, screens 17 · 20 · 36): one search box over four
// sections — vault and account, general, space (types) and integrations.
//
// Everything reads and writes through `useApp()`/`useWorkspace()`: the sync transport is
// `core/sync/client.ts`, the pairing is `views/pairingflow.ts`, the backup container is
// `core/backup/yaop.ts`. This file is the only view that owns a `Workspace` while onboarding is
// gone, so it is also where the queued server token and vault name are flushed.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../state/app';
import { Modal, Pill, Segmented } from '../components/Primitives';
import { Icon, type IconName } from '../components/Icon';
import { PROTOCOL_VERSION } from '../core/sync/client';
import { loadSyncSettings, saveSyncSettings, type SyncSettings } from '../state/sync';
import { readWireObject, wireObjectJson } from '../core/model/wireobject';
import { merge } from '../core/merge/merge';
import {
  STANDARD_PALETTE,
  emptyTypeDef,
  paletteName,
  propertyLabel,
  readTypeDef,
  typeLabel,
  type PropertyDef,
  type PropertyKind,
  type PropertyOption,
  type TypeDef,
} from '../core/model/typedef';
import type { Json, JsonObject } from '../core/model/wire';
import { vaultIdOf, vaultPhrase } from '../core/vault';
import { MIN_PASSWORD_LENGTH } from '../core/storage/keystore';
import {
  RECORD_OBJECT,
  RECORD_TYPE,
  readBackup,
  writeBackup,
  type BackupRecord,
} from '../core/backup/yaop';
import type { Workspace } from '../state/workspace';
import type { Lang } from '../i18n';
import {
  PairingFlowError,
  awaitPeer,
  createPairing,
  flushSetup,
  isAbort,
  listDevices,
  sendVaultKey,
  takeSetup,
  type DeviceInfo,
  type PairingOffer,
  type PairingPeer,
} from './pairingflow';
import { ServerAccountRow } from './ServerAccountRow';
import './settings.css';

type SectionId = 'account' | 'general' | 'space' | 'integrations';

const SECTIONS: SectionId[] = ['account', 'general', 'space', 'integrations'];
const PROPERTY_KINDS: PropertyKind[] = [
  'text',
  'number',
  'date',
  'select',
  'multi_select',
  'checkbox',
  'url',
  'object',
  'media',
];
const AUTO_LOCK_MINUTES = [0, 5, 15, 60];
const DAY_START_HOURS = [0, 1, 2, 3, 4, 5, 6];
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function SettingsModal() {
  const app = useApp();
  const { t, ws } = app;
  const [query, setQuery] = useState('');
  const [lastSync, setLastSync] = useState<number | null>(null);

  // Onboarding cannot write once it is gone: the queued token and name land here, with the
  // first workspace that exists (this component is mounted with the shell, open or not).
  useEffect(() => {
    if (!ws) return;
    const setup = takeSetup();
    if (!setup) return;
    void flushSetup(ws, setup)
      .then(() => {
        if (setup.serverUrl === undefined) return;
        app.toast(t.toast.saved);
        // A fresh token means a fresh peer: one round now instead of waiting for the timer.
        void app.syncNow();
      })
      .catch(() => app.toast(t.toast.error));
    // Runs once per workspace: `toast`/`t` only decorate the outcome.
  }, [ws]);

  const section = isSection(app.settingsSection) ? app.settingsSection : 'account';
  const q = normalize(query);
  const visible = SECTIONS.filter((id) => {
    if (q === '') return true;
    return sectionLabels(id, t).some((label) => normalize(label).includes(q));
  });

  if (!app.settingsOpen || !ws) return null;

  return (
    <Modal title={t.settings.title} onClose={() => app.setSettings(false)} wide>
      <div className="settings">
        <nav className="settings-nav" aria-label={t.settings.title}>
          <input
            className="input settings-search"
            type="search"
            value={query}
            placeholder={t.settings.search}
            aria-label={t.settings.search}
            autoFocus
            onChange={(event) => setQuery(event.target.value)}
          />
          {SECTIONS.map((id) => (
            <button
              key={id}
              type="button"
              className="settings-tab"
              aria-current={section === id ? 'true' : undefined}
              onClick={() => app.setSettings(true, id)}
            >
              <Icon name={SECTION_ICON[id]} size={15} />
              <span>{sectionTitle(id, t)}</span>
            </button>
          ))}
        </nav>

        <div className="settings-body">
          {visible.length === 0 ? <p className="settings-empty">{t.search.noResults}</p> : null}
          {(visible.includes(section) ? [section] : visible).map((id) => (
            <section key={id} className="settings-section" aria-label={sectionTitle(id, t)}>
              <header className="settings-hero">
                <span className="settings-hero-icon" aria-hidden="true">
                  <Icon name={SECTION_ICON[id]} size={22} />
                </span>
                <span className="settings-hero-text">
                  <h3 className="settings-hero-title">{sectionTitle(id, t)}</h3>
                  <span className="settings-hero-hint">{t.settings.sectionHints[id]}</span>
                </span>
              </header>
              {id === 'account' ? <AccountSection ws={ws} query={q} /> : null}
              {id === 'general' ? <GeneralSection query={q} onSynced={setLastSync} /> : null}
              {id === 'space' ? <SpaceSection ws={ws} query={q} /> : null}
              {id === 'integrations' ? <IntegrationsSection ws={ws} query={q} lastSync={lastSync} /> : null}
            </section>
          ))}
        </div>
      </div>
    </Modal>
  );
}

// ── Vault and account ───────────────────────────────────────────────────────

function AccountSection({ ws, query }: { ws: Workspace; query: string }) {
  const app = useApp();
  const { t } = app;
  const [vaultName, setVaultName] = useState('');
  const [savedName, setSavedName] = useState('');
  const [loginUser, setLoginUser] = useState(app.username);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [credError, setCredError] = useState('');
  const [phrase, setPhrase] = useState('');
  const [copied, setCopied] = useState(false);
  const [sync, setSync] = useState<SyncSettings>({ url: '', token: '' });
  const [devices, setDevices] = useState<DeviceInfo[] | null>(null);
  const [deviceError, setDeviceError] = useState('');
  const [offer, setOffer] = useState<PairingOffer | null>(null);
  const [peer, setPeer] = useState<PairingPeer | null>(null);
  const [paired, setPaired] = useState(false);
  const [pairError, setPairError] = useState('');
  const [markdownStep, setMarkdownStep] = useState(false);
  const [clearStep, setClearStep] = useState(false);
  const [busy, setBusy] = useState('');
  const pairingAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const name = await ws.getMeta<string>('vault_name', '');
      const settings = await loadSyncSettings(ws);
      if (cancelled) return;
      setVaultName(name);
      setSavedName(name);
      setSync(settings);
    })();
    return () => {
      cancelled = true;
      pairingAbort.current?.abort();
    };
  }, [ws]);

  const refreshDevices = async (settings: SyncSettings = sync) => {
    if (settings.url === '' || settings.token === '') {
      setDeviceError(t.toast.offline);
      return;
    }
    try {
      setDeviceError('');
      setDevices(await listDevices(settings.url, settings.token));
    } catch (cause) {
      setDevices(null);
      setDeviceError(pairingMessage(cause, t));
    }
  };

  useEffect(() => {
    if (sync.url === '' || sync.token === '') return;
    void refreshDevices(sync);
    // Load once per saved server configuration.
  }, [sync.url, sync.token]);

  const saveName = async () => {
    await ws.setMeta('vault_name', vaultName.trim());
    setSavedName(vaultName.trim());
    app.toast(t.toast.saved);
  };

  const saveCredentials = async () => {
    setCredError('');
    if (loginUser.trim() === '') {
      setCredError(t.onboarding.usernameRequired);
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setCredError(t.onboarding.passwordTooShort);
      return;
    }
    if (newPassword !== confirmPassword) {
      setCredError(t.onboarding.passwordMismatch);
      return;
    }
    setBusy('credentials');
    try {
      await app.updateCredentials(loginUser.trim(), newPassword);
      setNewPassword('');
      setConfirmPassword('');
      app.toast(t.toast.saved);
    } catch {
      setCredError(t.toast.error);
    } finally {
      setBusy('');
    }
  };

  const revealPhrase = async () => {
    setPhrase(await vaultPhrase(ws.session.vk));
  };

  const copyPhrase = async () => {
    if (phrase === '') return;
    setCopied(await copyText(phrase));
  };

  const startPairing = async () => {
    setPairError('');
    setPeer(null);
    setPaired(false);
    if (sync.url === '' || sync.token === '') {
      setPairError(t.toast.offline);
      return;
    }
    try {
      const created = await createPairing(sync.url);
      setOffer(created);
      runPairing(created, sync.token);
    } catch (cause) {
      setPairError(pairingMessage(cause, t));
    }
  };

  /** A's side of the pairing: wait for B, show the digits, then leave the wrapped VK. */
  const runPairing = (created: PairingOffer, token: string) => {
    pairingAbort.current?.abort();
    const controller = new AbortController();
    pairingAbort.current = controller;
    void (async () => {
      try {
        const joined = await awaitPeer(created, controller.signal);
        setPeer(joined);
        await sendVaultKey(created, joined, ws.session.vk, ws.session.epoch, token);
        setPaired(true);
        app.toast(t.onboarding.pairDone);
      } catch (cause) {
        if (isAbort(cause)) return;
        setPairError(pairingMessage(cause, t));
      }
    })();
  };

  const cancelPairing = () => {
    pairingAbort.current?.abort();
    pairingAbort.current = null;
    setOffer(null);
    setPeer(null);
    setPaired(false);
    setPairError('');
  };

  const exportBackup = async () => {
    setBusy('backup');
    try {
      const records: BackupRecord[] = [];
      for (const object of ws.allForBackup()) {
        records.push({
          kind: RECORD_OBJECT,
          id: object.id,
          n: 0,
          total: 0,
          data: encoder.encode(JSON.stringify(wireObjectJson(object))),
        });
      }
      for (const def of ws.types.values()) {
        records.push({
          kind: RECORD_TYPE,
          id: def.id,
          n: 0,
          total: 0,
          data: encoder.encode(JSON.stringify(def)),
        });
      }
      const file = await writeBackup(ws.session.vk, ws.session.epoch, records);
      download(file, `${fileName(app, savedName)}.yaop`, 'application/octet-stream');
      app.toast(t.toast.backup);
    } catch {
      app.toast(t.toast.error);
    } finally {
      setBusy('');
    }
  };

  const importBackup = async (file: File) => {
    setBusy('import');
    try {
      const opened = await readBackup(ws.session.vk, new Uint8Array(await file.arrayBuffer()));
      for (const record of opened.records) {
        // Asset pieces have no store in this client yet: objects and types are what it holds.
        if (record.kind !== RECORD_OBJECT && record.kind !== RECORD_TYPE) continue;
        const json = JSON.parse(decoder.decode(record.data)) as Json;
        if (record.kind === RECORD_OBJECT) {
          const remote = readWireObject(json);
          if (remote.id === '') continue;
          const local = ws.get(remote.id);
          // spec/crypto.md: restore is one more remote op — merge, never overwrite.
          ws.adopt(local ? merge(local, remote) : remote);
          continue;
        }
        if (record.kind === RECORD_TYPE) {
          const def = readTypeDef(json);
          if (def) await ws.saveType(def);
        }
      }
      ws.reindex();
      await ws.persistAll();
      app.toast(t.toast.restored);
    } catch {
      app.toast(t.toast.error);
    } finally {
      setBusy('');
    }
  };

  const exportMarkdown = () => {
    const lines: string[] = [];
    for (const object of ws.all().filter((item) => item.trashed_at === '')) {
      if (object.title !== '') lines.push(`# ${object.title}`, '');
      lines.push(...blocksToMarkdown(object.properties));
      lines.push('');
    }
    download(lines.join('\n'), `${fileName(app, savedName)}.md`, 'text/markdown');
    setMarkdownStep(false);
    app.toast(t.toast.saved);
  };

  const clearLocal = async () => {
    const vaultId = vaultIdOf(ws.session);
    await app.forgetVault(vaultId);
  };

  const canPair = sync.url !== '' && sync.token !== '';

  return (
    <div className="settings-rows">
      <Row label={t.onboarding.nameLabel} query={query}>
        <div className="row">
          <input
            className="input"
            value={vaultName}
            placeholder={t.onboarding.namePlaceholder}
            aria-label={t.onboarding.nameLabel}
            onChange={(event) => setVaultName(event.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" className="button" disabled={vaultName.trim() === savedName} onClick={() => void saveName()}>
            {t.actions.save}
          </button>
        </div>
      </Row>

      <Row label={t.onboarding.changeCredentials} hint={t.onboarding.credentialsHint} query={query} wide>
        <div className="settings-devices">
          <div className="row settings-wrap">
            <input
              className="input"
              value={loginUser}
              placeholder={t.onboarding.usernamePlaceholder}
              aria-label={t.onboarding.usernameLabel}
              onChange={(event) => setLoginUser(event.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
            />
            <input
              className="input"
              type="password"
              value={newPassword}
              placeholder={t.onboarding.newPasswordLabel}
              aria-label={t.onboarding.newPasswordLabel}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
            />
            <input
              className="input"
              type="password"
              value={confirmPassword}
              placeholder={t.onboarding.confirmPasswordLabel}
              aria-label={t.onboarding.confirmPasswordLabel}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
            />
            <button
              type="button"
              className="button"
              disabled={busy !== '' || loginUser.trim() === '' || newPassword === '' || confirmPassword === ''}
              onClick={() => void saveCredentials()}
            >
              {t.actions.save}
            </button>
          </div>
          {credError === '' ? null : <p className="settings-error">{credError}</p>}
        </div>
      </Row>

      <Row label={t.onboarding.passphraseTitle} hint={t.onboarding.passphraseWarning} query={query} wide>
        {phrase === '' ? (
          <button type="button" className="button" data-variant="ghost" onClick={() => void revealPhrase()}>
            {t.onboarding.usePhrase}
          </button>
        ) : (
          <div className="settings-phrase">
            <ol className="settings-words">
              {phrase.split(' ').map((word, index) => (
                <li key={`${index}-${word}`} className="settings-word">
                  <span className="mono settings-word-index">{index + 1}</span>
                  <span className="settings-word-text">{word}</span>
                </li>
              ))}
            </ol>
            <div className="row">
              <button type="button" className="button" data-variant="ghost" onClick={() => void copyPhrase()}>
                {copied ? t.actions.copied : t.onboarding.copyPhrase}
              </button>
              <button type="button" className="button" data-variant="ghost" onClick={() => setPhrase('')}>
                {t.actions.close}
              </button>
            </div>
          </div>
        )}
      </Row>

      <ServerAccountRow ws={ws} sync={sync} query={query} />

      <Row label={t.settings.devices} query={query} wide>
        <div className="settings-devices">
          <div className="row">
            <span className="mono settings-mono">{ws.deviceId}</span>
            <Pill tone="ok">{t.app.e2ee}</Pill>
            <span className="spacer" />
            <button type="button" className="button" data-variant="ghost" onClick={() => void refreshDevices()}>
              {t.actions.retry}
            </button>
          </div>
          {devices === null || devices.length === 0 ? null : (
            <ul className="settings-device-list">
              {devices.map((device) => (
                <li key={device.deviceId} className="settings-device">
                  <span className="settings-device-name">{device.name === '' ? device.deviceId : device.name}</span>
                  <span className="mono settings-mono">{device.deviceId}</span>
                  <span className="spacer" />
                  {device.revoked ? <Pill tone="danger">{t.actions.remove}</Pill> : null}
                </li>
              ))}
            </ul>
          )}
          {deviceError === '' ? null : <p className="settings-error">{deviceError}</p>}
        </div>
      </Row>

      <Row label={t.settings.pairing} hint={t.onboarding.pairHint} query={query} wide>
        {paired ? (
          <div className="row">
            <span className="settings-ok" role="status">
              {t.onboarding.pairDone}
            </span>
            <span className="spacer" />
            <button type="button" className="button" data-variant="ghost" onClick={cancelPairing}>
              {t.actions.close}
            </button>
          </div>
        ) : offer === null ? (
          <button type="button" className="button" disabled={!canPair} onClick={() => void startPairing()}>
            {t.settings.pairing}
          </button>
        ) : (
          <div className="settings-pairing">
            <div className="field">
              <label htmlFor="pairing-qr-out">{t.onboarding.pairHint}</label>
              <textarea id="pairing-qr-out" className="textarea mono" readOnly rows={3} value={offer.qrText} />
            </div>
            <div className="row">
              <button
                type="button"
                className="button"
                data-variant="ghost"
                onClick={() => void copyText(offer.qrText)}
              >
                {t.actions.copy}
              </button>
              <button type="button" className="button" data-variant="ghost" onClick={cancelPairing}>
                {t.actions.cancel}
              </button>
            </div>
            {peer === null ? (
              <p className="settings-hint" role="status">
                {t.onboarding.pairWait}
              </p>
            ) : (
              <div className="settings-code">
                <span className="settings-label">{t.onboarding.pairCode}</span>
                <span className="mono settings-code-value">{peer.code}</span>
              </div>
            )}
          </div>
        )}
        {pairError === '' ? null : <p className="settings-error">{pairError}</p>}
      </Row>

      <Row label={t.settings.backup} hint={t.settings.backupHint} query={query} wide>
        <div className="row settings-wrap">
          <button type="button" className="button" disabled={busy !== ''} onClick={() => void exportBackup()}>
            {t.settings.exportBackup}
          </button>
          <label className="button" data-variant="ghost">
            {t.actions.restore}
            <input
              type="file"
              accept=".yaop,.facultas"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void importBackup(file);
              }}
            />
          </label>
        </div>
      </Row>

      <Row label={t.settings.exportMarkdown} hint={t.settings.exportMarkdownHint} query={query} wide>
        {markdownStep ? (
          <div className="settings-confirm">
            <p className="settings-warning">{t.settings.exportMarkdownHint}</p>
            <div className="row">
              <button type="button" className="button" data-variant="ghost" onClick={() => setMarkdownStep(false)}>
                {t.actions.cancel}
              </button>
              <button type="button" className="button" data-variant="danger" onClick={exportMarkdown}>
                {t.settings.exportConfirm}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="button" data-variant="ghost" onClick={() => setMarkdownStep(true)}>
            {t.settings.exportMarkdown}
          </button>
        )}
      </Row>

      <Row label={t.settings.storage} hint={t.settings.clearLocal} query={query} wide>
        {clearStep ? (
          <div className="row">
            <button type="button" className="button" data-variant="ghost" onClick={() => setClearStep(false)}>
              {t.actions.cancel}
            </button>
            <button type="button" className="button" data-variant="danger" onClick={() => void clearLocal()}>
              {t.settings.clearLocal}
            </button>
          </div>
        ) : (
          <button type="button" className="button" data-variant="ghost" onClick={() => setClearStep(true)}>
            {t.settings.clearLocal}
          </button>
        )}
      </Row>
    </div>
  );
}

// ── General ────────────────────────────────────────────────────────────────

function GeneralSection({ query, onSynced }: { query: string; onSynced: (at: number) => void }) {
  const app = useApp();
  const { t } = app;
  const [mode, setMode] = useState<'light' | 'dark' | 'system'>(app.theme);

  // "System" follows the OS while it is selected (the provider only stores light/dark).
  useEffect(() => {
    if (mode !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => app.setTheme(media.matches ? 'dark' : 'light');
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
    // `app.setTheme` is stable for the provider's lifetime.
  }, [mode]);

  const pickTheme = (next: 'light' | 'dark' | 'system') => {
    setMode(next);
    if (next !== 'system') app.setTheme(next);
  };

  const syncNow = async () => {
    await app.syncNow();
    onSynced(Date.now());
  };

  return (
    <div className="settings-rows">
      <Row label={t.settings.appearance} hint={t.settings.theme} query={query}>
        <Segmented
          size="sm"
          label={t.settings.theme}
          value={mode}
          onChange={pickTheme}
          options={(['light', 'dark', 'system'] as const).map((value) => ({
            value,
            label: value === 'light' ? t.settings.themeLight : value === 'dark' ? t.settings.themeDark : t.settings.themeSystem,
          }))}
        />
      </Row>

      <Row label={t.settings.language} query={query}>
        <Segmented
          size="sm"
          label={t.settings.language}
          value={app.lang}
          onChange={app.setLang}
          options={[{ value: 'es', label: 'ES' }, { value: 'en', label: 'EN' }]}
        />
      </Row>

      <Row label={t.settings.dayStartsAt} hint={t.settings.dayStartsAtHint} query={query}>
        <select
          className="select"
          aria-label={t.settings.dayStartsAt}
          value={String(app.dayStartsAt)}
          onChange={(event) => {
            app.setDayStartsAt(Number(event.target.value));
            app.toast(t.toast.saved);
          }}
        >
          {DAY_START_HOURS.map((hour) => (
            <option key={hour} value={String(hour)}>
              {`${String(hour).padStart(2, '0')}:00`}
            </option>
          ))}
        </select>
      </Row>

      <Row label={t.settings.autoLock} hint={t.onboarding.autoLock} query={query}>
        <Segmented
          size="sm"
          label={t.settings.autoLock}
          value={String(app.autoLock)}
          onChange={(value) => app.setAutoLock(Number(value))}
          options={AUTO_LOCK_MINUTES.map((minutes) => ({
            value: String(minutes),
            label: minutes === 0 ? t.settings.never : t.settings.minutes(minutes),
          }))}
        />
      </Row>

      <Row label={t.settings.syncNow} hint={t.app.pending(app.pending)} query={query}>
        <div className="row">
          <button type="button" className="button" disabled={app.syncing} onClick={() => void syncNow()}>
            {app.syncing ? t.app.syncing : t.settings.syncNow}
          </button>
          <span className="mono settings-mono">{app.syncing ? t.app.syncing : t.app.pending(app.pending)}</span>
        </div>
      </Row>
    </div>
  );
}

// ── Space: the types hub (screen 17) ───────────────────────────────────────

function SpaceSection({ ws, query }: { ws: Workspace; query: string }) {
  const app = useApp();
  const { t, lang } = app;
  const [newName, setNewName] = useState('');
  const custom = ws.customTypes();
  const standard = ws.standardTypes();

  const createType = async () => {
    const name = newName.trim();
    if (name === '') return;
    const def = emptyTypeDef(newTypeId(name), name);
    await ws.saveType(def);
    setNewName('');
    app.toast(t.toast.saved);
  };

  return (
    <div className="settings-rows">
      <Row label={t.settings.types} hint={t.settings.typesHint} query={query} wide />

      <Row label={t.settings.newType} query={query}>
        <div className="row">
          <input
            className="input"
            value={newName}
            aria-label={t.settings.newType}
            placeholder={t.settings.newType}
            onChange={(event) => setNewName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void createType();
              }
            }}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" className="button" disabled={newName.trim() === ''} onClick={() => void createType()}>
            {t.actions.create}
          </button>
        </div>
      </Row>

      {custom.map((def) => (
        <TypeCard
          key={def.id}
          def={def}
          lang={lang}
          query={query}
          allTypes={[...standard, ...custom]}
          onSave={(next) => void ws.saveType(next)}
        />
      ))}

      <Row label={t.nav.types} query={query} wide>
        <ul className="settings-type-list">
          {standard.map((def) => {
            const merged = ws.typeDef(def.id) ?? def;
            return (
              <li key={def.id} className="settings-type">
                <details>
                  <summary className="settings-type-name" style={{ cursor: 'pointer' }}>
                    {typeLabel(merged, lang)}
                  </summary>
                  <TypeCard
                    def={merged}
                    lang={lang}
                    query=""
                    allTypes={[...standard, ...custom]}
                    onSave={(next) => void ws.saveType(next)}
                    inline
                  />
                </details>
              </li>
            );
          })}
        </ul>
      </Row>
    </div>
  );
}

function TypeCard({
  def,
  lang,
  query,
  allTypes,
  onSave,
  inline = false,
}: {
  def: TypeDef;
  lang: Lang;
  query: string;
  allTypes: TypeDef[];
  onSave: (def: TypeDef) => void;
  inline?: boolean;
}) {
  const { t } = useApp();
  const [key, setKey] = useState('');
  const [kind, setKind] = useState<PropertyKind>('text');
  const [targetType, setTargetType] = useState('');

  const body = (
    <div className="settings-type">
      {inline ? null : <span className="settings-type-name">{typeLabel(def, lang)}</span>}
      <PropertyList def={def} lang={lang} />
      <div className="row settings-wrap">
        <input
          className="input settings-property-key"
          value={key}
          aria-label={t.settings.addProperty}
          placeholder={t.settings.addProperty}
          onChange={(event) => setKey(event.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <select
          className="select settings-property-kind"
          value={kind}
          aria-label={t.settings.properties}
          onChange={(event) => setKind(event.target.value as PropertyKind)}
        >
          {PROPERTY_KINDS.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
        {kind === 'object' ? (
          <select
            className="select settings-property-kind"
            value={targetType}
            aria-label={t.editor.type}
            onChange={(event) => setTargetType(event.target.value)}
          >
            <option value="">{t.nav.libraryAll}</option>
            {allTypes.map((typeOption) => (
              <option key={typeOption.id} value={typeOption.id}>
                {typeLabel(typeOption, lang)}
              </option>
            ))}
          </select>
        ) : null}
        <button
          type="button"
          className="button"
          disabled={key.trim() === ''}
          onClick={() => {
            const clean = propertyKeyOf(key);
            if (clean === '') return;
            onSave(
              withProperty(def, {
                key: clean,
                labels: { es: clean, en: clean },
                kind,
                ...(kind === 'object' && targetType !== '' ? { target_type: targetType } : {}),
              }),
            );
            setKey('');
          }}
        >
          {t.settings.addProperty}
        </button>
      </div>
      {def.properties
        .filter((property) => property.kind === 'object' || property.key === 'author' || property.key === 'recommended_by')
        .map((property) => (
          <div key={`ref-${property.key}`} className="row settings-wrap">
            <span className="settings-label">
              {propertyLabel(property, lang)} (@)
            </span>
            <select
              className="select settings-property-kind"
              value={property.target_type ?? ''}
              aria-label={propertyLabel(property, lang)}
              onChange={(event) => {
                const chosen = event.target.value;
                const updated: PropertyDef = {
                  ...property,
                  kind: chosen !== '' ? 'object' : property.kind,
                  ...(chosen !== '' ? { target_type: chosen } : { target_type: undefined }),
                };
                onSave({
                  ...def,
                  properties: def.properties.map((p) => (p.key === property.key ? updated : p)),
                });
              }}
            >
              <option value="">{t.nav.libraryAll}</option>
              {allTypes.map((typeOption) => (
                <option key={typeOption.id} value={typeOption.id}>
                  {typeLabel(typeOption, lang)}
                </option>
              ))}
            </select>
          </div>
        ))}
      {def.properties
        .filter((property) => property.kind === 'select' || property.kind === 'multi_select')
        .map((property) => (
          <OptionEditor
            key={property.key}
            def={def}
            property={property}
            lang={lang}
            onSave={onSave}
          />
        ))}
    </div>
  );

  if (inline) return body;
  return (
    <Row label={typeLabel(def, lang)} hint={t.settings.properties} query={query} wide>
      {body}
    </Row>
  );
}

/** Option labels and pastel colours of one select property (spec/types.md §Palette). */
function OptionEditor({
  def,
  property,
  lang,
  onSave,
}: {
  def: TypeDef;
  property: PropertyDef;
  lang: Lang;
  onSave: (def: TypeDef) => void;
}) {
  const { t } = useApp();
  const [fresh, setFresh] = useState('');

  const add = () => {
    const label = fresh.trim();
    if (label === '') return;
    onSave(withOption(def, property.key, { id: newOptionId(), labels: { [lang]: label }, color: 'gray' }));
    setFresh('');
  };

  return (
    <div className="settings-options">
      <span className="settings-label">{propertyLabel(property, lang)}</span>
      <ul className="settings-option-list">
        {(property.options ?? []).map((option) => (
          <OptionRow
            key={option.id}
            option={option}
            lang={lang}
            onSave={(next) => onSave(withOption(def, property.key, next))}
          />
        ))}
      </ul>
      <div className="row">
        <input
          className="input"
          value={fresh}
          aria-label={t.settings.addProperty}
          placeholder={t.settings.addProperty}
          onChange={(event) => setFresh(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
          autoComplete="off"
          spellCheck={false}
        />
        <button type="button" className="button" data-variant="ghost" disabled={fresh.trim() === ''} onClick={add}>
          {t.actions.insert}
        </button>
      </div>
    </div>
  );
}

function OptionRow({
  option,
  lang,
  onSave,
}: {
  option: PropertyOption;
  lang: Lang;
  onSave: (option: PropertyOption) => void;
}) {
  const { t } = useApp();
  const [label, setLabel] = useState(option.labels[lang] ?? option.labels['en'] ?? option.id);
  const [color, setColor] = useState(option.color);

  return (
    <li className="settings-option">
      <input
        className="input settings-option-label"
        value={label}
        aria-label={t.settings.properties}
        onChange={(event) => setLabel(event.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
      <div className="settings-swatches" role="group" aria-label={t.settings.properties}>
        {STANDARD_PALETTE.map((name) => (
          <button
            key={name}
            type="button"
            className="settings-swatch"
            aria-pressed={color === name}
            aria-label={name}
            title={name}
            style={{ background: `var(--pal-${paletteName(name)})` }}
            onClick={() => setColor(name)}
          />
        ))}
      </div>
      <button
        type="button"
        className="button"
        data-variant="ghost"
        onClick={() => onSave({ ...option, labels: { ...option.labels, [lang]: label.trim() }, color })}
      >
        {t.actions.save}
      </button>
    </li>
  );
}

function PropertyList({ def, lang }: { def: TypeDef; lang: Lang }) {
  return (
    <ul className="settings-properties">
      {def.properties.map((property) => (
        <li key={property.key} className="settings-property">
          <span>{propertyLabel(property, lang)}</span>
          <span className="mono settings-mono">{property.kind}</span>
          {property.options === undefined || property.options.length === 0 ? null : (
            <span className="mono settings-mono">
              {(property.options ?? []).map((option) => option.labels[lang] ?? option.labels['en'] ?? option.id).join(' · ')}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

// ── Integrations ───────────────────────────────────────────────────────────

function IntegrationsSection({
  ws,
  query,
  lastSync,
}: {
  ws: Workspace;
  query: string;
  lastSync: number | null;
}) {
  const app = useApp();
  const { t, lang } = app;
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const settings = await loadSyncSettings(ws);
      if (cancelled) return;
      setUrl(settings.url);
      setToken(settings.token);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [ws]);

  const save = async () => {
    try {
      const clean = url.trim().replace(/\/+$/, '');
      if (clean !== '') new URL(clean);
      await saveSyncSettings(ws, { url: clean, token: token.trim() });
      app.toast(t.toast.saved);
    } catch {
      app.toast(t.toast.error);
    }
  };

  return (
    <div className="settings-rows">
      <Row label={t.settings.server} hint={t.settings.serverUrl} query={query} wide>
        <div className="settings-form">
          <div className="field">
            <label htmlFor="sync-url">{t.settings.serverUrl}</label>
            <input
              id="sync-url"
              className="input"
              value={url}
              placeholder={t.onboarding.serverPlaceholder}
              onChange={(event) => setUrl(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              inputMode="url"
            />
          </div>
          <div className="field">
            <label htmlFor="sync-token">{t.settings.serverToken}</label>
            <input
              id="sync-token"
              className="input"
              type="password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div className="row">
            <button type="button" className="button" disabled={!loaded} onClick={() => void save()}>
              {t.settings.saveServer}
            </button>
          </div>
        </div>
      </Row>

      <Row label={t.settings.about} query={query}>
        <div className="row">
          <span className="mono settings-mono">
            {t.settings.version} {PROTOCOL_VERSION}
          </span>
          <span className="spacer" />
          <span className="mono settings-mono">
            {t.app.synced}
            {lastSync === null ? '' : ` · ${new Date(lastSync).toLocaleTimeString(lang === 'es' ? 'es-ES' : 'en-GB')}`}
          </span>
        </div>
      </Row>
    </div>
  );
}

// ── Pieces ─────────────────────────────────────────────────────────────────

export function Row({
  label,
  hint,
  query,
  wide = false,
  children,
}: {
  label: string;
  hint?: string;
  query: string;
  wide?: boolean;
  children?: ReactNode;
}) {
  if (!rowMatches(query, label, hint)) return null;
  return (
    <div className="settings-row" data-wide={wide ? 'true' : 'false'}>
      <div className="settings-row-head">
        <span className="settings-label">{label}</span>
        {hint === undefined || hint === '' ? null : <span className="settings-hint">{hint}</span>}
      </div>
      <div className="settings-control">{children}</div>
    </div>
  );
}

function rowMatches(query: string, ...labels: Array<string | undefined>): boolean {
  if (query === '') return true;
  return labels.some((label) => label !== undefined && normalize(label).includes(query));
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function isSection(value: string): value is SectionId {
  return (SECTIONS as string[]).includes(value);
}

const SECTION_ICON: Record<SectionId, IconName> = {
  account: 'shield',
  general: 'options',
  space: 'sets',
  integrations: 'link',
};

function sectionTitle(id: SectionId, t: ReturnType<typeof useApp>['t']): string {
  return id === 'account'
    ? t.settings.account
    : id === 'general'
      ? t.settings.general
      : id === 'space'
        ? t.settings.space
        : t.settings.integrations;
}

/** Every label a section shows, for the internal search: sections with no hit disappear. */
function sectionLabels(id: SectionId, t: ReturnType<typeof useApp>['t']): string[] {
  const title = sectionTitle(id, t);
  if (id === 'account') {
    return [
      title,
      t.onboarding.nameLabel,
      t.onboarding.passphraseTitle,
      t.signin.accountTitle,
      t.settings.devices,
      t.settings.pairing,
      t.settings.backup,
      t.settings.exportMarkdown,
      t.settings.storage,
      t.settings.clearLocal,
    ];
  }
  if (id === 'general') {
    return [title, t.settings.appearance, t.settings.theme, t.settings.language, t.settings.dayStartsAt, t.settings.autoLock, t.settings.syncNow];
  }
  if (id === 'space') {
    return [title, t.settings.types, t.settings.newType, t.settings.properties];
  }
  return [title, t.settings.server, t.settings.serverUrl, t.settings.serverToken, t.settings.about, t.settings.version];
}

/** Closest translated message for a pairing/enrollment failure. */
function pairingMessage(cause: unknown, t: ReturnType<typeof useApp>['t']): string {
  if (cause instanceof PairingFlowError) {
    if (cause.failure === 'network') return t.toast.offline;
    if (cause.failure === 'code') return t.onboarding.mismatch;
  }
  return t.toast.error;
}

/** Download of a generated file: an object URL, revoked on the next tick. */
function download(data: Uint8Array | string, filename: string, mime: string): void {
  const part = typeof data === 'string' ? data : new Uint8Array(data);
  const blob = new Blob([part], { type: mime });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/** `Vault Name.yaop` style, from the vault's own name (never a path fragment). */
function fileName(app: ReturnType<typeof useApp>, vaultName: string): string {
  const clean = vaultName.trim().replace(/[\\/:*?"<>|]+/g, '-');
  return clean === '' ? app.t.app.name.toLowerCase() : clean;
}

/** Markdown body of one object: blocks with their markers, nothing invented. */
function blocksToMarkdown(properties: JsonObject): string[] {
  const blocks = Array.isArray(properties['blocks']) ? (properties['blocks'] as JsonObject[]) : [];
  const lines: string[] = [];
  for (const block of blocks) {
    const text = blockText(block);
    if (text === '') continue;
    const type = typeof block['type'] === 'string' ? block['type'] : 'paragraph';
    if (type === 'heading') lines.push(`## ${text}`);
    else if (type === 'bullet_list' || type === 'todo') lines.push(`- ${text}`);
    else if (type === 'numbered_list') lines.push(`1. ${text}`);
    else if (type === 'quote' || type === 'callout') lines.push(`> ${text}`);
    else if (type === 'code') lines.push('```', text, '```');
    else if (type === 'paragraph') lines.push(text);
    else lines.push(text);
    lines.push('');
  }
  return lines;
}

function blockText(block: JsonObject): string {
  if (typeof block['text'] === 'string' && block['text'] !== '') return block['text'];
  const runs = Array.isArray(block['runs']) ? (block['runs'] as JsonObject[]) : [];
  return runs.map((run) => (typeof run['text'] === 'string' ? run['text'] : '')).join('');
}

function propertyKeyOf(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

function newTypeId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const suffix = randomHex(4);
  return slug === '' ? `type_${suffix}` : `${slug}_${suffix}`;
}

function newOptionId(): string {
  return `opt_${randomHex(6)}`;
}

function randomHex(bytes: number): string {
  const buffer = globalThis.crypto.getRandomValues(new Uint8Array(bytes));
  let hex = '';
  for (const byte of buffer) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

function withProperty(def: TypeDef, property: PropertyDef): TypeDef {
  return {
    ...def,
    properties: [...def.properties.filter((item) => item.key !== property.key), property],
  };
}

function withOption(def: TypeDef, key: string, option: PropertyOption): TypeDef {
  return {
    ...def,
    properties: def.properties.map((property) =>
      property.key !== key
        ? property
        : { ...property, options: [...(property.options ?? []).filter((item) => item.id !== option.id), option] },
    ),
  };
}

/** Clipboard with the non-secure-context fallback (LAN http has no Clipboard API). */
async function copyText(text: string): Promise<boolean> {
  try {
    if (globalThis.isSecureContext && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand('copy');
    document.body.removeChild(area);
    return done;
  } catch {
    return false;
  }
}
