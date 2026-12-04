// Settings › general: language, appearance, auto-lock and a manual sync.

import { useEffect, useState } from 'react';
import { useApp } from '../../state/app';
import { Segmented } from '../../components/Primitives';
import { Row } from './shared';

const AUTO_LOCK_MINUTES = [0, 5, 15, 60];
const DAY_START_HOURS = [0, 1, 2, 3, 4, 5, 6];

export function GeneralSection({ query, onSynced }: { query: string; onSynced: (at: number) => void }) {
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
