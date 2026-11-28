// Tag page (screen 39): `#name` with its objects, its tagged blocks and a breadcrumb back to the
// note each block lives in. Filters: Todo | Objetos | Bloques etiquetados.

import { useMemo, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, Orb } from '../components/Primitives';
import { paletteName } from '../core/model/typedef';
import type { Json, JsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import './views.css';

type Filter = 'all' | 'objects' | 'blocks';

interface BlockHit {
  objectId: string;
  blockId: string;
  text: string;
}

export function TagPage({ name }: { name: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const [filter, setFilter] = useState<Filter>('all');
  const clean = name.replace(/^#/, '').trim();

  const entry = ws.tagIndex().get(clean);
  const objects = useMemo(() => {
    if (!entry) return [];
    return [...entry.objects]
      .map((id) => ws.get(id))
      .filter((object): object is WireObject => Boolean(object))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [ws, entry?.name, app.version]);

  const blocks = useMemo<BlockHit[]>(() => {
    if (!entry) return [];
    const seen = new Set<string>();
    const out: BlockHit[] = [];
    for (const hit of entry.blocks) {
      const key = `${hit.objectId}:${hit.blockId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ objectId: hit.objectId, blockId: hit.blockId, text: hit.text });
    }
    return out;
  }, [entry, app.version]);

  const color = paletteName(entry?.color ?? 'gray');

  return (
    <div className="page">
      <header className="page-head">
        <span
          className="tag-orb"
          style={{ background: `var(--pal-${color})`, color: `var(--pal-${color}-ink)` }}
          aria-hidden="true"
        >
          #
        </span>
        <div className="titles">
          <h1>#{clean}</h1>
          <span className="sub">
            {`${t.tags.objects}: ${objects.length} · ${t.tags.blocks}: ${blocks.length}`}
          </span>
        </div>
        <div className="tools">
          <button type="button" className="button" data-variant="ghost" onClick={() => app.openView('tags')}>
            {t.tags.title}
          </button>
        </div>
      </header>

      <div className="toolbar">
        <div className="segmented" role="group" aria-label={t.actions.filter}>
          {(['all', 'objects', 'blocks'] as const).map((kind) => (
            <button key={kind} type="button" aria-pressed={filter === kind} onClick={() => setFilter(kind)}>
              {kind === 'all' ? t.views.all : kind === 'objects' ? t.tags.objects : t.tags.taggedBlocks}
            </button>
          ))}
        </div>
      </div>

      <div className="page-scroll">
        {objects.length === 0 && blocks.length === 0 ? (
          <Empty title={t.tags.empty} hint={t.tags.emptyHint} />
        ) : (
          <>
            {filter !== 'blocks' && objects.length > 0 ? (
              <section className="tag-section">
                {filter === 'all' ? <h2 className="kicker">{t.tags.objects}</h2> : null}
                <div className="grid-cards">
                  {objects.map((object) => (
                    <button
                      key={object.id}
                      type="button"
                      className="card obj-card"
                      onClick={() => app.openObject(object.id)}
                    >
                      {preview(object) !== '' ? <span className="card-preview">{preview(object)}</span> : null}
                      <span className="card-body">
                        <span className="card-title">{object.title || t.editor.untitled}</span>
                        <span className="card-meta mono">{ws.typeLabel(object.type_id, lang)}</span>
                        <span className="obj-tags">
                          {tagsOf(object).slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="tag-pill mini"
                              style={{
                                background: `var(--pal-${paletteName(ws.tagIndex().get(tag)?.color ?? 'gray')})`,
                                color: `var(--pal-${paletteName(ws.tagIndex().get(tag)?.color ?? 'gray')}-ink)`,
                              }}
                            >
                              #{tag}
                            </span>
                          ))}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {filter !== 'objects' && blocks.length > 0 ? (
              <section className="tag-section">
                {filter === 'all' ? <h2 className="kicker">{t.tags.taggedBlocks}</h2> : null}
                <ul className="tag-blocks">
                  {blocks.map((hit) => {
                    const note = ws.get(hit.objectId);
                    return (
                      <li key={`${hit.objectId}:${hit.blockId}`} className="tag-block">
                        <div className="tag-block-main">
                          <span className="tag-block-text">{blockText(hit, ws)}</span>
                          <button
                            type="button"
                            className="crumb"
                            onClick={() => app.openObject(hit.objectId)}
                            aria-label={t.tags.goToBlock}
                          >
                            <Orb kind="note" size={12} />
                            <span>{note?.title || t.editor.untitled}</span>
                            <span aria-hidden="true">↗</span>
                          </button>
                        </div>
                        <button type="button" className="link" onClick={() => app.openObject(hit.objectId)}>
                          {t.tags.goToBlock}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function blockText(hit: BlockHit, ws: ReturnType<typeof useWorkspace>): string {
  const object = ws.get(hit.objectId);
  const blocks = Array.isArray(object?.properties['blocks']) ? object?.properties['blocks'] : [];
  for (const block of blocks) {
    if (!isObject(block)) continue;
    if (String(block['id'] ?? '') !== hit.blockId) continue;
    const text = typeof block['text'] === 'string' && block['text'] !== '' ? block['text'] : runsText(block);
    if (text.trim() !== '') return text.trim();
  }
  return hit.text;
}

function tagsOf(object: WireObject): string[] {
  const value = object.properties['tags'];
  if (Array.isArray(value)) return value.filter((tag): tag is string => typeof tag === 'string');
  return typeof value === 'string' && value !== '' ? [value] : [];
}

function preview(object: WireObject): string {
  const blocks = Array.isArray(object.properties['blocks']) ? object.properties['blocks'] : [];
  for (const block of blocks) {
    if (!isObject(block)) continue;
    const text = typeof block['text'] === 'string' ? block['text'] : runsText(block);
    if (text.trim() !== '') return text.trim().slice(0, 160);
  }
  return '';
}

function runsText(block: JsonObject): string {
  const runs = Array.isArray(block['runs']) ? block['runs'] : [];
  return runs
    .map((run) =>
      isObject(run) && typeof run['text'] === 'string' ? run['text'] : '',
    )
    .join('');
}

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
