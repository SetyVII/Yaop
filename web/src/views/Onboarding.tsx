// Onboarding (docs/web-plan.md Fase 3 §2, screens 20 · 27 · 28): the three ways into a vault.
//
//   create  → a fresh 32-byte Vault Key, its 24 words shown once, a mandatory check of four
//             random words, then the vault opens (product §15.2: without the phrase and
//             without a device the data is unrecoverable, and the app says so).
//   restore → the 24 words typed or pasted (any spacing), checksum validated before opening.
//   pair    → the QR JSON of an enrolled device plus the 6 digits it shows; the VK arrives
//             wrapped by the X25519 transfer key and never in clear (spec/crypto.md §Pairing).
//
// The Vault Key lives in this component's state only until the provider takes it; nothing is
// written to localStorage. `createVault` cannot be used here because it boots the workspace and
// flips the app to the shell *before* returning the phrase, so the phrase would never reach the
// screen: the view generates the key, shows it, confirms it and opens the vault with
// `restoreVault(phrase)`, which derives exactly the key that was shown. The vault name and the
// server token are queued for the first view that owns a workspace (see `pairingflow.ts`).

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useApp } from '../state/app';
import { IconButton, Pill, Segmented } from '../components/Primitives';
import { Icon, YaopMark } from '../components/Icon';
import { closeVault, newVaultKey, openVault, vaultFromPhrase, vaultIdOf, vaultPhrase } from '../core/vault';
import { VaultDb } from '../core/storage/vaultdb';
import { MIN_PASSWORD_LENGTH } from '../core/storage/keystore';
import {
  PairingFlowError,
  bootstrapLocalDevice,
  enrollFromMaster,
  joinPairing,
  newDeviceId,
  queueSetup,
  redeemDeviceToken,
  pairingTarget,
  waitForVaultKey,
  type PairingJoin,
} from './pairingflow';
import {
  LoginFlowError,
  awaitAnswer,
  awaitApproval,
  browserName,
  loginWithPhrase,
  prepareLogin,
  putAccount,
  requestLogin,
} from './loginflow';
import { newPassphrase, normalizeUsername, passwordOk } from '../core/crypto/login';
import { BIP39_WORDLIST } from '../core/crypto/wordlist';
import { extractRecoveryPhrase, formatRecoveryFile, type RecoveryFileFormat } from '../core/crypto/recoveryfile';
import './onboarding.css';

type Step = 'home' | 'create' | 'phrase' | 'confirm' | 'server' | 'restore' | 'pair' | 'pairCredentials' | 'signin';

/** Four positions to confirm, as 0-based indexes of the phrase. */
const CHALLENGE = 4;

