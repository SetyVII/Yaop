// Capacities-style Peek Modal: opens an object from a gallery/table/list without losing scroll
// or filters, with `1 / N < >` carousel pagination, Expand to full page, and Open in split pane.

import { useEffect } from 'react';
import { Icon } from '../components/Icon';
import { EditorPage } from '../editor/EditorPage';
import { useApp } from '../state/app';
import './views.css';

export function PeekModal() {
  const app = useApp();
  const { t, peek } = app;

  useEffect(() => {
    if (!peek) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        app.closePeek();
      } else if (event.altKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        app.stepPeek(-1);
      } else if (event.altKey && event.key === 'ArrowRight') {
        event.preventDefault();
        app.stepPeek(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [app, peek]);

  if (!peek || peek.ids.length === 0) return null;
  const idx = Math.max(0, Math.min(peek.index, peek.ids.length - 1));
  const currentId = peek.ids[idx];
  if (!currentId) return null;

  return (
    <div
      className="peek-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.peek.title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) app.closePeek();
      }}
    >
      <div className="peek-dialog">
        <div className="peek-bar">
          <div className="peek-bar-left">
            <button
              type="button"
              className="peek-btn"
              title={t.peek.expand}
              onClick={() => {
                app.closePeek();
                app.openObject(currentId);
              }}
            >
              <Icon name="open" size={14} />
              <span>{t.peek.expand}</span>
            </button>
            <button
              type="button"
              className="peek-btn"
              title={t.nav.splitPane}
              onClick={() => {
                app.closePeek();
                app.openObject(currentId, true);
              }}
            >
              <Icon name="inspector" size={14} />
              <span>{t.nav.splitPane}</span>
            </button>
          </div>

          <div className="peek-bar-right">
            {peek.ids.length > 1 ? (
              <div className="peek-pager">
                <span className="mono peek-count">
                  {idx + 1} / {peek.ids.length}
                </span>
                <button
                  type="button"
                  className="peek-btn"
                  disabled={idx <= 0}
                  aria-label={t.actions.previous}
                  title={t.actions.previous}
                  onClick={() => app.stepPeek(-1)}
                >
                  <Icon name="back" size={14} />
                </button>
                <button
                  type="button"
                  className="peek-btn"
                  disabled={idx >= peek.ids.length - 1}
                  aria-label={t.actions.next}
                  title={t.actions.next}
                  onClick={() => app.stepPeek(1)}
                >
                  <Icon name="forward" size={14} />
                </button>
              </div>
            ) : null}
            <button
              type="button"
              className="peek-btn"
              aria-label={t.actions.close}
              title={t.actions.close}
              onClick={app.closePeek}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        </div>

        <div className="peek-body">
          <EditorPage key={currentId} objectId={currentId} />
        </div>
      </div>
    </div>
  );
}
