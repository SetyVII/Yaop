// Manual ordered Collection items section (product §19) inside EditorPage for `type_id === 'collection'`.
// Supports adding objects by search, reordering up/down, opening in Peek, and removing.

import { useMemo, useState } from 'react';
import { Icon, TypeChip } from '../components/Icon';
import type { WireObject } from '../core/model/wireobject';
import { useApp, useWorkspace } from '../state/app';

export function CollectionView({ object, readOnly }: { object: WireObject; readOnly: boolean }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);

  const itemIds = useMemo(() => {
    const raw = object.properties['items'];
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  }, [object.properties]);

  const items = useMemo(
    () => itemIds.map((id) => ws.get(id)).filter((o): o is WireObject => Boolean(o && o.trashed_at === '')),
    [itemIds, ws, app.version],
  );

  const candidates = useMemo(() => {
    if (!open) return [];
    const existing = new Set(itemIds);
    const q = query.trim().toLowerCase();
    return ws
      .all()
      .filter(
        (o) =>
          o.trashed_at === '' &&
          o.id !== object.id &&
          o.properties['is_template'] !== true &&
          !existing.has(o.id) &&
          (q === '' || o.title.toLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [open, itemIds, query, ws, object.id, app.version]);

  const saveItems = (next: string[]) => {
    if (readOnly) return;
    void ws.patch(object.id, (draft) => {
      draft.properties = { ...draft.properties, items: next };
    });
  };

  const move = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= itemIds.length) return;
    const next = [...itemIds];
    const [picked] = next.splice(idx, 1);
    if (!picked) return;
    next.splice(target, 0, picked);
    saveItems(next);
  };

  return (
    <section className="collection-section" aria-label={t.collection.title}>
      <div className="collection-head">
        <span className="mono collection-label">
          {t.collection.title} · {items.length}
        </span>
        {!readOnly ? (
          <div className="collection-add-wrap">
            <input
              className="input collection-search"
              value={query}
              placeholder={t.collection.addPlaceholder}
              onFocus={() => setOpen(true)}
              onBlur={() => window.setTimeout(() => setOpen(false), 160)}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
              }}
            />
            {open && candidates.length > 0 ? (
              <div className="prop-inline-menu">
                {candidates.map((cand) => (
                  <button
                    key={cand.id}
                    type="button"
                    className="menu-item"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      saveItems([...itemIds, cand.id]);
                      setQuery('');
                      setOpen(false);
                    }}
                  >
                    <TypeChip typeId={cand.type_id} size={18} />
                    <span className="menu-title">{cand.title || t.editor.untitled}</span>
                    <span className="menu-hint">{ws.typeLabel(cand.type_id, lang)}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {items.length === 0 ? (
        <p className="muted collection-empty">{t.collection.empty}</p>
      ) : (
        <div className="collection-list">
          {items.map((item, idx) => (
            <div key={item.id} className="collection-row">
              <button
                type="button"
                className="collection-row-main"
                onClick={() => app.openPeek(items.map((x) => x.id), idx)}
              >
                <TypeChip typeId={item.type_id} size={18} />
                <span className="collection-row-title">{item.title || t.editor.untitled}</span>
                <span className="mono collection-row-type">{ws.typeLabel(item.type_id, lang)}</span>
              </button>
              {!readOnly ? (
                <div className="collection-row-actions">
                  <button
                    type="button"
                    className="embed-more"
                    disabled={idx === 0}
                    aria-label={t.editor.moveUp}
                    onClick={() => move(idx, -1)}
                  >
                    <Icon name="arrowUp" size={13} />
                  </button>
                  <button
                    type="button"
                    className="embed-more"
                    disabled={idx === items.length - 1}
                    aria-label={t.editor.moveDown}
                    onClick={() => move(idx, 1)}
                  >
                    <Icon name="arrowDown" size={13} />
                  </button>
                  <button
                    type="button"
                    className="embed-more"
                    aria-label={t.actions.remove}
                    onClick={() => saveItems(itemIds.filter((id) => id !== item.id))}
                  >
                    <Icon name="close" size={13} />
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
