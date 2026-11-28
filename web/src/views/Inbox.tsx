// "Por revisar" inbox (screen 24): web links whose `properties.reviewed` is not true, filter
// chips, a one-click reviewed action and the split lightbox (2 / 30 ‹ ›) with the viewer on the
// left and an editable sheet on the right.

import { useMemo, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, IconButton, Modal, Orb, Pill, TagPill } from '../components/Primitives';
import { paletteName, propertyLabel } from '../core/model/typedef';
import type { Json, JsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import './views.css';

type Filter = 'pending' | 'reviewed' | 'article' | 'video' | 'podcast';

const CATEGORY_OF: Record<'article' | 'video' | 'podcast', string> = {
  article: 'article',
  video: 'video',
  podcast: 'podcast',
};

export function InboxView() {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const [filter, setFilter] = useState<Filter>('pending');
  const [openId, setOpenId] = useState<string | null>(null);

  const typeDef = ws.typeDef('web');
  const urlProperty = typeDef?.properties.find((property) => property.key === 'url');

  const web = useMemo(
    () => ws.ofType('web').sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
    [ws, app.version],
  );

  const pending = web.filter((object) => object.properties['reviewed'] !== true);
  const reviewed = web.filter((object) => object.properties['reviewed'] === true);

  const queue = useMemo(() => {
    if (filter === 'pending') return pending;
    if (filter === 'reviewed') return reviewed;
    const category = CATEGORY_OF[filter];
    return web.filter((object) => object.properties['category'] === category);
  }, [filter, web, pending, reviewed]);

  const open = openId ? ws.get(openId) : undefined;
  const index = open ? queue.findIndex((object) => object.id === open.id) : -1;

  const markReviewed = (object: WireObject, value = true) => {
    void ws.patch(object.id, (draft) => {
      draft.properties = { ...draft.properties, reviewed: value };
    });
  };

  const countCategory = (category: string): number =>
    web.filter((object) => object.properties['category'] === category).length;

  const chips: Array<{ id: Filter; label: string; count: number }> = [
    { id: 'pending', label: t.views.reviewPending, count: pending.length },
    { id: 'reviewed', label: t.views.reviewed, count: reviewed.length },
    { id: 'article', label: t.views.article, count: countCategory('article') },
    { id: 'video', label: t.views.video, count: countCategory('video') },
    { id: 'podcast', label: t.views.podcast, count: countCategory('podcast') },
  ];

  const step = (direction: 1 | -1) => {
    if (index < 0) return;
    const next = queue[index + direction];
    if (next) setOpenId(next.id);
  };

  return (
    <div className="page">
      <header className="page-head">
        <span className="type-orb">
          <Orb kind="web" size={40} />
        </span>
        <div className="titles">
          <h1>{t.nav.review}</h1>
          <span className="sub">{`${t.views.reviewQueue} · ${t.views.objectsCount(pending.length)}`}</span>
        </div>
      </header>

      <div className="toolbar inbox-chips" role="group" aria-label={t.actions.filter}>
        {chips.map((chip) => (
          <Pill
            key={chip.id}
            as="button"
            active={filter === chip.id}
            onClick={() => setFilter(chip.id)}
            aria-pressed={filter === chip.id}
          >
            {chip.label}
            <span className="mono">{chip.count}</span>
          </Pill>
        ))}
      </div>

      <div className="page-scroll">
        {queue.length === 0 ? (
          <Empty title={filter === 'reviewed' ? t.views.empty : t.views.noResults} hint={t.views.noResultsHint} />
        ) : (
          <div className="grid-cards inbox-grid">
            {queue.map((object) => (
              <article key={object.id} className="card inbox-card">
                <button type="button" className="inbox-open" onClick={() => setOpenId(object.id)}>
                  <span className="media web-cover">{t.views.noCover}</span>
                  <span className="card-body">
                    <span className="card-title">{object.title || t.editor.untitled}</span>
                    <span className="card-meta web-line">
                      <span className="favicon" aria-hidden="true">
                        {(domainOf(object).charAt(0) || '·').toUpperCase()}
                      </span>
                      <span className="domain mono">{domainOf(object)}</span>
                      <span aria-hidden="true">↗</span>
                    </span>
                    <span className="obj-tags">
                      {categoryLabel(object, lang, typeDef) !== '' ? (
                        <span className="pill">{categoryLabel(object, lang, typeDef)}</span>
                      ) : null}
                      {tagsOf(object)
                        .slice(0, 2)
                        .map((name) => (
                          <span key={name} className="mono task-tag">
                            #{name}
                          </span>
                        ))}
                    </span>
                  </span>
                </button>
                <div className="inbox-actions">
                  {object.properties['reviewed'] === true ? (
                    <Pill tone="ok">{t.views.reviewed}</Pill>
                  ) : (
                    <button type="button" className="button" data-variant="ghost" onClick={() => markReviewed(object)}>
                      ✓ {t.actions.review}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {open ? (
        <Modal wide title={open.title || t.editor.untitled} onClose={() => setOpenId(null)}>
          <div className="lightbox" key={open.id}>
            <div className="lightbox-viewer">
              {open.properties['category'] === 'video' || open.properties['category'] === 'podcast' ? (
                <div className="player">
                  <span aria-hidden="true" className="player-glyph">
                    ▶
                  </span>
                  <Orb kind="audio" size={56} />
                  <span className="mono">{categoryLabel(open, lang, typeDef)}</span>
                </div>
              ) : (
                <div className="reader">
                  <h3>{open.title || t.editor.untitled}</h3>
                  <p className="mono reader-domain">{domainOf(open)}</p>
                  <p className="reader-url">{str(open.properties['url'])}</p>
                  <ul className="reader-lines">
                    {blockLines(open)
                      .slice(0, 8)
                      .map((line, position) => (
                        <li key={position}>{line}</li>
                      ))}
                  </ul>
                  {blockLines(open).length === 0 ? <p className="muted">{t.views.empty}</p> : null}
                </div>
              )}
              <div className="lightbox-pager">
                <IconButton label={t.actions.previous} onClick={() => step(-1)} disabled={index <= 0}>
                  ‹
                </IconButton>
                <span className="mono">{`${index < 0 ? 1 : index + 1} / ${queue.length}`}</span>
                <IconButton
                  label={t.actions.next}
                  onClick={() => step(1)}
                  disabled={index < 0 || index >= queue.length - 1}
                >
                  ›
                </IconButton>
              </div>
            </div>

            <div className="lightbox-sheet">
              <label className="field">
                <span className="field-label">{t.tags.name}</span>
                <input
                  className="input"
                  key={`title-${open.id}`}
                  defaultValue={open.title}
                  onBlur={(event) => {
                    const value = event.target.value;
                    if (value !== open.title) {
                      void ws.patch(open.id, (draft) => {
                        draft.title = value;
                      });
                    }
                  }}
                />
              </label>
              <label className="field">
                <span className="field-label">{urlProperty ? propertyLabel(urlProperty, lang) : t.actions.copy}</span>
                <input
                  className="input mono"
                  key={`url-${open.id}`}
                  defaultValue={str(open.properties['url'])}
                  onBlur={(event) => {
                    const value = event.target.value;
                    if (value !== str(open.properties['url'])) {
                      void ws.patch(open.id, (draft) => {
                        draft.properties = { ...draft.properties, url: value };
                      });
                    }
                  }}
                />
              </label>

              <div className="field">
                <span className="field-label">{propertyLabels(typeDef, 'category', t.editor.properties, lang)}</span>
                <select
                  className="select"
                  value={typeof open.properties['category'] === 'string' ? open.properties['category'] : ''}
                  onChange={(event) => {
                    const value = event.target.value;
                    void ws.patch(open.id, (draft) => {
                      const properties = { ...draft.properties };
                      if (value === '') delete properties['category'];
                      else properties['category'] = value;
                      draft.properties = properties;
                    });
                  }}
                >
                  <option value="">—</option>
                  {(typeDef?.properties.find((property) => property.key === 'category')?.options ?? []).map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.labels[lang] ?? option.labels['en'] ?? option.id}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <span className="field-label">{t.editor.tagsInNote}</span>
                <div className="obj-tags">
                  {tagsOf(open).map((name) => (
                    <TagPill
                      key={name}
                      name={name}
                      color={paletteName(ws.tagIndex().get(name)?.color ?? 'gray')}
                      onClick={() => void ws.removeTag(open.id, name)}
                    />
                  ))}
                  <TagInput objectId={open.id} key={open.id} />
                </div>
              </div>

              <div className="lightbox-actions">
                <button
                  type="button"
                  className="button"
                  data-variant="ghost"
                  onClick={() => void copyUrl(open, app.toast, t.actions.copied)}
                >
                  {t.actions.copy}
                </button>
                {open.properties['reviewed'] === true ? (
                  <Pill tone="ok">{t.views.reviewed}</Pill>
                ) : (
                  <button type="button" className="button" onClick={() => markReviewed(open)}>
                    ✓ {t.actions.review}
                  </button>
                )}
                <span className="spacer" />
                <button
                  type="button"
                  className="button"
                  data-variant="ghost"
                  onClick={() => {
                    setOpenId(null);
                    app.openObject(open.id);
                  }}
                >
                  {t.actions.open}
                </button>
              </div>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function TagInput({ objectId }: { objectId: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const [value, setValue] = useState('');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const name = value.trim();
        if (name === '') return;
        setValue('');
        void ws.addTag(objectId, name);
      }}
    >
      <input
        className="input tag-input"
        value={value}
        placeholder={app.t.actions.addTag}
        aria-label={app.t.actions.addTag}
        onChange={(event) => setValue(event.target.value)}
      />
    </form>
  );
}

function propertyLabels(
  def: { properties: Array<{ key: string; labels: Record<string, string> }> } | undefined,
  key: string,
  fallback: string,
  lang: 'es' | 'en',
): string {
  const property = def?.properties.find((item) => item.key === key);
  return property ? property.labels[lang] ?? property.labels['en'] ?? property.key : fallback;
}

function categoryLabel(
  object: WireObject,
  lang: 'es' | 'en',
  def: { properties: Array<{ key: string; options?: Array<{ id: string; labels: Record<string, string> }> }> } | undefined,
): string {
  const value = object.properties['category'];
  if (typeof value !== 'string' || value === '') return '';
  const option = def?.properties.find((property) => property.key === 'category')?.options?.find((item) => item.id === value);
  return option ? option.labels[lang] ?? option.labels['en'] ?? option.id : value;
}

function tagsOf(object: WireObject): string[] {
  const value = object.properties['tags'];
  if (Array.isArray(value)) return value.filter((tag): tag is string => typeof tag === 'string');
  return typeof value === 'string' && value !== '' ? [value] : [];
}

function domainOf(object: WireObject): string {
  const raw = str(object.properties['url']);
  if (raw === '') return '';
  try {
    return new URL(raw.startsWith('http') ? raw : `https://${raw}`).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function blockLines(object: WireObject): string[] {
  const blocks = Array.isArray(object.properties['blocks']) ? object.properties['blocks'] : [];
  const lines: string[] = [];
  for (const block of blocks) {
    if (typeof block !== 'object' || block === null || Array.isArray(block)) continue;
    const raw = block as JsonObject;
    const text = typeof raw['text'] === 'string' ? raw['text'] : runsText(raw);
    if (text.trim() !== '') lines.push(text.trim());
  }
  return lines;
}

function runsText(block: JsonObject): string {
  const runs = Array.isArray(block['runs']) ? block['runs'] : [];
  return runs
    .map((run) =>
      typeof run === 'object' && run !== null && !Array.isArray(run) && typeof run['text'] === 'string'
        ? run['text']
        : '',
    )
    .join('');
}

function str(value: Json | undefined): string {
  return typeof value === 'string' ? value : '';
}

async function copyUrl(object: WireObject, toast: (message: string) => void, message: string): Promise<void> {
  const url = str(object.properties['url']);
  if (url === '') return;
  try {
    await navigator.clipboard.writeText(url);
    toast(message);
  } catch {
    /* clipboard blocked: nothing happens */
  }
}
