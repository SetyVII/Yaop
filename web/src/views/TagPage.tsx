// Tag page (screen 39): `#name` with its objects, its tagged blocks and a breadcrumb back to the
// note each block lives in. Filters: Todo | Objetos | Bloques etiquetados.

import { useMemo, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, Orb } from '../components/Primitives';
import { Icon } from '../components/Icon';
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


  return (
    <div className="page">
      <header className="page-head">
        <span
          className="type-orb tag-hash"
          style={{ background: `var(--pal-${paletteName(entry?.color ?? 'green')})`, color: `var(--pal-${paletteName(entry?.color ?? 'green')}-ink)` }}
          aria-hidden="true"
        >
          #
        </span>
        <div className="titles">
          <h1>
            {clean}
            <span className="count-pill">{`${t.tags.objShort(objects.length)} · ${t.tags.blkShort(blocks.length)}`}</span>
          </h1>
        </div>
        <div className="tools">
          <button type="button" className="button" data-variant="ghost" onClick={() => app.openView('tags')}>
            <Icon name="tags" size={14} /> {t.tags.title}
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              void ws.create({ typeId: 'note' }).then(async (object) => {
                await ws.addTag(object.id, clean);
                app.openObject(object.id);
              });
            }}
          >
            <Icon name="plus" size={14} /> {t.tags.newWith(clean)}
          </button>
        </div>
      </header>

      <div className="toolbar filter-chips" role="radiogroup" aria-label={t.actions.filter}>
        {(['all', 'objects', 'blocks'] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={filter === kind}
            className={`filter-chip${filter === kind ? ' is-active' : ''}`}
            onClick={() => setFilter(kind)}
          >
            <span>{kind === 'all' ? t.views.all : kind === 'objects' ? t.tags.objects : t.tags.taggedBlocks}</span>
            <span className="filter-chip-count">
              {kind === 'all' ? objects.length + blocks.length : kind === 'objects' ? objects.length : blocks.length}
            </span>
          </button>
        ))}
      </div>

      <div className="page-scroll">
        {objects.length === 0 && blocks.length === 0 ? (
          <Empty title={t.tags.empty} hint={t.tags.emptyHint} />
        ) : (
          <>
            {filter !== 'blocks' && objects.length > 0 ? (
              <section className="tag-section">
                <h2 className="section-kicker">{`${t.tags.taggedObjects} (${objects.length})`}</h2>
                <div className="grid-cards lib-grid">
                  {objects.map((object) => (
                    <button
                      key={object.id}
                      type="button"
                      className="card obj-card"
                      onClick={() => app.openObject(object.id)}
                    >
                      <span className={`card-type type-chip-${kindOf(object.type_id)}`}>
                        <span className="card-type-dot" aria-hidden="true" />
                        {ws.typeLabel(object.type_id, lang)}
                      </span>
                      <span className="card-body">
                        <span className="card-title">{object.title || t.editor.untitled}</span>
                        {preview(object) !== '' ? <span className="card-meta tag-preview">{preview(object)}</span> : null}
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
                <h2 className="section-kicker">{`${t.tags.blocksWith(clean)} (${blocks.length})`}</h2>
                <ul className="tag-blocks">
                  {blocks.map((hit) => {
                    const note = ws.get(hit.objectId);
                    return (
                      <li key={`${hit.objectId}:${hit.blockId}`} className="tag-block">
                        <div className="tag-block-head">
                          <Orb kind={kindOf(note?.type_id ?? 'note') as 'note'} size={8} />
                          <span>
                            {t.tags.inNote(note?.title || t.editor.untitled)} · {ws.typeLabel(note?.type_id ?? 'note', lang)}
                          </span>
                          <button type="button" className="tag-goto" onClick={() => app.openObject(hit.objectId)}>
                            {t.tags.goToBlock} <Icon name="open" size={12} />
                          </button>
                        </div>
                        <div className="tag-block-card">
                          <span className="tag-block-text">{blockText(hit, ws)}</span>
                        </div>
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

const KIND_OF: Record<string, string> = {
  journal: 'journal',
  project: 'project',
  task: 'task',
  book: 'book',
  web: 'web',
  person: 'person',
  audio: 'audio',
  image: 'image',
  pdf: 'pdf',
  habit: 'habit',
  tag: 'tag',
};

function kindOf(typeId: string): string {
  return KIND_OF[typeId] ?? 'note';
}