export function Onboarding() {
  const app = useApp();
  const { t } = app;
  const [step, setStep] = useState<Step>('home');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [phrase, setPhrase] = useState('');
  const [key, setKey] = useState<Uint8Array | null>(null);
  const [positions, setPositions] = useState<number[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [wrong, setWrong] = useState<boolean[]>([]);
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [createdFresh, setCreatedFresh] = useState(false);
  const [restoreText, setRestoreText] = useState('');
  const [qrText, setQrText] = useState('');
  const [code, setCode] = useState('');
  const [serverUrl, setServerUrl] = useState('');
  const [serverNeedsSetup, setServerNeedsSetup] = useState(false);
  const [serverHasAccount, setServerHasAccount] = useState(false);
  const [manualServer, setManualServer] = useState(false);
  const [masterToken, setMasterToken] = useState('');
  const [pendingPhrase, setPendingPhrase] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'phrase' | 'open' | 'pair' | 'signin' | ''>('');
  const [signinStage, setSigninStage] = useState<'' | 'deriving' | 'waiting'>('');
  const [signinPhrase, setSigninPhrase] = useState<string | null>(null);
  const joining = useRef<AbortController | null>(null);

  // The VK dies with this component: leaving the screen zeroes it.
  useEffect(() => {
    return () => {
      joining.current?.abort();
      key?.fill(0);
    };
  }, [key]);

  // When served directly by yaop-server (-serve-web / Docker), pre-fill the server URL
  // and detect whether local first-run setup is available (0 devices, no account yet).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;
    void fetch('/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { protocol_version?: string; needs_setup?: boolean; has_account?: boolean } | null) => {
        if (active && data?.protocol_version === '1') {
          setServerUrl((prev) => (prev === '' ? window.location.origin : prev));
          setServerNeedsSetup(data.needs_setup === true);
          setServerHasAccount(data.has_account === true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const words = phrase === '' ? [] : phrase.split(' ');
  const clearMessages = () => {
    setError('');
    setCopied(false);
    setDownloaded(false);
  };

  const goHome = () => {
    joining.current?.abort();
    joining.current = null;
    key?.fill(0);
    setKey(null);
    setPhrase('');
    setPendingPhrase(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setCreatedFresh(false);
    setManualServer(false);
    setSigninPhrase(null);
    setStep('home');
    setBusy('');
    clearMessages();
  };

  const generateStrongPassword = () => {
    const generated = newPassphrase(BIP39_WORDLIST);
    setPassword(generated);
    setConfirmPassword(generated);
    setShowPassword(true);
    setError('');
  };

  const downloadRecovery = (format: RecoveryFileFormat) => {
    if (phrase === '') return;
    const file = formatRecoveryFile(phrase, {
      format,
      lang: app.lang,
      vaultName: name,
      username,
      serverUrl,
    });
    triggerDownload(file.content, file.filename, file.mime);
    setDownloaded(true);
    app.toast(t.onboarding.downloaded);
  };

  const loadPhraseFile = async (file: File, onLoaded: (extracted: string) => void) => {
    clearMessages();
    try {
      const text = await file.text();
      const extracted = extractRecoveryPhrase(text, BIP39_WORDLIST);
      if (extracted === null) {
        setError(t.onboarding.invalidPhraseFile);
        return;
      }
      onLoaded(extracted);
    } catch {
      setError(t.onboarding.invalidPhraseFile);
    }
  };

  const validateCredentials = (requireServerStrength = false): boolean => {
    if (username.trim() === '') {
      setError(t.onboarding.usernameRequired);
      return false;
    }
    if (requireServerStrength) {
      const normalized = normalizeUsername(username.trim());
      if (normalized === null) {
        setError(t.signin.errUsername);
        return false;
      }
      if (!passwordOk(password, normalized)) {
        setError(t.signin.passwordRule);
        return false;
      }
    } else if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t.onboarding.passwordTooShort);
      return false;
    }
    if (password !== confirmPassword) {
      setError(t.onboarding.passwordMismatch);
      return false;
    }
    return true;
  };

  // ── Create ─────────────────────────────────────────────────────────────────

  const startCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (busy !== '') return;
    clearMessages();
    if (!validateCredentials(serverNeedsSetup)) return;
    setBusy('phrase');
    try {
      const fresh = newVaultKey();
      const shown = await vaultPhrase(fresh);
      setKey(fresh);
      setPhrase(shown);
      setCreatedFresh(true);
      setStep('phrase');
    } catch (cause) {
      setError(describe(cause, t));
    } finally {
      setBusy('');
    }
  };

  const askWords = () => {
    clearMessages();
    setPositions(pickPositions(CHALLENGE, words.length));
    setAnswers(Array.from({ length: CHALLENGE }, () => ''));
    setWrong(Array.from({ length: CHALLENGE }, () => false));
    setStep('confirm');
  };

  const confirmWords = (event: FormEvent) => {
    event.preventDefault();
    clearMessages();
    const flags = positions.map((position, index) => !matches(answers[index] ?? '', words[position] ?? ''));
    setWrong(flags);
    if (flags.some(Boolean)) {
      setError(t.onboarding.mismatch);
      return;
    }
    setPendingPhrase(phrase);
    setStep('server');
  };

  /**
   * Opens the vault this flow prepared (a new one from the confirmed phrase, or a restored one)
   * and, when a server was given, enrolls this device first: the token binds to the device id,
   * so the id is seeded in the vault meta before the workspace opens.
   */
  const openVaultNow = async (withServer: boolean) => {
    const target = pendingPhrase ?? phrase;
    if (target === '' || busy !== '') return;
    clearMessages();
    setBusy('open');
    let derived: Uint8Array | null = null;
    try {
      const vk = key ?? (derived = await vaultFromPhrase(target));
      if (withServer) {
        const useBootstrap = serverNeedsSetup && !manualServer && serverUrl.trim() !== '';
        if (!useBootstrap && (serverUrl.trim() === '' || masterToken.trim() === '')) {
          setError(t.toast.error);
          return;
        }
        const deviceId = await seedDeviceId(vk);
        const deviceLabel = browserName();
        const enrolled = useBootstrap
          ? await bootstrapLocalDevice({
              serverUrl: serverUrl.trim(),
              deviceId,
              name: deviceLabel,
            })
          : await enrollFromMaster({
              serverUrl: serverUrl.trim(),
              masterToken: masterToken.trim(),
              deviceId,
              name: deviceLabel,
            });
        // Single unified account: automatically configure server password sign-in when creating
        // a vault or initializing a fresh server and the credentials satisfy spec/auth.md.
        const normUser = normalizeUsername(username.trim());
        if ((useBootstrap || createdFresh) && normUser !== null && passwordOk(password, normUser)) {
          await putAccount(enrolled.serverUrl, enrolled.token, normUser, password, vk);
        }
        queueSetup({ serverUrl: enrolled.serverUrl, token: enrolled.token });
      }
      if (name.trim() !== '') queueSetup({ vaultName: name.trim() });
      await app.registerVault(vk, username.trim(), password);
      key?.fill(0);
      setKey(null);
      setPhrase('');
      setPendingPhrase(null);
      setPassword('');
      setConfirmPassword('');
    } catch (cause) {
      setError(signinMessage(cause, t));
    } finally {
      derived?.fill(0);
      setBusy('');
    }
  };

  // ── Restore ────────────────────────────────────────────────────────────────

  const restore = async (event: FormEvent) => {
    event.preventDefault();
    if (busy !== '') return;
    clearMessages();
    if (!validateCredentials(false)) return;
    setBusy('phrase');
    try {
      const typed = restoreText.replace(/\s+/g, ' ').trim().toLowerCase();
      try {
        const probe = await vaultFromPhrase(typed);
        probe.fill(0);
      } catch {
        setError(t.onboarding.invalidPhrase);
        return;
      }
      setCreatedFresh(false);
      setPendingPhrase(typed);
      setStep('server');
    } catch (cause) {
      setError(describe(cause, t));
    } finally {
      setBusy('');
    }
  };

  // ── Pair ───────────────────────────────────────────────────────────────────

  const pair = async (event: FormEvent) => {
    event.preventDefault();
    if (busy !== '') return;
    clearMessages();
    setBusy('pair');
    joining.current?.abort();
    const controller = new AbortController();
    joining.current = controller;
    let join: PairingJoin | null = null;
    try {
      join = await joinPairing(qrText);
      // The holder only derives the digits once this device has joined, so they are shown here
      // to compare, and the human approves on the holder's screen (spec/crypto.md §Pairing).
      setCode(join.code);
      const transferred = await waitForVaultKey(join, controller.signal);
      // The token is bound to the device id, so the id has to exist before the vault opens.
      const deviceId = await seedDeviceId(transferred.vk);
      const token = await redeemDeviceToken(pairingTarget(join), deviceId, t.app.name);
      queueSetup({ serverUrl: join.serverUrl, token });
      setKey(transferred.vk);
      setStep('pairCredentials');
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(pairingMessage(cause, t));
    } finally {
      if (joining.current === controller) joining.current = null;
      setBusy('');
    }
  };

  const finishPairCredentials = async (event: FormEvent) => {
    event.preventDefault();
    if (!key || busy !== '') return;
    clearMessages();
    if (!validateCredentials()) return;
    setBusy('open');
    try {
      await app.registerVault(key, username.trim(), password);
      key.fill(0);
      setKey(null);
      setPassword('');
      setConfirmPassword('');
    } catch (cause) {
      setError(describe(cause, t));
    } finally {
      setBusy('');
    }
  };

  const cancelPairing = () => {
    joining.current?.abort();
    joining.current = null;
    setBusy('');
    setCode('');
    clearMessages();
  };

  // ── Sign in (spec/auth.md) ─────────────────────────────────────────────────

  /**
   * Username + password on this new browser: an enrolled device approves and sends the VK, or
   * the typed phrase replaces the approval. The same username and password then lock the vault
   * locally, so the next visit is just "unlock".
   */
  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    if (busy !== '') return;
    clearMessages();
    setCode('');
    setBusy('signin');
    setSigninStage('deriving');
    joining.current?.abort();
    const controller = new AbortController();
    joining.current = controller;
    let vk: Uint8Array | null = null;
    try {
      const start = await prepareLogin(serverUrl, username, password);
      const deviceName = browserName();
      let token: string;
      if (signinPhrase !== null) {
        try {
          vk = await vaultFromPhrase(signinPhrase.replace(/\s+/g, ' ').trim().toLowerCase());
        } catch {
          setError(t.onboarding.invalidPhrase);
          return;
        }
        token = await loginWithPhrase(start, vk, await seedDeviceId(vk), deviceName);
      } else {
        const pending = await requestLogin(start, deviceName);
        setSigninStage('waiting');
        const answered = await awaitAnswer(pending, controller.signal);
        setCode(answered.code);
        const approved = await awaitApproval(pending, answered.shared, seedDeviceId, deviceName, controller.signal);
        vk = approved.vk;
        token = approved.token;
      }
      queueSetup({ serverUrl: start.serverUrl, token });
      await app.registerVault(vk, start.username, password);
      setPassword('');
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(signinMessage(cause, t));
    } finally {
      vk?.fill(0);
      if (joining.current === controller) joining.current = null;
      setSigninStage('');
      setBusy('');
    }
  };

  const copyPhrase = async () => {
    const done = await copyText(phrase);
    setCopied(done);
    if (!done) setError(describe(new Error('clipboard'), t));
  };

  // ── Screens ────────────────────────────────────────────────────────────────

  return (
    <div className="onboard">
      <div className="onboard-top">
        <button type="button" className="onboard-brand" onClick={goHome}>
          <YaopMark size={22} />
          <span>{t.app.name}</span>
        </button>
        <span className="spacer" />
        {app.accounts.length > 0 ? (
          <button type="button" className="button" data-variant="ghost" onClick={app.openLogin}>
            {t.onboarding.unlock}
          </button>
        ) : null}
        <Segmented
          size="sm"
          label={t.settings.language}
          value={app.lang}
          onChange={app.setLang}
          options={[{ value: 'es', label: 'ES' }, { value: 'en', label: 'EN' }]}
        />
        <IconButton
          label={t.nav.theme}
          onClick={() => app.setTheme(app.theme === 'light' ? 'dark' : 'light')}
        >
          <Icon name={app.theme === 'light' ? 'sun' : 'moon'} />
        </IconButton>
      </div>

      <main className="onboard-main">
        {step === 'home' ? (
          <section className="onboard-hero anim-fade-up">
            <span className="lock-mark">
              <YaopMark size={56} />
            </span>
            <h1>{t.onboarding.title}</h1>
            <p className="onboard-lead">{t.app.tagline}</p>
            <p className="onboard-sub">{t.onboarding.subtitle}</p>
            <div className="onboard-paths">
              <button type="button" className="onboard-path" onClick={() => setStep('create')}>
                <span className="onboard-path-title">{t.onboarding.create}</span>
                <span className="onboard-path-hint">
                  {serverNeedsSetup ? t.onboarding.localServerHint : t.onboarding.nameLabel}
                </span>
              </button>
              <button type="button" className="onboard-path" onClick={() => setStep('restore')}>
                <span className="onboard-path-title">{t.onboarding.restore}</span>
                <span className="onboard-path-hint">{t.onboarding.restoreHint}</span>
              </button>
              <button type="button" className="onboard-path" onClick={() => setStep('signin')}>
                <span className="onboard-path-title">{t.signin.path}</span>
                <span className="onboard-path-hint">
                  {serverHasAccount ? t.onboarding.localAccountReadyHint : t.signin.pathHint}
                </span>
              </button>
              <button type="button" className="onboard-path" onClick={() => setStep('pair')}>
                <span className="onboard-path-title">{t.onboarding.pair}</span>
                <span className="onboard-path-hint">{t.onboarding.pairHint}</span>
              </button>
            </div>
            <div className="onboard-pills">
              <Pill tone="ok">{t.app.e2ee} · XChaCha20-Poly1305</Pill>
              {serverNeedsSetup ? <Pill active>{t.onboarding.localServerHint}</Pill> : null}
              {serverHasAccount ? <Pill active>{t.onboarding.localAccountReadyHint}</Pill> : null}
            </div>
          </section>
        ) : null}

        {step === 'create' ? (
          <form className="onboard-panel anim-fade-up" onSubmit={(event) => void startCreate(event)}>
            <h2>{t.onboarding.create}</h2>
            <div className="field">
              <label htmlFor="vault-name">{t.onboarding.nameLabel}</label>
              <input
                id="vault-name"
                className="input"
                autoFocus
                value={name}
                placeholder={t.onboarding.namePlaceholder}
                onChange={(event) => setName(event.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <div className="field">
              <label htmlFor="vault-username">{t.onboarding.usernameLabel}</label>
              <input
                id="vault-username"
                className="input"
                value={username}
                placeholder={t.onboarding.usernamePlaceholder}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="vault-password">{t.onboarding.passwordLabel}</label>
                <div className="password-wrap">
                  <input
                    id="vault-password"
                    className={showPassword ? 'input mono' : 'input'}
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    placeholder={serverNeedsSetup ? t.signin.passwordRule : t.onboarding.passwordPlaceholder}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="new-password"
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
              <div className="field">
                <label htmlFor="vault-password-confirm">{t.onboarding.confirmPasswordLabel}</label>
                <input
                  id="vault-password-confirm"
                  className={showPassword ? 'input mono' : 'input'}
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                />
              </div>
            </div>
            <div className="onboard-inline-tools">
              <button type="button" className="button" data-variant="ghost" onClick={generateStrongPassword}>
                {t.signin.generate}
              </button>
            </div>
            <p className="onboard-hint">
              {serverNeedsSetup ? t.onboarding.localAccountSyncHint : t.onboarding.passwordServerHint}
            </p>
            <Actions>
              <button type="button" className="button" data-variant="ghost" onClick={goHome}>
                {t.onboarding.back}
              </button>
              <button type="submit" className="button" disabled={busy !== ''}>
                {t.actions.next}
              </button>
            </Actions>
            <ErrorLine message={error} />
          </form>
        ) : null}

        {step === 'phrase' ? (
          <section className="onboard-panel anim-fade-up">
            <h2>{t.onboarding.passphraseTitle}</h2>
            <ol className="phrase-grid">
              {words.map((word, index) => (
                <li key={`${index}-${word}`} className="phrase-word">
                  <span className="phrase-index mono">{index + 1}</span>
                  <span className="phrase-text">{word}</span>
                </li>
              ))}
            </ol>
            <div className="onboard-warning" role="note">
              {t.onboarding.passphraseWarning}
            </div>
            <Actions>
              <button type="button" className="button" data-variant="ghost" onClick={() => void copyPhrase()}>
                {copied ? t.actions.copied : t.onboarding.copyPhrase}
              </button>
              <button type="button" className="button" data-variant="ghost" onClick={() => downloadRecovery('txt')}>
                {t.onboarding.downloadTxt}
              </button>
              <button type="button" className="button" data-variant="ghost" onClick={() => downloadRecovery('md')}>
                {t.onboarding.downloadMd}
              </button>
              <span className="spacer" />
              <button type="button" className="button" onClick={askWords}>
                {t.actions.next}
              </button>
            </Actions>
            {downloaded ? <p className="onboard-hint" role="status">{t.onboarding.downloaded}</p> : null}
            <ErrorLine message={error} />
          </section>
        ) : null}

        {step === 'confirm' ? (
          <form className="onboard-panel anim-fade-up" onSubmit={confirmWords}>
            <h2>{t.onboarding.confirmTitle}</h2>
            <p className="onboard-hint">{t.onboarding.confirmHint}</p>
            <div className="confirm-grid">
              {positions.map((position, index) => (
                <div className="field" key={position}>
                  <label htmlFor={`word-${position}`}>{t.onboarding.wordN(position + 1)}</label>
                  <input
                    id={`word-${position}`}
                    className="input"
                    autoFocus={index === 0}
                    value={answers[index] ?? ''}
                    aria-invalid={wrong[index] === true}
                    onChange={(event) => {
                      const next = [...answers];
                      next[index] = event.target.value;
                      setAnswers(next);
                      const flags = [...wrong];
                      flags[index] = false;
                      setWrong(flags);
                    }}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </div>
              ))}
            </div>
            <Actions>
              <button type="button" className="button" data-variant="ghost" onClick={() => setStep('phrase')}>
                {t.onboarding.back}
              </button>
              <button type="submit" className="button">
                {t.onboarding.confirmOk}
              </button>
            </Actions>
            <ErrorLine message={error} />
          </form>
        ) : null}

        {step === 'server' ? (
          <form
            className="onboard-panel anim-fade-up"
            onSubmit={(event) => {
              event.preventDefault();
              void openVaultNow(true);
            }}
          >
            <h2>{t.settings.server}</h2>
            {serverNeedsSetup && !manualServer ? (
              <>
                <div className="onboard-ready-box" role="status">
                  <Pill tone="ok">{serverUrl}</Pill>
                  <p className="onboard-hint">{t.onboarding.localSetupReady}</p>
                  <p className="onboard-hint">{t.onboarding.localAccountSyncHint}</p>
                </div>
                <Actions>
                  <button type="button" className="button" data-variant="ghost" onClick={() => void openVaultNow(false)}>
                    {t.onboarding.offline}
                  </button>
                  <button type="submit" className="button" disabled={busy !== ''}>
                    {t.onboarding.localSetupAction}
                  </button>
                </Actions>
                <button type="button" className="onboard-link" onClick={() => setManualServer(true)}>
                  {t.onboarding.useManualToken}
                </button>
              </>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="server-url">{t.onboarding.serverLabel}</label>
                  <input
                    id="server-url"
                    className="input"
                    value={serverUrl}
                    placeholder={t.onboarding.serverPlaceholder}
                    onChange={(event) => setServerUrl(event.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    inputMode="url"
                  />
                </div>
                <div className="field">
                  <label htmlFor="server-token">{t.onboarding.tokenLabel}</label>
                  <input
                    id="server-token"
                    className="input"
                    type="password"
                    value={masterToken}
                    onChange={(event) => setMasterToken(event.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                <Actions>
                  <button type="button" className="button" data-variant="ghost" onClick={() => void openVaultNow(false)}>
                    {t.onboarding.offline}
                  </button>
                  <button
                    type="submit"
                    className="button"
                    disabled={busy !== '' || serverUrl.trim() === '' || masterToken.trim() === ''}
                  >
                    {t.onboarding.connect}
                  </button>
                </Actions>
                {serverNeedsSetup ? (
                  <button type="button" className="onboard-link" onClick={() => setManualServer(false)}>
                    {t.onboarding.useLocalBootstrap}
                  </button>
                ) : null}
              </>
            )}
            <ErrorLine message={error} />
          </form>
        ) : null}

        {step === 'restore' ? (
          <form className="onboard-panel anim-fade-up" onSubmit={(event) => void restore(event)}>
            <h2>{t.onboarding.restoreTitle}</h2>
            <div className="field">
              <div className="field-head">
                <label htmlFor="restore-phrase">{t.onboarding.restoreHint}</label>
                <label className="button" data-variant="ghost">
                  {t.onboarding.loadPhraseFile}
                  <input
                    type="file"
                    accept=".txt,.md,text/plain,text/markdown"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      if (file) void loadPhraseFile(file, setRestoreText);
                    }}
                  />
                </label>
              </div>
              <textarea
                id="restore-phrase"
                className="textarea mono"
                autoFocus
                rows={4}
                value={restoreText}
                onChange={(event) => setRestoreText(event.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>
            <div className="field">
              <label htmlFor="restore-username">{t.onboarding.usernameLabel}</label>
              <input
                id="restore-username"
                className="input"
                value={username}
                placeholder={t.onboarding.usernamePlaceholder}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="restore-password">{t.onboarding.passwordLabel}</label>
                <input
                  id="restore-password"
                  className="input"
                  type="password"
                  value={password}
                  placeholder={t.onboarding.passwordPlaceholder}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                />
              </div>
              <div className="field">
                <label htmlFor="restore-password-confirm">{t.onboarding.confirmPasswordLabel}</label>
                <input
                  id="restore-password-confirm"
                  className="input"
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                />
              </div>
            </div>
            <Actions>
              <button type="button" className="button" data-variant="ghost" onClick={goHome}>
                {t.onboarding.back}
              </button>
              <button
                type="submit"
                className="button"
                disabled={busy !== '' || restoreText.trim() === '' || username.trim() === '' || password === ''}
              >
                {t.onboarding.restoreGo}
              </button>
            </Actions>
            <ErrorLine message={error} />
          </form>
        ) : null}

        {step === 'pair' ? (
          <form className="onboard-panel anim-fade-up" onSubmit={(event) => void pair(event)}>
            <h2>{t.onboarding.pairTitle}</h2>
            <p className="onboard-hint">{t.onboarding.pairHint}</p>
            <div className="field">
              <label htmlFor="pairing-qr">{t.onboarding.pairHint}</label>
              <textarea
                id="pairing-qr"
                className="textarea mono"
                autoFocus
                rows={3}
                value={qrText}
                onChange={(event) => setQrText(event.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            {busy === 'pair' && code !== '' ? (
              <div className="onboard-code" role="status">
                <span className="onboard-hint">{t.onboarding.pairCode}</span>
                <span className="mono onboard-code-value">{code}</span>
                <span className="onboard-hint">{t.onboarding.pairCompare}</span>
              </div>
            ) : busy === 'pair' ? (
              <p className="onboard-hint" role="status">
                {t.onboarding.pairWait}
              </p>
            ) : null}
            <Actions>
              {busy === 'pair' ? (
                <button type="button" className="button" data-variant="ghost" onClick={cancelPairing}>
                  {t.actions.cancel}
                </button>
              ) : (
                <button type="button" className="button" data-variant="ghost" onClick={goHome}>
                  {t.onboarding.back}
                </button>
              )}
              <button
                type="submit"
                className="button"
                disabled={busy !== '' || qrText.trim() === ''}
              >
                {t.onboarding.connect}
              </button>
            </Actions>
            <button type="button" className="onboard-link" onClick={goHome}>
              {t.onboarding.offline}
            </button>
            <ErrorLine message={error} />
          </form>
        ) : null}

        {step === 'signin' ? (
          <form className="onboard-panel anim-fade-up" onSubmit={(event) => void signIn(event)}>
            <h2>{t.signin.title}</h2>
            <p className="onboard-hint">{t.signin.pathHint}</p>
            <div className="field">
              <label htmlFor="signin-server">{t.signin.server}</label>
              <input
                id="signin-server"
                className="input mono"
                autoFocus
                inputMode="url"
                value={serverUrl}
                placeholder="https://"
                onChange={(event) => setServerUrl(event.target.value)}
                autoComplete="url"
                autoCapitalize="none"
                spellCheck={false}
                disabled={busy === 'signin'}
              />
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="signin-username">{t.onboarding.usernameLabel}</label>
                <input
                  id="signin-username"
                  className="input"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={busy === 'signin'}
                />
              </div>
              <div className="field">
                <label htmlFor="signin-password">{t.onboarding.passwordLabel}</label>
                <input
                  id="signin-password"
                  className="input"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  disabled={busy === 'signin'}
                />
              </div>
            </div>
            {signinPhrase !== null ? (
              <div className="field">
                <div className="field-head">
                  <label htmlFor="signin-phrase">{t.signin.phraseLabel}</label>
                  <label className="button" data-variant="ghost">
                    {t.onboarding.loadPhraseFile}
                    <input
                      type="file"
                      accept=".txt,.md,text/plain,text/markdown"
                      className="sr-only"
                      disabled={busy === 'signin'}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        if (file) void loadPhraseFile(file, (extracted) => setSigninPhrase(extracted));
                      }}
                    />
                  </label>
                </div>
                <textarea
                  id="signin-phrase"
                  className="textarea mono"
                  rows={3}
                  value={signinPhrase}
                  onChange={(event) => setSigninPhrase(event.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy === 'signin'}
                />
              </div>
            ) : null}
            {signinStage === 'deriving' ? (
              <p className="onboard-hint" role="status">
                {t.signin.deriving}
              </p>
            ) : null}
            {signinStage === 'waiting' && code !== '' ? (
              <div className="onboard-code" role="status">
                <span className="onboard-hint">{t.signin.code}</span>
                <span className="mono onboard-code-value">{code}</span>
                <span className="onboard-hint">{t.signin.compare}</span>
              </div>
            ) : signinStage === 'waiting' ? (
              <p className="onboard-hint" role="status">
                {t.signin.waiting}
              </p>
            ) : null}
            <Actions>
              {busy === 'signin' ? (
                <button type="button" className="button" data-variant="ghost" onClick={cancelPairing}>
                  {t.actions.cancel}
                </button>
              ) : (
                <button type="button" className="button" data-variant="ghost" onClick={goHome}>
                  {t.onboarding.back}
                </button>
              )}
              <button
                type="submit"
                className="button"
                disabled={busy !== '' || serverUrl.trim() === '' || username.trim() === '' || password === ''}
              >
                {signinPhrase !== null ? t.signin.phraseGo : t.signin.go}
              </button>
            </Actions>
            {signinPhrase === null && busy !== 'signin' ? (
              <button type="button" className="onboard-link" onClick={() => setSigninPhrase('')}>
                {t.signin.usePhrase}
              </button>
            ) : null}
            <ErrorLine message={error} />
          </form>
        ) : null}

        {step === 'pairCredentials' ? (
          <form className="onboard-panel anim-fade-up" onSubmit={(event) => void finishPairCredentials(event)}>
            <h2>{t.onboarding.pairCredentialsTitle}</h2>
            <p className="onboard-hint">{t.onboarding.pairCredentialsHint}</p>
            <div className="field">
              <label htmlFor="pair-username">{t.onboarding.usernameLabel}</label>
              <input
                id="pair-username"
                className="input"
                autoFocus
                value={username}
                placeholder={t.onboarding.usernamePlaceholder}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="pair-password">{t.onboarding.passwordLabel}</label>
                <input
                  id="pair-password"
                  className="input"
                  type="password"
                  value={password}
                  placeholder={t.onboarding.passwordPlaceholder}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                />
              </div>
              <div className="field">
                <label htmlFor="pair-password-confirm">{t.onboarding.confirmPasswordLabel}</label>
                <input
                  id="pair-password-confirm"
                  className="input"
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                />
              </div>
            </div>
            <Actions>
              <button type="button" className="button" data-variant="ghost" onClick={goHome}>
                {t.actions.cancel}
              </button>
              <button
                type="submit"
                className="button"
                disabled={busy !== '' || username.trim() === '' || password === '' || confirmPassword === ''}
              >
                {t.onboarding.restoreGo}
              </button>
            </Actions>
            <ErrorLine message={error} />
          </form>
        ) : null}
      </main>
    </div>
  );
}

// ── Small pieces ─────────────────────────────────────────────────────────────

function Actions({ children }: { children: ReactNode }) {
  return <div className="onboard-actions">{children}</div>;
}

function ErrorLine({ message }: { message: string }) {
  return (
    <p className="onboard-error" role="alert" aria-live="polite">
      {message}
    </p>
  );
}

/** Four distinct 0-based positions, in draw order (crypto random, never Math.random). */
function pickPositions(count: number, size: number): number[] {
  const chosen = new Set<number>();
  const buffer = new Uint32Array(count * 2);
  while (chosen.size < count) {
    globalThis.crypto.getRandomValues(buffer);
    for (const value of buffer) {
      if (chosen.size >= count) break;
      chosen.add(value % size);
    }
  }
  return [...chosen].sort((a, b) => a - b);
}

function matches(answer: string, word: string): boolean {
  return answer.trim().toLowerCase() === word.toLowerCase();
}

/**
 * Seeds the workspace's device id before the vault opens: `/v1/devices/enroll` and the pairing
 * enroll bind the token to this id, and `Workspace.open` reads it from the vault meta.
 */
async function seedDeviceId(vk: Uint8Array): Promise<string> {
  const deviceId = newDeviceId();
  const session = await openVault(vk);
  const db = await VaultDb.open(vaultIdOf(session));
  await db.setMeta('device_id', deviceId);
  db.close();
  closeVault(session);
  return deviceId;
}

function triggerDownload(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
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

/** Clipboard with the non-secure-context fallback (the web client may be served over LAN http). */
async function copyText(text: string): Promise<boolean> {
  try {
    if (globalThis.isSecureContext && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the textarea */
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

/** Failures become one translated line: the technical detail never reaches the screen. */
function describe(cause: unknown, t: ReturnType<typeof useApp>['t']): string {
  if (cause instanceof PairingFlowError) return pairingMessage(cause, t);
  return t.toast.error;
}

function signinMessage(cause: unknown, t: ReturnType<typeof useApp>['t']): string {
  if (cause instanceof LoginFlowError) {
    switch (cause.failure) {
      case 'network':
        return t.toast.offline;
      case 'username':
        return t.signin.errUsername;
      case 'credentials':
        return t.signin.errCredentials;
      case 'rate':
        return t.signin.errRate(Math.max(1, Math.ceil(cause.retryAfter / 60)));
      case 'denied':
        return t.signin.errDenied;
      case 'expired':
        return t.signin.errExpired;
      case 'kdf':
        return t.signin.errKdf;
      default:
        return t.toast.error;
    }
  }
  return describe(cause, t);
}

function pairingMessage(cause: unknown, t: ReturnType<typeof useApp>['t']): string {
  if (cause instanceof PairingFlowError) {
    if (cause.failure === 'network') return t.toast.offline;
    if (cause.failure === 'code') return t.onboarding.mismatch;
  }
  return t.toast.error;
}
