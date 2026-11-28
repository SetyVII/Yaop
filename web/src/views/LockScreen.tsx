// Lock screen (docs/web-plan.md Fase 3 §2, screen 28): the vault is locked, the VK is gone.
//
// There is no PIN: the VK is never stored wrapped, so nothing but the 24-word phrase can
// rebuild the subkeys (product §15.5/§18). Idle locking is armed by the provider; this screen
// only shows why and takes the phrase.

import { useState, type FormEvent } from 'react';
import { useApp } from '../state/app';
import { IconButton, Segmented } from '../components/Primitives';
import { Icon, YaopMark } from '../components/Icon';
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
          <YaopMark size={22} />
          <span>{t.app.name}</span>
        </span>
        <span className="spacer" />
        <Segmented
          size="sm"
          label={t.settings.language}
          value={app.lang}
          onChange={app.setLang}
          options={[{ value: 'es', label: 'ES' }, { value: 'en', label: 'EN' }]}
        />
        <IconButton label={t.nav.theme} onClick={() => app.setTheme(app.theme === 'light' ? 'dark' : 'light')}>
          <Icon name={app.theme === 'light' ? 'sun' : 'moon'} />
        </IconButton>
      </div>

      <main className="onboard-main">
        <form className="lock-card anim-fade-up" onSubmit={(event) => void unlock(event)}>
          <span className="lock-mark">
            <YaopMark size={64} />
          </span>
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
            <Icon name="lock" size={13} />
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
