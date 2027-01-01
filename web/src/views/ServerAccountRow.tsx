// Settings › Account: turn password sign-in on, change it or turn it off (spec/auth.md §The
// account). The password is stretched here; only auth_key and recovery_key reach the server.

import { useEffect, useState } from 'react';
import { useApp } from '../state/app';
import type { Workspace } from '../state/workspace';
import type { SyncSettings } from '../state/sync';
import { newPassphrase, normalizeUsername, passwordOk } from '../core/crypto/login';
import { BIP39_WORDLIST } from '../core/crypto/wordlist';
import { LoginFlowError, deleteAccount, getAccount, putAccount } from './loginflow';
import { Row } from './settings/shared';

export function ServerAccountRow({
  ws,
  sync,
  query,
  refreshKey = 0,
}: {
  ws: Workspace;
  sync: SyncSettings;
  query: string;
  refreshKey?: number;
}) {
  const app = useApp();
  const { t } = app;
  const [current, setCurrent] = useState<string | null>(null);
  const [username, setUsername] = useState(app.username);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const online = sync.url !== '' && sync.token !== '';

  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    void getAccount(sync.url, sync.token)
      .then((account) => {
        if (!cancelled) setCurrent(account?.username ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [sync.url, sync.token, online, refreshKey]);

  const save = async () => {
    setError('');
    const user = normalizeUsername(username.trim());
    if (user === null) {
      setError(t.signin.errUsername);
      return;
    }
    if (!passwordOk(password, user)) {
      setError(t.signin.passwordRule);
      return;
    }
    setBusy(true);
    try {
      await putAccount(sync.url, sync.token, user, password, ws.session.vk);
      setCurrent(user);
      setPassword('');
      app.toast(t.toast.saved);
    } catch (cause) {
      setError(cause instanceof LoginFlowError && cause.failure === 'network' ? t.toast.offline : t.toast.error);
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    setBusy(true);
    try {
      await deleteAccount(sync.url, sync.token);
      setCurrent(null);
    } catch {
      setError(t.toast.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Row label={t.signin.accountTitle} hint={t.signin.accountHint} query={query} wide>
      <div className="settings-devices">
        <p className="settings-hint" role="status">
          {!online ? t.toast.offline : current === null ? t.signin.accountOff : t.signin.accountOn(current)}
        </p>
        <div className="row settings-wrap">
          <input
            className="input"
            value={username}
            aria-label={t.onboarding.usernameLabel}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
          />
          <input
            className="input mono"
            type="text"
            value={password}
            aria-label={t.onboarding.newPasswordLabel}
            placeholder={t.signin.passwordRule}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            spellCheck={false}
          />
          <button type="button" className="button" data-variant="ghost" onClick={() => setPassword(newPassphrase(BIP39_WORDLIST))}>
            {t.signin.generate}
          </button>
          <button type="button" className="button" disabled={!online || busy || password === ''} onClick={() => void save()}>
            {t.signin.accountSave}
          </button>
          {current !== null ? (
            <button type="button" className="button" data-variant="ghost" disabled={busy} onClick={() => void turnOff()}>
              {t.signin.accountTurnOff}
            </button>
          ) : null}
        </div>
        {error === '' ? null : <p className="settings-error">{error}</p>}
      </div>
    </Row>
  );
}
