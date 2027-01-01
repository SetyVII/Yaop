// Settings › vault and account: name, login, recovery phrase, devices and pairing, storage, backup.

import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../state/app';
import { Pill } from '../../components/Primitives';
import { loadSyncSettings, type SyncSettings } from '../../state/sync';
import { readWireObject, wireObjectJson } from '../../core/model/wireobject';
import { merge } from '../../core/merge/merge';
import { readTypeDef } from '../../core/model/typedef';
import type { Json } from '../../core/model/wire';
import { vaultIdOf, vaultPhrase } from '../../core/vault';
import { MIN_PASSWORD_LENGTH } from '../../core/storage/keystore';
import {
  RECORD_OBJECT,
  RECORD_TYPE,
  readBackup,
  writeBackup,
  type BackupRecord,
} from '../../core/backup/yaop';
import type { Workspace } from '../../state/workspace';
import {
  PairingFlowError,
  awaitPeer,
  createPairing,
  isAbort,
  listDevices,
  revokeDevice,
  sendVaultKey,
  type DeviceInfo,
  type PairingOffer,
  type PairingPeer,
} from '../pairingflow';
import { putAccount } from '../loginflow';
import { newPassphrase, normalizeUsername, passwordOk } from '../../core/crypto/login';
import { BIP39_WORDLIST } from '../../core/crypto/wordlist';
import { formatRecoveryFile, type RecoveryFileFormat } from '../../core/crypto/recoveryfile';
import { ServerAccountRow } from '../ServerAccountRow';
import { Row } from './shared';
import { blocksToMarkdown } from '../../editor/markdown';
import { readBlocks } from '../../editor/rows';

const encoder = new TextEncoder();

const decoder = new TextDecoder();

