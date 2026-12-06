// Settings › integrations: sync server address and token, version and protocol.

import { browserName } from '../loginflow';
import { useEffect, useState } from 'react';
import { serverUrlOk } from '../../core/sync/serverurl';
import { useApp } from '../../state/app';
import { PROTOCOL_VERSION } from '../../core/sync/client';
import { connectServer, describeSyncError, loadSyncSettings, saveSyncSettings } from '../../state/sync';
import type { Workspace } from '../../state/workspace';
import { Row } from './shared';

export function IntegrationsSection({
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
      if (clean !== '' && !serverUrlOk(clean)) {
        app.toast(t.onboarding.insecureServer);
        return;
      }
      if (clean === '' || token.trim() === '') {
        await saveSyncSettings(ws, { url: clean, token: token.trim() });
      } else {
        await connectServer(ws, clean, token.trim(), browserName());
        setToken((await loadSyncSettings(ws)).token);
        void app.syncNow();
      }
      app.toast(t.toast.saved);
    } catch (cause) {
      app.toast(describeSyncError(cause, t));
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
            <p className="settings-hint">{t.settings.serverTokenHint}</p>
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
