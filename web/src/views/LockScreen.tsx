// Sign-in and password-recovery screen.
//
// Day-to-day access uses username + password (which unwraps the locally stored Vault Key in
// `yaop-web-auth`). The 24-word recovery phrase is only used when recovering a forgotten
// password or migrating an older web vault that has no password configured yet.

import { useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../state/app';
import { IconButton, Segmented } from '../components/Primitives';
import { Icon, YaopMark } from '../components/Icon';
import { InvalidCredentialsError, MIN_PASSWORD_LENGTH } from '../core/storage/keystore';
import { vaultFromPhrase } from '../core/vault';
import './onboarding.css';

type Mode = 'login' | 'recover';

export function LockScreen() {
  const app = useApp();
  const { t, accounts } = app;
  const isLegacyMigration = accounts.length === 0;
  const defaultUsername = accounts[0]?.displayName ?? '';

  const [mode, setMode] = useState<Mode>(() => (isLegacyMigration ? 'recover' : 'login'));
  const [username, setUsername] = useState(defaultUsername);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [phrase, setPhrase] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Sync default username and mode if accounts finish loading.
  useEffect(() => {
    if (accounts.length > 0 && username === '') {
      setUsername(accounts[0]!.displayName);
    }
    if (accounts.length === 0) {
      setMode('recover');
    }
  }, [accounts]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError('');
    setPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (username.trim() === '') {
      setError(t.onboarding.usernameRequired);
      return;
    }
    setError('');
    setBusy(true);
    try {
      await app.login(username, password);
      setPassword('');
    } catch (cause) {
      if (cause instanceof InvalidCredentialsError) {
        setError(t.onboarding.invalidCredentials);
      } else {
        setError(t.toast.error);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRecover = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    const cleanPhrase = phrase.replace(/\s+/g, ' ').trim().toLowerCase();
    if (username.trim() === '') {
      setError(t.onboarding.usernameRequired);
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(t.onboarding.passwordTooShort);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t.onboarding.passwordMismatch);
      return;
    }
    setBusy(true);
    try {
      try {
        const probe = await vaultFromPhrase(cleanPhrase);
        probe.fill(0);
      } catch {
        setError(t.onboarding.invalidPhrase);
        return;
      }
      await app.recoverWithPhrase(cleanPhrase, username.trim(), newPassword);
      setPhrase('');
      setNewPassword('');
      setConfirmPassword('');
    } catch {
      setError(t.toast.error);
    } finally {
      setBusy(false);
    }
  };

  // A vault this browser holds itself has no password to ask for: locking only hid it.
  if (app.deviceHeld) {
    return (
      <div className="onboard is-locked">
        <main className="onboard-main">
          <section className="onboard-hero anim-fade-up">
            <span className="lock-mark">
              <YaopMark size={56} />
            </span>
            <button
              type="button"
              className="button"
              autoFocus
              onClick={() => void app.openDeviceVault().catch(() => setError(t.toast.error))}
            >
              {t.onboarding.openVault}
            </button>
            {error !== '' ? <p className="onboard-error">{error}</p> : null}
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="onboard is-locked">
      <div className="onboard-top">
        <span className="onboard-brand">
          <YaopMark size={22} />
          <span>{t.app.name}</span>
        </span>
        <span className="spacer" />
        <button type="button" className="button" data-variant="ghost" onClick={app.openOnboarding}>
          {t.onboarding.create}
        </button>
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
        {mode === 'login' ? (
          <form className="lock-card anim-fade-up" onSubmit={(event) => void handleLogin(event)}>
            <span className="lock-mark">
              <YaopMark size={64} />
            </span>
            <h1>{t.onboarding.lockTitle}</h1>
            <p className="onboard-hint">{t.onboarding.lockHint}</p>

            <div className="field">
              <label htmlFor="login-username">{t.onboarding.usernameLabel}</label>
              <input
                id="login-username"
                className="input"
                type="text"
                autoFocus={defaultUsername === ''}
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder={t.onboarding.usernamePlaceholder}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={error !== ''}
              />
            </div>

            <div className="field">
              <label htmlFor="login-password">{t.onboarding.passwordLabel}</label>
              <div className="password-wrap">
                <input
                  id="login-password"
                  className="input"
                  type={showPassword ? 'text' : 'password'}
                  autoFocus={defaultUsername !== ''}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  aria-invalid={error !== ''}
                  aria-describedby="lock-error"
                />
                <button
                  type="button"
                  className="password-toggle"
                  aria-label={showPassword ? t.onboarding.hidePassword : t.onboarding.showPassword}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  <Icon name={showPassword ? 'eyeOff' : 'view'} size={15} />
                </button>
              </div>
            </div>

            <p id="lock-error" className="onboard-error" role="alert" aria-live="polite">
              {error}
            </p>

            <div className="onboard-actions lock-actions">
              <button
                type="submit"
                className="button lock-submit"
                disabled={busy || username.trim() === '' || password === ''}
              >
                {t.onboarding.unlock}
              </button>
            </div>

            <div className="lock-links">
              <button type="button" className="onboard-link" onClick={() => switchMode('recover')}>
                {t.onboarding.forgotPassword}
              </button>
              <button type="button" className="onboard-link" onClick={app.openOnboarding}>
                {t.onboarding.otherVault}
              </button>
            </div>

            <p className="lock-hint">
              <Icon name="lock" size={13} />
              {t.onboarding.autoLock}
            </p>
          </form>
        ) : (
          <form className="lock-card lock-card-wide anim-fade-up" onSubmit={(event) => void handleRecover(event)}>
            <span className="lock-mark">
              <YaopMark size={56} />
            </span>
            <h1>{isLegacyMigration ? t.onboarding.migrateTitle : t.onboarding.recoverTitle}</h1>
            <p className="onboard-hint">
              {isLegacyMigration ? t.onboarding.migrateHint : t.onboarding.recoverHint}
            </p>

            <div className="field">
              <label htmlFor="recover-phrase">{t.onboarding.passphraseTitle}</label>
              <textarea
                id="recover-phrase"
                className="textarea mono"
                autoFocus
                rows={3}
                value={phrase}
                onChange={(event) => setPhrase(event.target.value)}
                placeholder={t.onboarding.restoreHint}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>

            <div className="field">
              <label htmlFor="recover-username">{t.onboarding.usernameLabel}</label>
              <input
                id="recover-username"
                className="input"
                type="text"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder={t.onboarding.usernamePlaceholder}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>

            <div className="field">
              <label htmlFor="recover-password">{t.onboarding.newPasswordLabel}</label>
              <input
                id="recover-password"
                className="input"
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder={t.onboarding.passwordPlaceholder}
                autoComplete="new-password"
              />
            </div>

            <div className="field">
              <label htmlFor="recover-password-confirm">{t.onboarding.confirmPasswordLabel}</label>
              <input
                id="recover-password-confirm"
                className="input"
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
              />
            </div>

            <p id="lock-error" className="onboard-error" role="alert" aria-live="polite">
              {error}
            </p>

            <div className="onboard-actions lock-actions">
              {!isLegacyMigration ? (
                <button type="button" className="button" data-variant="ghost" onClick={() => switchMode('login')}>
                  {t.onboarding.backToLogin}
                </button>
              ) : null}
              <button
                type="submit"
                className="button"
                disabled={busy || phrase.trim() === '' || username.trim() === '' || newPassword === '' || confirmPassword === ''}
              >
                {t.onboarding.recoverSubmit}
              </button>
            </div>

            {isLegacyMigration ? (
              <div className="lock-links">
                <button type="button" className="onboard-link" onClick={app.openOnboarding}>
                  {t.onboarding.migrateSignIn}
                </button>
              </div>
            ) : null}
          </form>
        )}
      </main>
    </div>
  );
}