export function AccountSection({ ws, query }: { ws: Workspace; query: string }) {
  const app = useApp();
  const { t } = app;
  const [vaultName, setVaultName] = useState('');
  const [savedName, setSavedName] = useState('');
  const [loginUser, setLoginUser] = useState(app.username);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [syncServerPassword, setSyncServerPassword] = useState(true);
  const [accountVersion, setAccountVersion] = useState(0);
  const [credError, setCredError] = useState('');
  const [phrase, setPhrase] = useState('');
  const [copied, setCopied] = useState(false);
  const [sync, setSync] = useState<SyncSettings>({ url: '', token: '' });
  const [devices, setDevices] = useState<DeviceInfo[] | null>(null);
  const [revokingId, setRevokingId] = useState('');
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
    const online = sync.url !== '' && sync.token !== '';
    const updateServer = online && syncServerPassword;
    const normUser = normalizeUsername(loginUser.trim());
    if (updateServer) {
      if (normUser === null) {
        setCredError(t.signin.errUsername);
        return;
      }
      if (!passwordOk(newPassword, normUser)) {
        setCredError(t.signin.passwordRule);
        return;
      }
    } else if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setCredError(t.onboarding.passwordTooShort);
      return;
    }
    if (newPassword !== confirmPassword) {
      setCredError(t.onboarding.passwordMismatch);
      return;
    }
    setBusy('credentials');
    try {
      if (updateServer && normUser !== null) {
        await putAccount(sync.url, sync.token, normUser, newPassword, ws.session.vk);
        setAccountVersion((v) => v + 1);
      }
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

  const generatePassword = () => {
    const generated = newPassphrase(BIP39_WORDLIST);
    setNewPassword(generated);
    setConfirmPassword(generated);
    setCredError('');
  };

  const revealPhrase = async () => {
    setPhrase(await vaultPhrase(ws.session.vk));
  };

  const copyPhrase = async () => {
    if (phrase === '') return;
    setCopied(await copyText(phrase));
  };

  const downloadPhrase = (format: RecoveryFileFormat) => {
    if (phrase === '') return;
    const file = formatRecoveryFile(phrase, {
      format,
      lang: app.lang,
      vaultName: savedName,
      username: app.username,
      serverUrl: sync.url,
    });
    download(file.content, file.filename, file.mime);
    app.toast(t.onboarding.downloaded);
  };

  const handleRevoke = async (deviceId: string) => {
    if (sync.url === '' || sync.token === '' || revokingId !== '') return;
    setDeviceError('');
    setRevokingId(deviceId);
    try {
      await revokeDevice(sync.url, sync.token, deviceId);
      app.toast(t.settings.deviceRevoked);
      await refreshDevices(sync);
    } catch (cause) {
      setDeviceError(pairingMessage(cause, t));
    } finally {
      setRevokingId('');
    }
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
      lines.push(...blocksToMarkdown(readBlocks(object)));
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

      <Row label={t.onboarding.changeCredentials} hint={canPair ? t.onboarding.localAccountSyncHint : t.onboarding.credentialsHint} query={query} wide>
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
              className="input mono"
              type="text"
              value={newPassword}
              placeholder={canPair && syncServerPassword ? t.signin.passwordRule : t.onboarding.newPasswordLabel}
              aria-label={t.onboarding.newPasswordLabel}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              spellCheck={false}
            />
            <input
              className="input mono"
              type="text"
              value={confirmPassword}
              placeholder={t.onboarding.confirmPasswordLabel}
              aria-label={t.onboarding.confirmPasswordLabel}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              spellCheck={false}
            />
            <button type="button" className="button" data-variant="ghost" onClick={generatePassword}>
              {t.signin.generate}
            </button>
            <button
              type="button"
              className="button"
              disabled={busy !== '' || loginUser.trim() === '' || newPassword === '' || confirmPassword === ''}
              onClick={() => void saveCredentials()}
            >
              {t.actions.save}
            </button>
          </div>
          {canPair ? (
            <label className="settings-check">
              <input
                type="checkbox"
                checked={syncServerPassword}
                onChange={(event) => setSyncServerPassword(event.target.checked)}
              />
              <span>{t.settings.updateServerToo}</span>
            </label>
          ) : null}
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
            <div className="row settings-wrap">
              <button type="button" className="button" data-variant="ghost" onClick={() => void copyPhrase()}>
                {copied ? t.actions.copied : t.onboarding.copyPhrase}
              </button>
              <button type="button" className="button" data-variant="ghost" onClick={() => downloadPhrase('txt')}>
                {t.onboarding.downloadTxt}
              </button>
              <button type="button" className="button" data-variant="ghost" onClick={() => downloadPhrase('md')}>
                {t.onboarding.downloadMd}
              </button>
              <button type="button" className="button" data-variant="ghost" onClick={() => setPhrase('')}>
                {t.actions.close}
              </button>
            </div>
          </div>
        )}
      </Row>

      <ServerAccountRow ws={ws} sync={sync} query={query} refreshKey={accountVersion} />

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
                  <span className="settings-device-main">
                    <span className="settings-device-name">{device.name === '' ? device.deviceId : device.name}</span>
                    {device.you ? <Pill tone="ok">{t.settings.thisDevice}</Pill> : null}
                    <span className="mono settings-mono">{device.deviceId}</span>
                    {device.lastSeen !== '' ? (
                      <span className="settings-mono">{t.settings.lastSeen(formatSeen(device.lastSeen, app.lang))}</span>
                    ) : null}
                  </span>
                  <span className="spacer" />
                  {device.revoked ? (
                    <Pill tone="danger">{t.settings.revokedDevice}</Pill>
                  ) : !device.you ? (
                    <button
                      type="button"
                      className="button"
                      data-variant="ghost"
                      disabled={revokingId !== ''}
                      onClick={() => void handleRevoke(device.deviceId)}
                    >
                      {t.settings.revokeDevice}
                    </button>
                  ) : null}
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

function formatSeen(iso: string, lang: 'es' | 'en'): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Intl.DateTimeFormat(lang === 'es' ? 'es' : 'en', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ts));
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
