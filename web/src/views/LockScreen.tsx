// Lock screen (docs/web-plan.md Fase 3 §2, screen 28): the vault is locked, the VK is gone.
//
// There is no PIN: the VK is never stored wrapped, so nothing but the 24-word phrase can
// rebuild the subkeys (product §15.5/§18). Idle locking is armed by the provider; this screen
// only shows why and takes the phrase.

import { useState, type FormEvent } from 'react';
import { useApp } from '../state/app';
import { IconButton, Orb } from '../components/Primitives';
import './onboarding.css';

export function LockScreen() {
  const app = useApp();
  const { t } = app;
  const [phrase, setPhrase] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const unlock = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await app.unlock(phrase.replace(/\s+/g, ' ').trim().toLowerCase());
      setPhrase('');
    } catch {
      setError(t.onboarding.invalidPhrase);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="onboard is-locked">
      <div className="onboard-top">
        <span className="onboard-brand">
          <Orb kind="journal" size={22} />
          <span>{t.app.name}</span>
        </span>
        <span className="spacer" />
        <div className="segmented" role="group" aria-label={t.settings.language}>
          {(['es', 'en'] as const).map((lang) => (
            <button
              key={lang}
              type="button"
              aria-pressed={app.lang === lang}
              onClick={() => app.setLang(lang)}
            >
              {lang.toUpperCase()}
            </button>
          ))}
        </div>
        <IconButton label={t.nav.theme} onClick={() => app.setTheme(app.theme === 'light' ? 'dark' : 'light')}>
          <span aria-hidden="true">{app.theme === 'light' ? '◐' : '◑'}</span>
        </IconButton>
      </div>

      <main className="onboard-main">
        <form className="lock-card anim-fade-up" onSubmit={(event) => void unlock(event)}>
          <Orb kind="journal" size={38} />
          <h1>{t.onboarding.lockTitle}</h1>
          <div className="field">
            <label htmlFor="lock-phrase">{t.onboarding.usePhrase}</label>
            <textarea
              id="lock-phrase"
              className="textarea mono"
              autoFocus
              rows={3}
              value={phrase}
              onChange={(event) => setPhrase(event.target.value)}
              placeholder={t.onboarding.restoreHint}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={error !== ''}
              aria-describedby="lock-error"
            />
          </div>
          <p className="lock-hint">
            <span aria-hidden="true">⏻</span>
            {t.onboarding.autoLock}
          </p>
          <p id="lock-error" className="onboard-error" role="alert" aria-live="polite">
            {error}
          </p>
          <div className="onboard-actions">
            <button type="submit" className="button" disabled={busy || phrase.trim() === ''}>
              {t.onboarding.unlock}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
