// Dedicated Weblink Hero & optional Split Preview pane (Capacities-style):
// - Prominent URL bar with domain, 1-click Copy URL, Open external, Refresh OG, and Split toggle.
// - Safe opt-in video embed (YouTube / Vimeo nocookie iframe) when the user explicitly activates
//   Split mode, respecting YAOP's zero-unexpected-third-party-requests posture.

import { useState } from 'react';
import { AssetImage } from '../components/AssetImage';
import { Icon } from '../components/Icon';
import { Orb } from '../components/Primitives';
import { asString } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { useApp, useWorkspace } from '../state/app';
import { assetIdOfObject } from '../state/assets';
import { enrichWebLink } from '../state/linkpreview';
import { bareHost, pathOf, safeHref } from './weblink';

/** Returns a privacy-enhanced embed URL for YouTube/Vimeo links, or `null` for standard pages. */
export function videoEmbedUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      const v = u.searchParams.get('v');
      if (v) return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v)}`;
      const shorts = /^\/shorts\/([^/?#]+)/.exec(u.pathname);
      if (shorts?.[1]) return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(shorts[1])}`;
    }
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      if (id) return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}`;
    }
    if (host === 'vimeo.com') {
      const m = /^\/(\d+)/.exec(u.pathname);
      if (m?.[1]) return `https://player.vimeo.com/video/${m[1]}?dnt=1`;
    }
  } catch {
    return null;
  }
  return null;
}

export function WeblinkHero({
  object,
  splitOpen,
  onToggleSplit,
}: {
  object: WireObject;
  splitOpen: boolean;
  onToggleSplit: () => void;
}) {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const [refreshing, setRefreshing] = useState(false);

  const url = asString(object.properties['url']).trim();
  if (url === '') return null;
  const host = bareHost(url);
  const path = pathOf(url);

  const copyUrl = () => {
    void navigator.clipboard?.writeText(url);
    app.toast(t.actions.copied);
  };

  const refreshOg = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await enrichWebLink(ws, object.id, url, { force: true });
      app.toast(t.toast.saved);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="weblink-hero">
      <a className="weblink-hero-url" href={safeHref(url)} target="_blank" rel="noreferrer noopener" title={url}>
        <Icon name="web" size={15} />
        <span className="weblink-hero-host">{host}</span>
        {path !== '' ? <span className="weblink-hero-path">{path}</span> : null}
      </a>
      <div className="weblink-hero-actions">
        <button type="button" className="weblink-hero-btn" title={t.media.copyUrl} onClick={copyUrl}>
          <Icon name="copy" size={13} />
          <span>{t.actions.copy}</span>
        </button>
        <a
          className="weblink-hero-btn"
          href={safeHref(url)}
          target="_blank"
          rel="noreferrer noopener"
          title={t.editor.bookmarkOpen}
        >
          <Icon name="external" size={13} />
          <span>{t.actions.open}</span>
        </a>
        <button
          type="button"
          className="weblink-hero-btn"
          disabled={refreshing}
          title={t.editor.refreshPreview}
          onClick={() => void refreshOg()}
        >
          <Icon name="sync" size={13} className={refreshing ? 'spin' : undefined} />
        </button>
        <button
          type="button"
          className={`weblink-hero-btn${splitOpen ? ' is-active' : ''}`}
          title={t.media.splitPreview}
          onClick={onToggleSplit}
        >
          <Icon name="inspector" size={13} />
          <span>{t.media.splitPreview}</span>
        </button>
      </div>
    </div>
  );
}

export function WeblinkSplitPane({ object, onClose }: { object: WireObject; onClose: () => void }) {
  const { t } = useApp();
  const url = asString(object.properties['url']).trim();
  const description = asString(object.properties['description']);
  const coverAsset = assetIdOfObject(object);
  const embed = videoEmbedUrl(url);
  const [embedApproved, setEmbedApproved] = useState(false);

  return (
    <div className="weblink-split-pane">
      <div className="weblink-split-head">
        <span className="mono weblink-split-host">{bareHost(url)}</span>
        <a className="weblink-hero-btn" href={safeHref(url)} target="_blank" rel="noreferrer noopener">
          <Icon name="external" size={13} />
          <span>{t.editor.bookmarkOpen}</span>
        </a>
        <button type="button" className="weblink-hero-btn" aria-label={t.actions.close} onClick={onClose}>
          <Icon name="close" size={13} />
        </button>
      </div>

      <div className="weblink-split-body">
        {embed && embedApproved ? (
          <iframe
            className="weblink-split-iframe"
            src={embed}
            title={object.title || bareHost(url)}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            sandbox="allow-scripts allow-same-origin allow-presentation"
          />
        ) : (
          <div className="weblink-split-card">
            {coverAsset !== '' ? (
              <AssetImage
                assetId={coverAsset}
                alt={object.title || bareHost(url)}
                className="weblink-split-cover"
                fallback={<Orb kind="web" size={48} />}
              />
            ) : (
              <Orb kind="web" size={48} />
            )}
            <h3>{object.title || bareHost(url)}</h3>
            {description !== '' ? <p className="muted">{description}</p> : null}
            <div className="weblink-split-cta">
              {embed ? (
                <button
                  type="button"
                  className="button"
                  data-variant="primary"
                  onClick={() => setEmbedApproved(true)}
                >
                  <Icon name="play" size={14} /> {t.media.loadVideoPlayer}
                </button>
              ) : null}
              <a className="button" href={safeHref(url)} target="_blank" rel="noreferrer noopener">
                <Icon name="external" size={14} /> {t.editor.bookmarkOpen}
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
