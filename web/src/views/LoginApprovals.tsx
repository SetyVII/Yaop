// "Is it you?" for password sign-ins on other devices (spec/auth.md §Signing in). The web client
// has no live stream, so it asks GET /v1/auth/logins every few seconds while the tab is visible.
// Opening a request answers it (the 6 digits appear on both screens); Approve seals the VK for
// that device exactly as QR pairing does. Approve is never the default button.

import { useEffect, useRef, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { loadSyncSettings, type SyncSettings } from '../state/sync';
import { Modal } from '../components/Primitives';
import {
  answerLogin,
  approveLogin,
  denyLogin,
  listLoginRequests,
  type LoginAnswer,
  type LoginRequest,
} from './loginflow';
import './onboarding.css';

const POLL_MS = 8000;

export function LoginApprovals() {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const [sync, setSync] = useState<SyncSettings | null>(null);
  const [request, setRequest] = useState<LoginRequest | null>(null);
  const [answer, setAnswer] = useState<LoginAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const seen = useRef(new Set<string>());

  useEffect(() => {
    let cancelled = false;
    void loadSyncSettings(ws).then((settings) => {
      if (!cancelled) setSync(settings);
    });
    return () => {
      cancelled = true;
    };
  }, [ws]);

  useEffect(() => {
    if (request !== null) return;
    let stopped = false;
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      // Re-read sync settings if not yet loaded (onboarding flushes them asynchronously on first boot).
      let current = sync;
      if (!current || current.url === '' || current.token === '') {
        current = await loadSyncSettings(ws);
        if (stopped) return;
        if (current.url !== '' && current.token !== '') setSync(current);
      }
      if (!current || current.url === '' || current.token === '') return;
      try {
        const pending = await listLoginRequests(current.url, current.token);
        const next = pending.find((item) => !seen.current.has(item.loginId));
        if (!stopped && next) setRequest(next);
      } catch {
        /* offline or old server: try again on the next tick */
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [ws, sync, request]);

  if (!sync || request === null) return null;

  const close = () => {
    seen.current.add(request.loginId);
    answer?.shared.fill(0);
    setAnswer(null);
    setRequest(null);
  };

  const review = async () => {
    setBusy(true);
    try {
      setAnswer(await answerLogin(sync.url, sync.token, request));
    } catch {
      app.toast(t.signin.errExpired);
      close();
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!answer) return;
    setBusy(true);
    try {
      await approveLogin(sync.url, sync.token, answer, ws.session.vk, ws.session.epoch);
      app.toast(t.signin.approved);
    } catch {
      app.toast(t.toast.error);
    } finally {
      setBusy(false);
      close();
    }
  };

  const deny = async () => {
    setBusy(true);
    try {
      await denyLogin(sync.url, sync.token, request.loginId);
      app.toast(t.signin.denied);
    } catch {
      /* it expires anyway */
    } finally {
      setBusy(false);
      close();
    }
  };

  const platform =
    request.platform === 'android'
      ? t.signin.platformAndroid
      : request.platform === 'desktop'
        ? t.signin.platformDesktop
        : t.signin.platformWeb;

  return (
    <Modal
      title={t.signin.requestTitle}
      onClose={close}
      footer={
        <>
          <button type="button" className="button" data-variant="ghost" disabled={busy} onClick={() => void deny()}>
            {t.signin.deny}
          </button>
          {answer === null ? (
            <button type="button" className="button" data-variant="ghost" disabled={busy} onClick={() => void review()}>
              {t.signin.review}
            </button>
          ) : (
            <button type="button" className="button" data-variant="ghost" disabled={busy} onClick={() => void approve()}>
              {t.signin.approve}
            </button>
          )}
        </>
      }
    >
      <p>{t.signin.requestBody(request.name, platform)}</p>
      {answer !== null ? (
        <div className="onboard-code" role="status">
          <span className="settings-hint">{t.signin.code}</span>
          <span className="mono onboard-code-value">{answer.code}</span>
          <span className="settings-hint">{t.signin.compare}</span>
        </div>
      ) : null}
    </Modal>
  );
}
