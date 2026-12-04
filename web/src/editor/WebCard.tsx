// The card of a Web link object inside a note, in the three sizes the paste menu offers:
//
//   compact  — one line: thumbnail, title and host;
//   wide     — cover on the left, title and description, the address underneath (bookmark);
//   full     — cover on top at full width, then the same text (embed `view_mode: full`).
//
// It reads the live object (a row is memoised on its block, so the card subscribes by itself
// and picks up the title, description and cover when a desktop enriches the link). Clicking the
// card opens the object; the ↗ button opens the page in a new tab.

import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Block } from '../core/model/doc';
import { useWorkspace } from '../state/app';
import { assetUrl, mediaIdOf } from '../state/assets';
import { Icon } from '../components/Icon';
import { Orb } from '../components/Primitives';
import { useEditor } from './context';
import { safeHref, webCard } from './weblink';

export type WebCardSize = 'compact' | 'wide' | 'full';

export function WebCard({ block, objectId, size }: { block: Block | null; objectId: string; size: WebCardSize }) {
  const api = useEditor();
  const ws = useWorkspace();
  const object = useSyncExternalStore(
    (listener) => ws.subscribe(listener),
    () => (objectId === '' ? undefined : ws.get(objectId)),
  );
  const card = webCard(block, object ?? null);
  const media = useSyncExternalStore(
    (listener) => ws.subscribe(listener),
    () => (card.coverAsset === '' ? undefined : ws.get(mediaIdOf(card.coverAsset))),
  );
  const [cover, setCover] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setCover(null);
    if (card.coverAsset === '' || !media) return;
    void assetUrl(ws, card.coverAsset).then((url) => {
      if (live) setCover(url);
    });
    return () => {
      live = false;
    };
  }, [ws, card.coverAsset, media]);

  const openExternal = () => {
    const href = safeHref(card.url);
    if (href) window.open(href, '_blank', 'noopener,noreferrer');
  };

  const open = () => {
    if (objectId !== '' && object && objectId !== api.objectId) api.openObject(objectId);
    else openExternal();
  };

  const thumb = cover ? (
    <img className="web-card-cover" src={cover} alt="" draggable={false} />
  ) : size === 'compact' ? (
    <Orb kind="web" size={28} />
  ) : null;

  return (
    <div className="block-card web-card" data-size={size} data-cover={cover ? 'true' : 'false'}>
      <button type="button" className="web-card-body" onClick={open} title={api.t.actions.open}>
        {size === 'full' && cover ? <span className="web-card-hero">{thumb}</span> : null}
        {size !== 'full' && thumb ? <span className="web-card-thumb">{thumb}</span> : null}
        <span className="web-card-text">
          <span className="web-card-title">{card.title}</span>
          {size !== 'compact' && card.description !== '' ? (
            <span className="web-card-desc">{card.description}</span>
          ) : null}
          {size === 'compact' ? <span className="web-card-host">{card.host}</span> : null}
        </span>
      </button>
      {size === 'compact' ? null : (
        <a
          className="web-card-foot"
          href={safeHref(card.url)}
          target="_blank"
          rel="noreferrer noopener"
          title={api.t.editor.bookmarkOpen}
        >
          <Icon name="web" size={14} />
          <span className="web-card-address">
            <span className="web-card-host">{card.host}</span>
            <span className="web-card-path">{card.path}</span>
          </span>
        </a>
      )}
      {card.url === '' ? null : (
        <div className="web-card-actions">
          <button
            type="button"
            className="web-card-btn"
            aria-label={api.t.media.copyUrl}
            title={api.t.media.copyUrl}
            onClick={(event) => {
              event.stopPropagation();
              void navigator.clipboard?.writeText(card.url);
              api.notify(api.t.actions.copied);
            }}
          >
            <Icon name="copy" size={13} />
          </button>
          <a
            className="web-card-btn"
            href={safeHref(card.url)}
            target="_blank"
            rel="noreferrer noopener"
            aria-label={api.t.editor.bookmarkOpen}
            title={api.t.editor.bookmarkOpen}
          >
            <Icon name="external" size={14} />
          </a>
        </div>
      )}
    </div>
  );
}
