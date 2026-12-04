// Settings modal (docs/web-plan.md Fase 4 §5, screens 17 · 20 · 36): one search box over four
// sections — vault and account, general, space (types) and integrations.
//
// Everything reads and writes through `useApp()`/`useWorkspace()`: the sync transport is
// `core/sync/client.ts`, the pairing is `views/pairingflow.ts`, the backup container is
// `core/backup/yaop.ts`. This file is the only view that owns a `Workspace` while onboarding is
// gone, so it is also where the queued server token and vault name are flushed.

import { useEffect, useState } from 'react';
import { useApp } from '../state/app';
import { Modal } from '../components/Primitives';
import { Icon, type IconName } from '../components/Icon';
import { flushSetup, takeSetup } from './pairingflow';
import './settings.css';
import { AccountSection } from './settings/AccountSection';
import { GeneralSection } from './settings/GeneralSection';
import { SpaceSection } from './settings/SpaceSection';
import { IntegrationsSection } from './settings/IntegrationsSection';
import { normalize } from './settings/shared';

type SectionId = 'account' | 'general' | 'space' | 'integrations';

const SECTIONS: SectionId[] = ['account', 'general', 'space', 'integrations'];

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
