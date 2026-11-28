// Trash (screen 39): the 30-day retention window (product §3.4) with restore and permanent
// deletion behind an explicit confirmation.

import { useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, Modal, Pill } from '../components/Primitives';
import { RETENTION_DAYS } from '../state/workspace';
import { formatDay } from '../i18n';
import type { WireObject } from '../core/model/wireobject';
import { Icon, TypeChip } from '../components/Icon';
import './views.css';

export function TrashView() {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const [confirm, setConfirm] = useState<WireObject | null>(null);
  const items = ws.trashed();

  return (
    <div className="page">
      <header className="page-head">
        <span className="type-orb type-chip-note">
          <Icon name="trash" size={20} />
        </span>
        <div className="titles">
          <h1>{t.trash.title}</h1>
          <span className="sub">{`${t.views.objectsCount(items.length)} · ${t.trash.hint}`}</span>
        </div>
      </header>

      <div className="page-scroll">
        {items.length === 0 ? (
          <Empty title={t.trash.empty} />
        ) : (
          <ul className="trash-list">
            {items.map((object) => {
              const days = daysLeft(object);
              return (
                <li key={object.id} className="trash-row">
                  <TypeChip typeId={object.type_id} size={20} />
                  <div className="trash-main">
                    <span className="trash-title">{object.title || t.editor.untitled}</span>
                    <span className="card-meta">
                      <span className="mono">{ws.typeLabel(object.type_id, lang)}</span>
                      {object.trashed_at !== '' && isDay(object.trashed_at.slice(0, 10)) ? (
                        <span className="mono">
                          · {formatDay(object.trashed_at.slice(0, 10), lang, { weekday: undefined, year: undefined })}
                        </span>
                      ) : null}
                    </span>
                  </div>
                  <Pill tone={days <= 0 ? 'danger' : 'neutral'}>{t.trash.daysLeft(days)}</Pill>
                  <div className="row trash-actions">
                    <button
                      type="button"
                      className="button"
                      data-variant="ghost"
                      onClick={() => {
                        void ws.restore(object.id).then(() => app.toast(t.toast.restored));
                      }}
                    >
                      {t.actions.restore}
                    </button>
                    <button
                      type="button"
                      className="button"
                      data-variant="danger"
                      onClick={() => setConfirm(object)}
                    >
                      {t.trash.deleteForever}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {confirm ? (
        <Modal title={t.trash.deleteForever} onClose={() => setConfirm(null)}>
          <p className="muted">{t.trash.hint}</p>
          <p>
            <strong>{confirm.title || t.editor.untitled}</strong>
          </p>
          <div className="row modal-actions">
            <button type="button" className="button" data-variant="ghost" onClick={() => setConfirm(null)}>
              {t.actions.cancel}
            </button>
            <button
              type="button"
              className="button"
              data-variant="danger"
              onClick={() => {
                void ws.purge(confirm.id).then(() => {
                  app.toast(t.toast.purged);
                  setConfirm(null);
                });
              }}
            >
              {t.actions.confirm}
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function isDay(value: string): boolean {
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value);
}

function daysLeft(object: WireObject): number {
  const when = Date.parse(object.trashed_at);
  if (!Number.isFinite(when)) return RETENTION_DAYS;
  const elapsed = Math.floor((Date.now() - when) / 86_400_000);
  return Math.max(0, RETENTION_DAYS - elapsed);
}
