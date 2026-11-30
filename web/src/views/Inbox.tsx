// "Por revisar" inbox (screen 24): web links whose `properties.reviewed` is not true, filter
// chips, a one-click reviewed action and the split lightbox (2 / 30 ‹ ›) with the viewer on the
// left and an editable sheet on the right.

import { useEffect, useMemo, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, IconButton, Modal, Orb, Pill, TagPill } from '../components/Primitives';
import { AssetImage } from '../components/AssetImage';
import { Icon } from '../components/Icon';
import { assetIdOfObject } from '../state/assets';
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
  const [limit, setLimit] = useState(36);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    setLimit(36);
  }, [filter]);

  const typeDef = ws.typeDef('web');
  const urlProperty = typeDef?.properties.find((property) => property.key === 'url');

  const web = useMemo(
    () => ws.ofType('web').sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
    [ws, app.version],
  );

  const { pending, reviewed, counts } = useMemo(() => {
    const p: WireObject[] = [];
    const r: WireObject[] = [];
    const cat = { article: 0, video: 0, podcast: 0 };
    for (const object of web) {
      if (object.properties['reviewed'] === true) r.push(object);
      else p.push(object);
      const c = object.properties['category'];
      if (c === 'article' || c === 'video' || c === 'podcast') cat[c] += 1;
    }
    return { pending: p, reviewed: r, counts: cat };
  }, [web]);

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

  const chips: Array<{ id: Filter; label: string; count: number }> = [
    { id: 'pending', label: t.views.reviewPending, count: pending.length },
    { id: 'reviewed', label: t.views.reviewed, count: reviewed.length },
    { id: 'article', label: t.views.article, count: counts.article },
    { id: 'video', label: t.views.video, count: counts.video },
    { id: 'podcast', label: t.views.podcast, count: counts.podcast },
  ];

  const step = (direction: 1 | -1) => {
    if (index < 0) return;
    const next = queue[index + direction];
    if (next) setOpenId(next.id);
  };

  return (
    <div className="page">
      <header className="page-head">
        <span className="type-orb type-chip-web">
          <Icon name="inbox" size={20} />
        </span>
        <div className="titles">
          <h1>{t.nav.review}</h1>
          <span className="sub">{`${t.views.reviewQueue} · ${t.views.objectsCount(pending.length)}`}</span>
        </div>
      </header>

      <div className="toolbar filter-chips" role="radiogroup" aria-label={t.actions.filter}>
        {chips.map((chip, position) => (
          <span key={chip.id} className="filter-chip-wrap">
            {position === 2 ? <span className="filter-sep" aria-hidden="true" /> : null}
            <button
              type="button"
              role="radio"
              aria-checked={filter === chip.id}
              className={`filter-chip${filter === chip.id ? ' is-active' : ''}`}
              onClick={() => setFilter(chip.id)}
            >
              <span>{chip.label}</span>
              <span className="filter-chip-count">{chip.count}</span>
            </button>
          </span>
        ))}
      </div>

      <div className="page-scroll">
        {queue.length === 0 ? (
          filter === 'pending' ? (
            <Empty title={t.views.reviewEmpty} hint={t.views.reviewEmptyHint} />
          ) : (
            <Empty title={filter === 'reviewed' ? t.views.empty : t.views.noResults} hint={t.views.noResultsHint} />
          )
        ) : (
          <div className="inbox-list">
            {queue.slice(0, limit).map((object, position) => {
              const category = categoryLabel(object, lang, typeDef);
              const media = object.properties['category'] === 'video' || object.properties['category'] === 'podcast';
              const summary = str(object.properties['description']) || blockLines(object)[0] || '';
              const coverAsset = assetIdOfObject(object);
              const fallbackOrb = media ? (
                <span className="inbox-play">
                  <Icon name="play" size={18} className="play-glyph" />
                </span>
              ) : (
                <Orb kind={position % 4 === 2 ? 'audio' : position % 4 === 3 ? 'project' : 'web'} size={64} />
              );
              return (
                <article key={object.id} className="inbox-row">
                  <button type="button" className={`inbox-cover inbox-cover-${position % 4}`} onClick={() => setOpenId(object.id)} aria-label={object.title || t.editor.untitled}>
                    {coverAsset !== '' ? (
                      <AssetImage assetId={coverAsset} alt={object.title || t.editor.untitled} className="card-thumb" fallback={fallbackOrb} />
                    ) : (
                      fallbackOrb
                    )}
                  </button>
                  <div className="inbox-main">
                    <span className="inbox-kicker">
                      {category !== '' ? <span>{category}</span> : null}
                      {domainOf(object) !== '' ? <span>{domainOf(object)}</span> : null}
                      <span>{dayOf(object.created_at, lang)}</span>
                    </span>
                    <button type="button" className="inbox-title" onClick={() => setOpenId(object.id)}>
                      {object.title || t.editor.untitled}
                    </button>
                    {summary !== '' ? <p className="inbox-summary">{summary}</p> : null}
                    {tagsOf(object).length > 0 ? (
                      <span className="obj-tags">
                        {tagsOf(object)
                          .slice(0, 3)
                          .map((name) => (
                            <span key={name} className="soft-tag">
                              {name}
                            </span>
                          ))}
                      </span>
                    ) : null}
                  </div>
                  <div className="inbox-actions">
                    {object.properties['reviewed'] === true ? (
                      <Pill tone="ok">
                        <Icon name="check" size={12} /> {t.views.reviewed}
                      </Pill>
                    ) : (
                      <button
                        type="button"
                        className="button"
                        data-variant={position === 0 ? undefined : 'ghost'}
                        onClick={() => markReviewed(object)}
                      >
                        <Icon name="check" size={14} /> {t.actions.review}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
            {queue.length > limit ? (
              <div className="load-more">
                <button type="button" className="button" data-variant="ghost" onClick={() => setLimit((n) => n + 36)}>
                  {t.views.seeAll} ({queue.length - limit})
                </button>
              </div>
            ) : null}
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
                    <Icon name="play" size={26} className="play-glyph" />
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
                  <Icon name="back" />
                </IconButton>
                <span className="mono">{`${index < 0 ? 1 : index + 1} / ${queue.length}`}</span>
                <IconButton
                  label={t.actions.next}
                  onClick={() => step(1)}
                  disabled={index < 0 || index >= queue.length - 1}
                >
                  <Icon name="forward" />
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
                    <Icon name="check" size={14} /> {t.actions.review}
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

function dayOf(iso: string, lang: 'es' | 'en'): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return '';
  return new Intl.DateTimeFormat(lang === 'es' ? 'es-ES' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    .format(new Date(time))
    .toUpperCase();
}
