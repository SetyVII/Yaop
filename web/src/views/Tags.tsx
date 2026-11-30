// Tag index and manager (screen 40): every `#tag` of the vault with separate object and block
// counters, colour chip, parent, rename, recolour and merge.

import { useMemo, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, Modal } from '../components/Primitives';
import { Icon } from '../components/Icon';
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
  const [selected, setSelected] = useState<string | null>(null);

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

  // Parents first, children right after them (screen 40 shows `#e2ee` then `↳ #e2ee/bip39`).
  const ordered = useMemo(() => {
    const names = new Set(filtered.map((entry) => entry.name));
    const roots = filtered.filter((entry) => entry.parent === '' || !names.has(entry.parent));
    const out: Array<{ entry: TagEntry; depth: number }> = [];
    const walk = (entry: TagEntry, depth: number) => {
      out.push({ entry, depth });
      for (const child of filtered.filter((item) => item.parent === entry.name)) walk(child, depth + 1);
    };
    for (const root of roots) walk(root, 0);
    return out;
  }, [filtered]);
  const current = tags.find((entry) => entry.name === selected) ?? ordered[0]?.entry;

  return (
    <div className="page">
      <header className="page-head">
        <span className="type-orb type-chip-tag">
          <Icon name="tags" size={20} />
        </span>
        <div className="titles">
          <h1>
            {t.tags.title}
            {tags.length > 0 ? <span className="count-pill">{t.tags.summary(tags.length, objectTotal + blockTotal)}</span> : null}
          </h1>
          {tags.length > 0 ? (
            <span className="sub">{`${t.tags.objects}: ${objectTotal} · ${t.tags.blocks}: ${blockTotal}`}</span>
          ) : null}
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
          <div className="tags-layout">
            <div className="table-wrap tags-table-wrap">
              <table className="data-table tag-table">
                <thead>
                  <tr>
                    <th scope="col">{t.tags.title}</th>
                    <th scope="col">{t.tags.objects}</th>
                    <th scope="col">{t.tags.blocks}</th>
                  </tr>
                </thead>
                <tbody className="anim-stagger">
                  {ordered.map(({ entry, depth }) => {
                    const palette = paletteName(entry.color);
                    const blocks = uniqueBlocks(entry).length;
                    return (
                      <tr
                        key={entry.name}
                        className={current?.name === entry.name ? 'is-selected' : undefined}
                        onClick={() => setSelected(entry.name)}
                      >
                        <td>
                          <span className="tag-cell" style={{ paddingLeft: depth * 22 }}>
                            {depth > 0 ? <span className="tag-branch" aria-hidden="true">↳</span> : null}
                            <button
                              type="button"
                              className="tag-chip"
                              style={{ background: `var(--pal-${palette})`, color: `var(--pal-${palette}-ink)` }}
                              onClick={() => setSelected(entry.name)}
                              onDoubleClick={() => app.openView('tag', entry.name)}
                            >
                              <i aria-hidden="true" />#{entry.name}
                            </button>
                          </span>
                        </td>
                        <td className="tag-num">{t.tags.objShort(entry.objects.size)}</td>
                        <td className="tag-num" style={blocks > 0 ? { color: `var(--pal-${palette}-ink)` } : undefined}>
                          {t.tags.blkShort(blocks)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {current ? (
              <aside className="tag-inspector" key={current.name}>
                <div className="tag-inspector-head">
                  <span
                    className="tag-chip"
                    style={{ background: `var(--pal-${paletteName(current.color)})`, color: `var(--pal-${paletteName(current.color)}-ink)` }}
                  >
                    <i aria-hidden="true" />#{current.name}
                  </span>
                  <span className="kicker">{t.tags.edit}</span>
                </div>

                <div className="field">
                  <label>{t.tags.name}</label>
                  <button type="button" className="input tag-name-button" onClick={() => setDialog({ kind: 'rename', name: current.name })}>
                    {current.name}
                    <Icon name="edit" size={13} />
                  </button>
                </div>

                <div className="field">
                  <label>{t.tags.color}</label>
                  <div className="tag-swatches">
                    {STANDARD_PALETTE.map((name) => (
                      <button
                        key={name}
                        type="button"
                        className={`tag-swatch${paletteName(current.color) === paletteName(name) ? ' is-active' : ''}`}
                        aria-label={name}
                        title={name}
                        style={{ background: `var(--pal-${paletteName(name)}-ink)` }}
                        onClick={() => void ws.setTagMeta(current.name, { color: name })}
                      />
                    ))}
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="tag-parent">{t.tags.parent}</label>
                  <select
                    id="tag-parent"
                    className="select"
                    value={current.parent}
                    onChange={(event) => void ws.setTagMeta(current.name, { parent: event.target.value })}
                  >
                    <option value="">{t.tags.root}</option>
                    {tags
                      .filter((option) => option.name !== current.name)
                      .map((option) => (
                        <option key={option.name} value={option.name}>
                          #{option.name}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="tag-stats">
                  <span>
                    <strong>{current.objects.size}</strong>
                    {t.tags.objects}
                  </span>
                  <span>
                    <strong style={{ color: `var(--pal-${paletteName(current.color)}-ink)` }}>{uniqueBlocks(current).length}</strong>
                    {t.tags.blocks}
                  </span>
                  <span>
                    <strong>{current.objects.size + uniqueBlocks(current).length}</strong>
                    {t.tags.total}
                  </span>
                </div>

                <button type="button" className="button tag-open" onClick={() => app.openView('tag', current.name)}>
                  {t.tags.openPage(current.name)} <Icon name="open" size={14} />
                </button>
                <button
                  type="button"
                  className="button"
                  data-variant="ghost"
                  onClick={() => setDialog({ kind: 'merge', name: current.name })}
                >
                  {t.tags.mergeWith}
                </button>
              </aside>
            ) : null}
          </div>
        )}
      </div>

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
