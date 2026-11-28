// Tag index and manager (screen 40): every `#tag` of the vault with separate object and block
// counters, colour chip, parent, rename, recolour and merge.

import { useMemo, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, Modal, Orb, Popover } from '../components/Primitives';
import { STANDARD_PALETTE, paletteName } from '../core/model/typedef';
import type { TagEntry } from '../state/workspace';
import './views.css';

type Dialog =
  | { kind: 'rename'; name: string }
  | { kind: 'merge'; name: string }
  | null;

export function TagsView() {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [palette, setPalette] = useState<{ name: string; x: number; y: number } | null>(null);

  const tags = useMemo(() => {
    const index = ws.tagIndex();
    return [...index.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [ws, app.version]);

  const filtered = tags.filter((entry) => entry.name.toLowerCase().includes(query.trim().toLowerCase()));

  const objectTotal = useMemo(() => {
    const ids = new Set<string>();
    for (const entry of tags) for (const id of entry.objects) ids.add(id);
    return ids.size;
  }, [tags]);

  const blockTotal = useMemo(() => {
    const keys = new Set<string>();
    for (const entry of tags) {
      for (const hit of entry.blocks) keys.add(`${entry.name}:${hit.objectId}:${hit.blockId}`);
    }
    return keys.size;
  }, [tags]);

  const setColor = (name: string, color: string) => {
    setPalette(null);
    void ws.setTagMeta(name, { color });
  };

  return (
    <div className="page">
      <header className="page-head">
        <span className="type-orb">
          <Orb kind="tag" size={40} />
        </span>
        <div className="titles">
          <h1>{t.tags.title}</h1>
          <span className="sub">
            {`${t.tags.objects}: ${objectTotal} · ${t.tags.blocks}: ${blockTotal}`}
          </span>
        </div>
        <div className="tools">
          <input
            className="input toolbar-search"
            value={query}
            placeholder={t.nav.search}
            aria-label={t.nav.search}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </header>

      <div className="page-scroll">
        {tags.length === 0 ? (
          <Empty title={t.tags.empty} hint={t.tags.emptyHint} />
        ) : filtered.length === 0 ? (
          <Empty title={t.views.noResults} hint={t.views.noResultsHint} />
        ) : (
          <div className="table-wrap">
            <table className="data-table tag-table">
              <thead>
                <tr>
                  <th scope="col">{t.tags.name}</th>
                  <th scope="col">{t.tags.color}</th>
                  <th scope="col">{t.tags.parent}</th>
                  <th scope="col">{t.tags.objects}</th>
                  <th scope="col">{t.tags.blocks}</th>
                  <th scope="col">
                    <span className="sr-only">{t.actions.more}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((entry) => (
                  <tr key={entry.name}>
                    <td>
                      <button type="button" className="cell-title" onClick={() => app.openView('tag', entry.name)}>
                        <span
                          className="tag-dot"
                          style={{ background: `var(--pal-${paletteName(entry.color)})` }}
                          aria-hidden="true"
                        />
                        #{entry.name}
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="color-chip"
                        aria-label={t.tags.color}
                        title={t.tags.color}
                        style={{ background: `var(--pal-${paletteName(entry.color)})`, color: `var(--pal-${paletteName(entry.color)}-ink)` }}
                        onClick={(event) => {
                          const rect = event.currentTarget.getBoundingClientRect();
                          setPalette({ name: entry.name, x: rect.left, y: rect.bottom + 6 });
                        }}
                      >
                        {entry.color}
                      </button>
                    </td>
                    <td>
                      <select
                        className="select inline-select"
                        value={entry.parent}
                        aria-label={t.tags.parent}
                        onChange={(event) => void ws.setTagMeta(entry.name, { parent: event.target.value })}
                      >
                        <option value="">—</option>
                        {tags
                          .filter((option) => option.name !== entry.name)
                          .map((option) => (
                            <option key={option.name} value={option.name}>
                              #{option.name}
                            </option>
                          ))}
                      </select>
                    </td>
                    <td className="mono">{entry.objects.size}</td>
                    <td className="mono">{uniqueBlocks(entry).length}</td>
                    <td>
                      <div className="row tag-actions">
                        <button type="button" className="link" onClick={() => setDialog({ kind: 'rename', name: entry.name })}>
                          {t.actions.rename}
                        </button>
                        <button type="button" className="link" onClick={() => setDialog({ kind: 'merge', name: entry.name })}>
                          {t.tags.merge}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {palette ? (
        <Popover anchor={{ x: palette.x, y: palette.y }} onClose={() => setPalette(null)} width={220}>
          <div className="menu-label">{t.tags.color}</div>
          <div className="swatches">
            {STANDARD_PALETTE.map((name) => (
              <button
                key={name}
                type="button"
                className="swatch"
                aria-label={name}
                title={name}
                style={{ background: `var(--pal-${paletteName(name)})` }}
                onClick={() => setColor(palette.name, name)}
              />
            ))}
          </div>
        </Popover>
      ) : null}

      {dialog?.kind === 'rename' ? (
        <RenameDialog key={dialog.name} name={dialog.name} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'merge' ? (
        <MergeDialog key={dialog.name} name={dialog.name} tags={tags} onClose={() => setDialog(null)} />
      ) : null}
    </div>
  );
}

function RenameDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const [value, setValue] = useState(name);
  const clean = value.replace(/^#/, '').trim();
  return (
    <Modal
      title={t.actions.rename}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button" data-variant="ghost" onClick={onClose}>
            {t.actions.cancel}
          </button>
          <button
            type="button"
            className="button"
            disabled={clean === '' || clean === name}
            onClick={() => {
              void ws.renameTag(name, clean).then(() => {
                app.toast(t.toast.saved);
                onClose();
              });
            }}
          >
            {t.actions.save}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">{t.tags.name}</span>
        <input className="input" value={value} onChange={(event) => setValue(event.target.value)} />
      </label>
    </Modal>
  );
}

function MergeDialog({ name, tags, onClose }: { name: string; tags: TagEntry[]; onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const others = tags.filter((entry) => entry.name !== name);
  const [target, setTarget] = useState(others[0]?.name ?? '');
  return (
    <Modal
      title={`${t.tags.merge} #${name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button" data-variant="ghost" onClick={onClose}>
            {t.actions.cancel}
          </button>
          <button
            type="button"
            className="button"
            disabled={target === ''}
            onClick={() => {
              void ws.renameTag(name, target).then(() => {
                app.toast(t.toast.tagMerged);
                onClose();
              });
            }}
          >
            {t.actions.confirm}
          </button>
        </>
      }
    >
      <p className="muted">{t.tags.mergeHint}</p>
      <label className="field">
        <span className="field-label">{t.tags.merge}</span>
        <select className="select" value={target} onChange={(event) => setTarget(event.target.value)}>
          {others.map((entry) => (
            <option key={entry.name} value={entry.name}>
              #{entry.name}
            </option>
          ))}
        </select>
      </label>
    </Modal>
  );
}

function uniqueBlocks(entry: TagEntry): Array<{ objectId: string; blockId: string }> {
  const seen = new Set<string>();
  const out: Array<{ objectId: string; blockId: string }> = [];
  for (const hit of entry.blocks) {
    const key = `${hit.objectId}:${hit.blockId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ objectId: hit.objectId, blockId: hit.blockId });
  }
  return out;
}
