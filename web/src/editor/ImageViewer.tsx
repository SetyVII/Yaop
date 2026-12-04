// Dedicated Lightbox stage for Image objects (Capacities + Desktop Noir parity):
// - Zoom controls (-, %, +, Fit), prev/next navigation across vault images (`1 / N`),
// - Technical metadata `(i)` popover (dimensions, created date, source URL),
// - Toggleable notes drawer (`Ocultar notas` / `Mostrar notas`).

import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { Orb, Popover } from '../components/Primitives';
import { asString } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { formatDay } from '../i18n';
import { useApp, useWorkspace } from '../state/app';
import { assetUrl } from '../state/assets';
import { safeHref } from './weblink';

export interface ImageViewerProps {
  object: WireObject;
  assetId: string;
  notesOpen: boolean;
  onToggleNotes: () => void;
}

export function ImageViewer({ object, assetId, notesOpen, onToggleNotes }: ImageViewerProps) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;

  const [src, setSrc] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [infoAnchor, setInfoAnchor] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let live = true;
    setSrc(null);
    setDims(null);
    setZoom(1);
    if (assetId === '') return;
    void assetUrl(ws, assetId).then((url) => {
      if (live) setSrc(url);
    });
    return () => {
      live = false;
    };
  }, [ws, assetId]);

  const allImages = useMemo(
    () =>
      ws
        .ofType('image')
        .filter((img) => img.trashed_at === '')
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
    [ws, app.version],
  );

  const index = allImages.findIndex((img) => img.id === object.id);
  const prevImg = index > 0 ? allImages[index - 1] : undefined;
  const nextImg = index >= 0 && index + 1 < allImages.length ? allImages[index + 1] : undefined;

  const clampZoom = (next: number) => Math.max(0.25, Math.min(3, Math.round(next * 100) / 100));
  const sourceUrl = asString(object.properties['source_url']) || asString(object.properties['url']);

  return (
    <div className="img-lightbox">
      <div className="img-lightbox-bar">
        <div className="img-lightbox-group">
          <button
            type="button"
            className="img-lb-btn"
            disabled={!prevImg}
            aria-label={t.actions.previous}
            title={t.actions.previous}
            onClick={() => prevImg && app.openObject(prevImg.id)}
          >
            <Icon name="back" size={14} />
          </button>
          {index >= 0 ? (
            <span className="img-lb-counter mono">
              {index + 1} / {allImages.length}
            </span>
          ) : null}
          <button
            type="button"
            className="img-lb-btn"
            disabled={!nextImg}
            aria-label={t.actions.next}
            title={t.actions.next}
            onClick={() => nextImg && app.openObject(nextImg.id)}
          >
            <Icon name="forward" size={14} />
          </button>
        </div>

        <div className="img-lightbox-group">
          <button
            type="button"
            className="img-lb-btn"
            aria-label={t.media.zoomOut}
            title={t.media.zoomOut}
            onClick={() => setZoom((z) => clampZoom(z - 0.25))}
          >
            −
          </button>
          <button
            type="button"
            className="img-lb-btn mono"
            title={t.media.resetZoom}
            onClick={() => setZoom(1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="img-lb-btn"
            aria-label={t.media.zoomIn}
            title={t.media.zoomIn}
            onClick={() => setZoom((z) => clampZoom(z + 0.25))}
          >
            +
          </button>
        </div>

        <div className="img-lightbox-group">
          <button
            type="button"
            className="img-lb-btn"
            aria-label={t.media.info}
            title={t.media.info}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setInfoAnchor({ x: Math.max(8, box.right - 240), y: box.bottom + 6 });
            }}
          >
            i
          </button>
          <button
            type="button"
            className="img-lb-btn img-lb-toggle"
            onClick={onToggleNotes}
          >
            <Icon name="inspector" size={14} />
            <span>{notesOpen ? t.media.hideNotes : t.media.showNotes}</span>
          </button>
        </div>
      </div>

      <div className="img-lightbox-stage">
        {src ? (
          <img
            src={src}
            alt={object.title || t.blocks.image}
            className="img-lightbox-img"
            style={{ transform: `scale(${zoom})` }}
            draggable={false}
            onLoad={(event) => {
              const el = event.currentTarget;
              if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                setDims({ w: el.naturalWidth, h: el.naturalHeight });
              }
            }}
          />
        ) : (
          <Orb kind="image" size={56} />
        )}
      </div>

      {infoAnchor ? (
        <Popover anchor={infoAnchor} onClose={() => setInfoAnchor(null)} width={240}>
          <div className="img-info-pop">
            <div className="menu-label">{t.media.info}</div>
            <div className="img-info-row">
              <span className="muted">{t.media.dimensions}</span>
              <span className="mono">{dims ? `${dims.w} × ${dims.h} px` : '—'}</span>
            </div>
            {object.created_at ? (
              <div className="img-info-row">
                <span className="muted">{t.editor.created}</span>
                <span className="mono">
                  {formatDay(object.created_at.slice(0, 10), lang, { weekday: undefined, year: 'numeric' })}
                </span>
              </div>
            ) : null}
            {sourceUrl !== '' ? (
              <div className="img-info-row">
                <span className="muted">{t.media.source}</span>
                <a href={safeHref(sourceUrl)} target="_blank" rel="noreferrer noopener" className="img-info-link">
                  {sourceUrl}
                </a>
              </div>
            ) : null}
          </div>
        </Popover>
      ) : null}
    </div>
  );
}
