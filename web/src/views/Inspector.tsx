// Right pane (screens 29/38): for an object tab it shows the type, tags, the properties of the
// type definition, the loose properties kept after a type change and the backlinks. For any other
// tab it shows a compact "Explorar" panel with shortcuts and recent objects. A daily note (and
// "Hoy") gets the day panel: month, habits, tasks and what was created or refers to the day.

import { useMemo, useState } from 'react';
import { useApp, useWorkspace, type Tab } from '../state/app';
import { Orb, Segmented, type OrbKind } from '../components/Primitives';
import { formatDay, type Shape } from '../i18n';
import type { es } from '../i18n/es';
import { Icon, TypeChip } from '../components/Icon';
import { DatePicker } from '../components/DatePicker';
import { paletteName, propertyLabel, typeLabel, type PropertyDef, type TypeDef } from '../core/model/typedef';
import type { Json, JsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { DayPanel } from './DayPanel';
import { noteDay } from './journalday';
import { dailyId, localDate } from '../state/workspace';
import { enrichWebLink, type EnrichOutcome } from '../state/linkpreview';
import './views.css';

const ORB_KIND: Record<string, OrbKind> = {
  note: 'note',
  journal: 'journal',
  project: 'project',
  book: 'book',
  web: 'web',
  person: 'person',
  task: 'task',
  habit: 'habit',
  audio: 'audio',
  image: 'image',
  pdf: 'pdf',
  set: 'set',
  tag: 'tag',
  whiteboard: 'canvas',
  canvas: 'canvas',
  collection: 'note',
};

const FIXED_TYPES = new Set(['image', 'audio', 'pdf', 'video', 'file', 'journal', 'tag']);

const SPECIAL_KEYS = new Set([
  'blocks',
  'tags',
  'pinned',
  'is_template',
  'icon',
  'cover',
  'aliases',
  'summary',
  'view',
  'view_columns',
  'query',
]);

export function Inspector({ tab }: { tab: Tab }) {
  const ws = useWorkspace();
  if (tab.kind === 'today') return <JournalInspector day={localDate(new Date())} />;
  if (tab.kind === 'object' && tab.target) {
    const day = noteDay(ws.get(tab.target));
    if (day !== '') return <JournalInspector day={day} />;
    return <ObjectInspector objectId={tab.target} />;
  }
  return <ExplorePanel />;
}

/** A daily note (or "Hoy"): the day panel first, the note's properties one click away. */
function JournalInspector({ day }: { day: string }) {
  const { t } = useApp();
  const [pane, setPane] = useState<'day' | 'props'>('day');
  return (
    <>
      <Segmented
        label={t.dayPanel.title}
        value={pane}
        onChange={setPane}
        options={[
          { value: 'day', label: t.dayPanel.title },
          { value: 'props', label: t.editor.properties },
        ]}
      />
      {pane === 'day' ? <DayPanel key={day} day={day} /> : <ObjectInspector objectId={dailyId(day)} />}
    </>
  );
}

function ObjectInspector({ objectId }: { objectId: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const [pane, setPane] = useState<'connections' | 'details'>('connections');
  const [connQuery, setConnQuery] = useState('');
  const [connType, setConnType] = useState<string>('all');
  const [graphOpen, setGraphOpen] = useState(false);
  const [containsOpen, setContainsOpen] = useState(true);
  const object = ws.get(objectId);
  if (!object) {
    return <div className="inspector-section muted">{t.editor.untitled}</div>;
  }

  const def = ws.typeDef(object.type_id);
  const typeMap = new Map<string, TypeDef>();
  for (const item of [...ws.standardTypes(), ...ws.customTypes()]) typeMap.set(item.id, item);
  const backlinks = ws.backlinks(objectId);
  const containsIds = [...new Set([...(object.links ?? []), ...(object.property_links ?? [])])].filter(
    (id) => id !== objectId && Boolean(ws.get(id)) && ws.get(id)?.trashed_at === '',
  );
  const keys = new Set((def?.properties ?? []).map((property) => property.key));
  const loose = Object.keys(object.properties)
    .filter((key) => !keys.has(key) && !SPECIAL_KEYS.has(key) && !key.startsWith('d:'))
    .sort();

  const backlinkObjects = backlinks
    .map((id) => ws.get(id))
    .filter((item): item is WireObject => item !== undefined && item.trashed_at === '');
  const typeCounts = new Map<string, number>();
  for (const src of backlinkObjects) {
    typeCounts.set(src.type_id, (typeCounts.get(src.type_id) ?? 0) + 1);
  }
  const needle = connQuery.trim().toLowerCase();
  const filteredBacklinks = backlinkObjects.filter((src) => {
    if (connType !== 'all' && src.type_id !== connType) return false;
    if (needle !== '' && !(src.title || '').toLowerCase().includes(needle)) return false;
    return true;
  });
  const filteredContains = containsIds.filter((id) => {
    const target = ws.get(id);
    if (!target) return false;
    if (needle !== '' && !(target.title || '').toLowerCase().includes(needle)) return false;
    return true;
  });
  const totalConnections = backlinkObjects.length + containsIds.length;
  const wordCount = countObjectWords(object);

  // The last OG request of this object: shown under the button so a failure is never silent.
  const [og, setOg] = useState<{ objectId: string; outcome: EnrichOutcome | 'loading' } | null>(null);
  const ogState = og && og.objectId === objectId ? og.outcome : null;
  const refreshingPreview = ogState === 'loading';
  const refreshPreview = (url: string) => {
    setOg({ objectId, outcome: 'loading' });
    void enrichWebLink(ws, objectId, url, { force: true }).then((outcome) => setOg({ objectId, outcome }));
  };

  const write = (key: string, value: Json | undefined) => {
    void ws
      .patch(objectId, (draft) => {
        const properties = { ...draft.properties };
        if (value === undefined) delete properties[key];
        else properties[key] = value;
        draft.properties = properties;
      })
      .then(() => {
        if (
          object.type_id === 'web' &&
          key === 'url' &&
          typeof value === 'string' &&
          /^https?:\/\//i.test(value.trim())
        ) {
          refreshPreview(value.trim());
        }
      });
  };

  const webUrl = object.type_id === 'web' && typeof object.properties['url'] === 'string' ? object.properties['url'].trim() : '';

  return (
    <>
      <Segmented
        label={t.editor.connections}
        value={pane}
        onChange={setPane}
        options={[
          {
            value: 'connections',
            label: totalConnections > 0 ? `${t.editor.connections} · ${totalConnections}` : t.editor.connections,
          },
          { value: 'details', label: t.editor.details },
        ]}
      />

      {pane === 'connections' ? (
        <div className="insp-pane" key="connections">
          <div className="insp-conn-bar">
            <div className="insp-conn-search">
              <Icon name="search" size={13} />
              <input
                className="insp-conn-input"
                value={connQuery}
                placeholder={t.editor.filterConnections}
                aria-label={t.editor.filterConnections}
                onChange={(event) => setConnQuery(event.target.value)}
              />
              {connQuery !== '' ? (
                <button
                  type="button"
                  className="insp-conn-clear"
                  aria-label={t.actions.close}
                  onClick={() => setConnQuery('')}
                >
                  <Icon name="close" size={11} />
                </button>
              ) : null}
            </div>
            <button
              type="button"
              className={`icon-button insp-graph-toggle${graphOpen ? ' is-on' : ''}`}
              aria-pressed={graphOpen}
              aria-label={t.editor.localGraph}
              title={t.editor.localGraph}
              onClick={() => setGraphOpen((open) => !open)}
            >
              <Icon name="graph" size={14} />
            </button>
          </div>

          {graphOpen ? (
            <LocalMiniGraph
              center={object}
              backlinks={backlinkObjects}
              contains={containsIds.map((id) => ws.get(id)).filter((o): o is WireObject => Boolean(o))}
              onOpen={(id) => app.openObject(id)}
            />
          ) : null}

          {typeCounts.size > 1 ? (
            <div className="insp-type-pills" role="group" aria-label={t.actions.filter}>
              <button
                type="button"
                className={`insp-type-pill${connType === 'all' ? ' is-active' : ''}`}
                onClick={() => setConnType('all')}
              >
                {t.views.all} · {backlinkObjects.length}
              </button>
              {[...typeCounts.entries()].map(([tid, count]) => (
                <button
                  key={tid}
                  type="button"
                  className={`insp-type-pill${connType === tid ? ' is-active' : ''}`}
                  onClick={() => setConnType(tid)}
                >
                  {ws.typeLabel(tid, lang)} · {count}
                </button>
              ))}
            </div>
          ) : null}

          <div className="insp-section-label">{`${t.dayPanel.refs} (${filteredBacklinks.length})`}</div>
          {filteredBacklinks.length === 0 ? (
            <p className="muted insp-empty-note">{t.person.noBacklinks}</p>
          ) : (
            <ul className="insp-backlinks anim-stagger">
              {filteredBacklinks.slice(0, 40).map((source) => {
                const snippet = mentionSnippet(source, object.title);
                return (
                  <li key={source.id}>
                    <button type="button" className="insp-backlink-card" onClick={() => app.openObject(source.id)}>
                      <span className="insp-backlink-head">
                        <Orb kind={ORB_KIND[source.type_id] ?? 'note'} size={10} />
                        <strong>{source.title || t.editor.untitled}</strong>
                        <span className="insp-backlink-type">{ws.typeLabel(source.type_id, lang)}</span>
                      </span>
                      {snippet !== '' ? <span className="insp-snippet">{snippet}</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="insp-collapsible">
            <button
              type="button"
              className="insp-collapse-head"
              aria-expanded={containsOpen}
              onClick={() => setContainsOpen((open) => !open)}
            >
              <span className="insp-section-label">{`${t.outlineFloat.contains} (${filteredContains.length})`}</span>
              <Icon name="chevron" size={12} className={`dayp-month-caret${containsOpen ? ' is-open' : ''}`} />
            </button>
            {containsOpen ? (
              filteredContains.length === 0 ? (
                <p className="muted insp-empty-note">{t.outlineFloat.noContains}</p>
              ) : (
                <ul className="insp-backlinks anim-stagger">
                  {filteredContains.map((id, idx) => {
                    const target = ws.get(id);
                    if (!target) return null;
                    return (
                      <li key={id}>
                        <button
                          type="button"
                          className="insp-backlink-card"
                          onClick={() => app.openPeek(filteredContains, idx)}
                        >
                          <span className="insp-backlink-head">
                            <Orb kind={ORB_KIND[target.type_id] ?? 'note'} size={10} />
                            <strong>{target.title || t.editor.untitled}</strong>
                            <span className="insp-backlink-type">{ws.typeLabel(target.type_id, lang)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )
            ) : null}
          </div>
        </div>
      ) : null}

      {pane === 'details' ? (
        <div className="insp-pane" key="details">
          <DocumentOutline object={object} />

          <div className="insp-section-label">{t.editor.properties}</div>
          <div className="insp-props">
            <div className="insp-prop">
              <span className="insp-prop-label">{t.editor.type}</span>
              <span className="insp-type">
                <Orb kind={ORB_KIND[object.type_id] ?? 'note'} size={10} />
                <select
                  className="select insp-inline"
                  value={object.type_id}
                  aria-label={t.editor.types}
                  disabled={FIXED_TYPES.has(object.type_id)}
                  onChange={(event) => void ws.changeObjectType(objectId, event.target.value)}
                >
                  {[...typeMap.values()]
                    .filter((item) => item.id === object.type_id || !FIXED_TYPES.has(item.id))
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {typeLabel(item, lang)}
                      </option>
                    ))}
                </select>
              </span>
            </div>
            <div className="insp-prop insp-prop-tags">
              <span className="insp-prop-label">{t.nav.tags}</span>
              <span className="insp-prop-value">
                <span className="insp-tags">
                  {tagsOf(object).map((name) => (
                    <span key={name} className="insp-tag">
                      #{name}
                      <button
                        type="button"
                        aria-label={`${t.actions.remove} #${name}`}
                        title={t.actions.remove}
                        onClick={() => void ws.removeTag(objectId, name)}
                      >
                        <Icon name="close" size={11} stroke={2.25} />
                      </button>
                    </span>
                  ))}
                </span>
                <TagForm objectId={objectId} key={objectId} />
              </span>
            </div>
            {(def?.properties ?? [])
              .filter((property) => property.key !== 'tags' && property.key !== 'blocks')
              .map((property) => (
                <PropertyRow
                  key={`${objectId}:${property.key}`}
                  property={property}
                  value={object.properties[property.key]}
                  onWrite={write}
                  lang={lang}
                />
              ))}
            {webUrl !== '' ? (
              <div className="insp-prop">
                <span className="insp-prop-label">OG</span>
                <span className="insp-prop-value">
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={refreshingPreview}
                    onClick={() => refreshPreview(webUrl)}
                  >
                    <Icon name="sync" size={13} className={refreshingPreview ? 'spin' : undefined} />
                    <span>{refreshingPreview ? t.editor.refreshingPreview : t.editor.refreshPreview}</span>
                  </button>
                  {ogState && ogState !== 'loading' ? (
                    <span
                      className="insp-og-status"
                      role="status"
                      data-tone={ogState.status === 'updated' || ogState.status === 'unchanged' ? 'ok' : 'warn'}
                    >
                      {ogMessage(t, ogState)}
                    </span>
                  ) : null}
                </span>
              </div>
            ) : null}
          </div>

          {loose.length > 0 ? (
            <section className="inspector-section">
              <div className="insp-section-label">{`${t.editor.looses} · ${loose.length}`}</div>
              <div className="insp-props insp-loose-card">
                <p className="insp-hint">{t.editor.loosesHint}</p>
                {loose.map((key) => (
                  <div key={key} className="insp-prop">
                    <span className="insp-prop-label mono">{key}</span>
                    <span className="insp-prop-value">{readValue(object.properties[key])}</span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section className="inspector-section">
            <div className="insp-section-label">{t.editor.info}</div>
            <div className="insp-props">
              {object.created_at ? (
                <div className="insp-prop">
                  <span className="insp-prop-label">{t.editor.created}</span>
                  <span className="insp-prop-value mono">{formatDay(object.created_at.slice(0, 10), lang, { weekday: undefined })}</span>
                </div>
              ) : null}
              {object.updated_at ? (
                <div className="insp-prop">
                  <span className="insp-prop-label">{t.editor.updated}</span>
                  <span className="insp-prop-value mono">{formatDay(object.updated_at.slice(0, 10), lang, { weekday: undefined })}</span>
                </div>
              ) : null}
              <div className="insp-prop">
                <span className="insp-prop-label">{t.outlineFloat.words}</span>
                <span className="insp-prop-value mono">{t.editor.words(wordCount)}</span>
              </div>
              <div className="insp-prop">
                <span className="insp-prop-label">{t.editor.state}</span>
                <span className="insp-prop-value insp-ok">
                  <span className="insp-ok-dot" aria-hidden="true" />
                  {t.editor.encryptedLocal}
                </span>
              </div>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}

/** Flat warm-minimal 2D local graph of an object and its direct neighbours. */
function LocalMiniGraph({
  center,
  backlinks,
  contains,
  onOpen,
}: {
  center: WireObject;
  backlinks: WireObject[];
  contains: WireObject[];
  onOpen: (id: string) => void;
}) {
  const { t } = useApp();
  const seen = new Set<string>([center.id]);
  const neighbours: WireObject[] = [];
  for (const item of [...backlinks, ...contains]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    neighbours.push(item);
    if (neighbours.length >= 10) break;
  }
  const cx = 140;
  const cy = 78;
  const r = 56;

  return (
    <div className="insp-mini-graph" aria-label={t.editor.localGraph}>
      <svg viewBox="0 0 280 156" className="insp-mini-graph-svg">
        {neighbours.map((n, i) => {
          const angle = (i / Math.max(1, neighbours.length)) * Math.PI * 2 - Math.PI / 2;
          const x = cx + Math.cos(angle) * r;
          const y = cy + Math.sin(angle) * (r * 0.85);
          return <line key={`e:${n.id}`} x1={cx} y1={cy} x2={x} y2={y} className="insp-mini-edge" />;
        })}
        <circle cx={cx} cy={cy} r={7} className="insp-mini-center" />
        <text x={cx} y={cy + 18} textAnchor="middle" className="insp-mini-label is-center">
          {(center.title || t.editor.untitled).slice(0, 20)}
        </text>
        {neighbours.map((n, i) => {
          const angle = (i / Math.max(1, neighbours.length)) * Math.PI * 2 - Math.PI / 2;
          const x = cx + Math.cos(angle) * r;
          const y = cy + Math.sin(angle) * (r * 0.85);
          return (
            <g key={n.id} className="insp-mini-node" onClick={() => onOpen(n.id)}>
              <circle cx={x} cy={y} r={5} />
              <title>{n.title || t.editor.untitled}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function countObjectWords(object: WireObject): number {
  const raw = Array.isArray(object.properties['blocks']) ? (object.properties['blocks'] as Json[]) : [];
  let count = 0;
  for (const block of raw) {
    if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
    const rec = block as JsonObject;
    const runs = Array.isArray(rec['runs']) ? (rec['runs'] as Json[]) : [];
    const text =
      typeof rec['text'] === 'string' && rec['text'] !== ''
        ? rec['text']
        : runs.map((r) => (r && typeof r === 'object' && !Array.isArray(r) && typeof r['text'] === 'string' ? r['text'] : '')).join('');
    const trimmed = text.trim();
    if (trimmed !== '') count += trimmed.split(/\s+/).length;
  }
  return count;
}

/** The words around the mention of `title` in the first block that has it (screen 01). */
function mentionSnippet(source: WireObject, title: string): string {
  const blocks = Array.isArray(source.properties['blocks']) ? (source.properties['blocks'] as Json[]) : [];
  let fallback = '';
  for (const block of blocks) {
    if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
    const record = block as JsonObject;
    const runs = Array.isArray(record['runs']) ? (record['runs'] as Json[]) : [];
    const text =
      typeof record['text'] === 'string' && record['text'] !== ''
        ? record['text']
        : runs.map((run) => (run && typeof run === 'object' && !Array.isArray(run) && typeof run['text'] === 'string' ? run['text'] : '')).join('');
    if (text.trim() === '') continue;
    if (fallback === '') fallback = text.trim().slice(0, 90);
    const at = title === '' ? -1 : text.indexOf(title);
    if (at >= 0) return text.slice(Math.max(0, at - 40), at + title.length + 40).trim();
  }
  return fallback;
}

function PropertyRow({
  property,
  value,
  onWrite,
  lang,
}: {
  property: PropertyDef;
  value: Json | undefined;
  onWrite: (key: string, value: Json | undefined) => void;
  lang: 'es' | 'en';
}) {
  const label = propertyLabel(property, lang);
  const empty = useApp().t.views.none;

  if (property.kind === 'checkbox') {
    return (
      <label className="insp-prop">
        <span className="insp-prop-label">{label}</span>
        <span className="insp-prop-value">
          <input
            type="checkbox"
            className="insp-switch"
            checked={value === true}
            onChange={(event) => onWrite(property.key, event.target.checked ? true : undefined)}
          />
        </span>
      </label>
    );
  }

  if (property.kind === 'select') {
    return (
      <label className="insp-prop">
        <span className="insp-prop-label">{label}</span>
        <select
          className="select"
          value={str(value)}
          onChange={(event) => onWrite(property.key, event.target.value === '' ? undefined : event.target.value)}
        >
          <option value="">—</option>
          {(property.options ?? []).map((option) => (
            <option key={option.id} value={option.id}>
              {option.labels[lang] ?? option.labels['en'] ?? option.id}
            </option>
          ))}
        </select>
      </label>
    );
  }

  if (property.kind === 'number') {
    return (
      <label className="insp-prop">
        <span className="insp-prop-label">{label}</span>
        <input
          className="input"
          placeholder={empty}
          type="number"
          defaultValue={typeof value === 'number' ? String(value) : ''}
          onBlur={(event) => {
            const raw = event.target.value.trim();
            onWrite(property.key, raw === '' ? undefined : Number(raw));
          }}
        />
      </label>
    );
  }

  if (property.kind === 'date') {
    return (
      <div className="insp-prop">
        <span className="insp-prop-label">{label}</span>
        <DatePicker
          value={str(value)}
          placeholder={empty}
          onChange={(next) => onWrite(property.key, next)}
        />
      </div>
    );
  }

  if (property.kind === 'multi_select') {
    return <MultiSelectField property={property} value={value} onWrite={onWrite} lang={lang} />;
  }

  if (property.kind === 'object') {
    return <ObjectRefField property={property} value={value} onWrite={onWrite} lang={lang} />;
  }

  if (property.kind === 'media') {
    return (
      <div className="insp-prop">
        <span className="insp-prop-label">{label}</span>
        <span className="mono insp-static">{readValue(value)}</span>
      </div>
    );
  }

  return <TextOrMentionField property={property} value={value} onWrite={onWrite} lang={lang} />;
}

/** Multi-select property (e.g. Book genres): translated ES/EN option chips + searchable picker. */
function MultiSelectField({
  property,
  value,
  onWrite,
  lang,
}: {
  property: PropertyDef;
  value: Json | undefined;
  onWrite: (key: string, value: Json | undefined) => void;
  lang: 'es' | 'en';
}) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const label = propertyLabel(property, lang);
  const options = property.options ?? [];
  const selected = listValue(value);

  const labelOf = (id: string) => {
    const found = options.find((opt) => opt.id === id);
    return found ? (found.labels[lang] ?? found.labels['en'] ?? found.id) : id;
  };
  const colorOf = (id: string) => {
    const found = options.find((opt) => opt.id === id);
    return paletteName(found?.color ?? 'gray');
  };

  const toggle = (id: string) => {
    const exists = selected.includes(id);
    const next = exists ? selected.filter((item) => item !== id) : [...selected, id];
    onWrite(property.key, next.length > 0 ? next : undefined);
  };

  const q = query.trim().toLowerCase();
  const filtered = options.filter((opt) => {
    if (q === '') return true;
    const esLabel = (opt.labels['es'] ?? '').toLowerCase();
    const enLabel = (opt.labels['en'] ?? '').toLowerCase();
    return esLabel.includes(q) || enLabel.includes(q) || opt.id.toLowerCase().includes(q);
  });

  return (
    <div className="insp-prop insp-prop-stack">
      <span className="insp-prop-label">{label}</span>
      <div className="insp-multi">
        <div className="insp-chips">
          {selected.map((id) => {
            const color = colorOf(id);
            return (
              <span
                key={id}
                className="insp-chip"
                style={{
                  background: `var(--pal-${color})`,
                  color: `var(--pal-${color}-ink)`,
                }}
              >
                <span>{labelOf(id)}</span>
                <button
                  type="button"
                  className="insp-chip-x"
                  aria-label={t.actions.remove}
                  onClick={() => toggle(id)}
                >
                  ×
                </button>
              </span>
            );
          })}
          <input
            className="insp-chip-input"
            value={query}
            placeholder={selected.length === 0 ? t.views.none : '+'}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 160)}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && query.trim() !== '') {
                event.preventDefault();
                const id = optionId(property, query.trim(), lang);
                if (!selected.includes(id)) toggle(id);
                setQuery('');
              } else if (event.key === 'Escape') {
                setOpen(false);
              }
            }}
          />
        </div>
        {open ? (
          <div className="insp-picker-menu" role="listbox" aria-label={label}>
            {filtered.map((opt) => {
              const active = selected.includes(opt.id);
              const color = paletteName(opt.color);
              return (
                <button
                  key={opt.id}
                  type="button"
                  className={`insp-picker-item${active ? ' is-active' : ''}`}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    toggle(opt.id);
                  }}
                >
                  <span
                    className="insp-picker-dot"
                    style={{ background: `var(--pal-${color}-ink)` }}
                    aria-hidden="true"
                  />
                  <span>{opt.labels[lang] ?? opt.labels['en'] ?? opt.id}</span>
                  {active ? <Icon name="check" size={12} className="insp-picker-check" /> : null}
                </button>
              );
            })}
            {filtered.length === 0 && query.trim() !== '' ? (
              <button
                type="button"
                className="insp-picker-item"
                onMouseDown={(event) => {
                  event.preventDefault();
                  const id = optionId(property, query.trim(), lang);
                  if (!selected.includes(id)) toggle(id);
                  setQuery('');
                }}
              >
                <Icon name="plus" size={12} />
                <span>{query.trim()}</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Object-reference property (`kind === 'object'`): clickable `@Title` pills + `@` picker. */
function ObjectRefField({
  property,
  value,
  onWrite,
  lang,
}: {
  property: PropertyDef;
  value: Json | undefined;
  onWrite: (key: string, value: Json | undefined) => void;
  lang: 'es' | 'en';
}) {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const label = propertyLabel(property, lang);
  const targetType = property.target_type ?? (property.key === 'author' || property.key === 'recommended_by' ? 'person' : '');
  const selected = listValue(value);

  const candidates = useMemo(() => {
    const q = query.replace(/^@/, '').trim().toLowerCase();
    return ws
      .all()
      .filter((o) => {
        if (o.trashed_at !== '' || o.properties['is_template'] === true || o.type_id === 'tag') return false;
        if (targetType !== '' && o.type_id !== targetType) return false;
        if (q !== '' && !o.title.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
      .slice(0, 12);
  }, [ws, app.version, targetType, query]);

  const addRef = (id: string) => {
    if (selected.includes(id)) return;
    onWrite(property.key, [...selected, id]);
    setQuery('');
    setOpen(false);
  };

  const removeRef = (id: string) => {
    const next = selected.filter((item) => item !== id);
    onWrite(property.key, next.length > 0 ? next : undefined);
  };

  const createAndAdd = async (title: string) => {
    const clean = title.replace(/^@/, '').trim();
    if (clean === '') return;
    const created = await ws.create({ typeId: targetType || 'person', title: clean });
    addRef(created.id);
  };

  const cleanQuery = query.replace(/^@/, '').trim();

  return (
    <div className="insp-prop insp-prop-stack">
      <span className="insp-prop-label">{label}</span>
      <div className="insp-multi">
        <div className="insp-chips">
          {selected.map((id) => {
            const target = ws.get(id);
            const title = target ? target.title || t.editor.untitled : id;
            return (
              <span key={id} className="insp-chip insp-chip-ref">
                <button
                  type="button"
                  className="insp-chip-link"
                  onClick={() => {
                    if (target) app.openObject(target.id);
                  }}
                >
                  @{title}
                </button>
                <button
                  type="button"
                  className="insp-chip-x"
                  aria-label={t.actions.remove}
                  onClick={() => removeRef(id)}
                >
                  ×
                </button>
              </span>
            );
          })}
          <input
            className="insp-chip-input"
            value={query}
            placeholder={selected.length === 0 ? `@${targetType ? ws.typeLabel(targetType, lang) : t.editor.objects}…` : '+ @'}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 160)}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && cleanQuery !== '') {
                event.preventDefault();
                if (candidates[0]) addRef(candidates[0].id);
                else void createAndAdd(cleanQuery);
              } else if (event.key === 'Escape') {
                setOpen(false);
              }
            }}
          />
        </div>
        {open ? (
          <div className="insp-picker-menu" role="listbox" aria-label={label}>
            {candidates.map((cand) => (
              <button
                key={cand.id}
                type="button"
                className="insp-picker-item"
                onMouseDown={(event) => {
                  event.preventDefault();
                  addRef(cand.id);
                }}
              >
                <Orb kind={ORB_KIND[cand.type_id] ?? 'note'} size={10} />
                <span>{cand.title || t.editor.untitled}</span>
                <span className="insp-picker-type">{ws.typeLabel(cand.type_id, lang)}</span>
              </button>
            ))}
            {cleanQuery !== '' ? (
              <button
                type="button"
                className="insp-picker-item"
                onMouseDown={(event) => {
                  event.preventDefault();
                  void createAndAdd(cleanQuery);
                }}
              >
                <Icon name="plus" size={12} />
                <span>{t.editor.createAs(cleanQuery, ws.typeLabel(targetType || 'person', lang))}</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Text property with inline `@` object mention autocomplete (e.g. Book author). */
function TextOrMentionField({
  property,
  value,
  onWrite,
  lang,
}: {
  property: PropertyDef;
  value: Json | undefined;
  onWrite: (key: string, value: Json | undefined) => void;
  lang: 'es' | 'en';
}) {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const label = propertyLabel(property, lang);
  const rawStr = str(value);
  const linkedObj = rawStr !== '' ? ws.get(rawStr) : undefined;
  const [text, setText] = useState(rawStr);
  const [open, setOpen] = useState(false);

  const atIndex = text.lastIndexOf('@');
  const mentionQuery = atIndex >= 0 ? text.slice(atIndex + 1).trim() : '';
  const showMention = open && atIndex >= 0;
  const preferredType = property.target_type ?? (property.key === 'author' || property.key === 'recommended_by' ? 'person' : '');

  const matches = useMemo(() => {
    if (!showMention) return [];
    const q = mentionQuery.toLowerCase();
    return ws
      .all()
      .filter((o) => {
        if (o.trashed_at !== '' || o.properties['is_template'] === true || o.type_id === 'tag') return false;
        if (property.target_type && o.type_id !== property.target_type) return false;
        if (q !== '' && !o.title.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (preferredType !== '') {
          const ap = a.type_id === preferredType ? 0 : 1;
          const bp = b.type_id === preferredType ? 0 : 1;
          if (ap !== bp) return ap - bp;
        }
        return a.updated_at < b.updated_at ? 1 : -1;
      })
      .slice(0, 10);
  }, [ws, app.version, showMention, mentionQuery, property.target_type, preferredType]);

  if (linkedObj) {
    return (
      <div className="insp-prop">
        <span className="insp-prop-label">{label}</span>
        <div className="insp-chips">
          <span className="insp-chip insp-chip-ref">
            <button type="button" className="insp-chip-link" onClick={() => app.openObject(linkedObj.id)}>
              @{linkedObj.title || t.editor.untitled}
            </button>
            <button
              type="button"
              className="insp-chip-x"
              aria-label={t.actions.remove}
              onClick={() => {
                setText('');
                onWrite(property.key, undefined);
              }}
            >
              ×
            </button>
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="insp-prop insp-prop-stack">
      <span className="insp-prop-label">{label}</span>
      <div className="insp-multi">
        <input
          className="input"
          placeholder={t.views.none}
          type={property.kind === 'url' ? 'url' : 'text'}
          value={text}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
          }}
          onBlur={() => {
            window.setTimeout(() => setOpen(false), 160);
            const raw = text.trim();
            if (raw !== rawStr) onWrite(property.key, raw === '' ? undefined : raw);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false);
          }}
        />
        {showMention ? (
          <div className="insp-picker-menu" role="listbox" aria-label={label}>
            {matches.map((cand) => (
              <button
                key={cand.id}
                type="button"
                className="insp-picker-item"
                onMouseDown={(event) => {
                  event.preventDefault();
                  setText(cand.id);
                  setOpen(false);
                  onWrite(property.key, cand.id);
                }}
              >
                <Orb kind={ORB_KIND[cand.type_id] ?? 'note'} size={10} />
                <span>{cand.title || t.editor.untitled}</span>
                <span className="insp-picker-type">{ws.typeLabel(cand.type_id, lang)}</span>
              </button>
            ))}
            {mentionQuery !== '' ? (
              <button
                type="button"
                className="insp-picker-item"
                onMouseDown={(event) => {
                  event.preventDefault();
                  void ws.create({ typeId: preferredType || 'person', title: mentionQuery }).then((created) => {
                    setText(created.id);
                    setOpen(false);
                    onWrite(property.key, created.id);
                  });
                }}
              >
                <Icon name="plus" size={12} />
                <span>{t.editor.createAs(mentionQuery, ws.typeLabel(preferredType || 'person', lang))}</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TagForm({ objectId }: { objectId: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const [value, setValue] = useState('');
  return (
    <form
      className="insp-tag-form"
      onSubmit={(event) => {
        event.preventDefault();
        const name = value.trim();
        if (name === '') return;
        setValue('');
        void ws.addTag(objectId, name);
      }}
    >
      <input
        className="input"
        value={value}
        placeholder={app.t.actions.addTag}
        aria-label={app.t.actions.addTag}
        onChange={(event) => setValue(event.target.value)}
      />
    </form>
  );
}

function ExplorePanel() {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const recent = useMemo(
    () =>
      ws
        .all()
        .filter((object) => object.trashed_at === '' && object.properties['is_template'] !== true)
        .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
        .slice(0, 10),
    [ws, app.version],
  );

  return (
    <section className="inspector-section">
      <div className="insp-row-head">
        <span className="insp-subtitle">{t.search.recent}</span>
        <button type="button" className="insp-link" onClick={() => app.setPalette(true)}>
          <Icon name="search" size={12} /> {t.nav.search}
        </button>
      </div>
      {recent.length === 0 ? (
        <p className="muted">{t.views.empty}</p>
      ) : (
        <ul className="insp-recent anim-stagger">
          {recent.map((object) => (
            <li key={object.id}>
              <button type="button" className="insp-recent-item" onClick={() => app.openObject(object.id)}>
                <TypeChip typeId={object.type_id} size={20} />
                <span>{object.title || t.editor.untitled}</span>
                <span className="mono">{ws.typeLabel(object.type_id, lang)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function optionId(property: PropertyDef, token: string, lang: 'es' | 'en'): string {
  const option = property.options?.find(
    (item) => item.id === token || item.labels[lang] === token || item.labels['en'] === token,
  );
  return option?.id ?? token;
}

function tagsOf(object: WireObject): string[] {
  const value = object.properties['tags'];
  if (Array.isArray(value)) return value.filter((tag): tag is string => typeof tag === 'string');
  return typeof value === 'string' && value !== '' ? [value] : [];
}

function listValue(value: Json | undefined): string[] {
  if (Array.isArray(value)) return value.map((item) => readValue(item)).filter((item) => item !== '');
  return value === undefined || value === null ? [] : [readValue(value)];
}

function dateValue(value: Json | undefined): string {
  if (typeof value === 'string') return value.slice(0, 10);
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const start = value['start'];
    return typeof start === 'string' ? start.slice(0, 10) : '';
  }
  return '';
}

function readValue(value: Json | undefined): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? '✓' : '';
  if (Array.isArray(value)) return value.map((item) => readValue(item)).filter((item) => item !== '').join(', ');
  if (isObject(value)) {
    const start = str(value['start']);
    const end = str(value['end']);
    if (start !== '') return end !== '' && end !== start ? `${start} → ${end}` : start;
    return Object.keys(value).length > 0 ? '{…}' : '';
  }
  return '';
}

function str(value: Json | undefined): string {
  return typeof value === 'string' ? value : '';
}

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Heading outline (H1–H4 table of contents) to orient and jump inside long notes. */
function DocumentOutline({ object }: { object: WireObject }) {
  const { t } = useApp();
  const headings = useMemo(() => {
    const raw = Array.isArray(object.properties['blocks']) ? (object.properties['blocks'] as Json[]) : [];
    const out: Array<{ id: string; level: number; text: string }> = [];
    for (const block of raw) {
      if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
      const rec = block as JsonObject;
      if (rec['type'] !== 'heading') continue;
      const id = typeof rec['id'] === 'string' ? rec['id'] : '';
      const level = typeof rec['level'] === 'number' ? Math.min(4, Math.max(1, Math.trunc(rec['level']))) : 1;
      const runs = Array.isArray(rec['runs']) ? (rec['runs'] as Json[]) : [];
      const text =
        typeof rec['text'] === 'string' && rec['text'].trim() !== ''
          ? rec['text'].trim()
          : runs
              .map((r) => (r && typeof r === 'object' && !Array.isArray(r) && typeof r['text'] === 'string' ? r['text'] : ''))
              .join('')
              .trim();
      if (id !== '' && text !== '') out.push({ id, level, text });
    }
    return out;
  }, [object]);

  if (headings.length === 0) return null;

  const jumpTo = (blockId: string) => {
    const el = document.querySelector<HTMLElement>(`[data-block="${blockId}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const editable = el.querySelector<HTMLElement>('[data-text-root]');
    editable?.focus({ preventScroll: true });
  };

  return (
    <section className="insp-outline" aria-label={t.editor.outline}>
      <h3 className="insp-title">{t.editor.outline}</h3>
      <nav className="insp-outline-list">
        {headings.map((h, i) => (
          <button
            key={h.id}
            type="button"
            className={`insp-outline-item is-h${h.level}${i === 0 ? ' is-active' : ''}`}
            onClick={() => jumpTo(h.id)}
          >
            <span className="insp-outline-text">{h.text}</span>
          </button>
        ))}
      </nav>
    </section>
  );
}

/** One line saying what the OG request did; on any failure it also says nothing was changed. */
function ogMessage(t: Shape<typeof es>, outcome: EnrichOutcome): string {
  const og = t.editor.og;
  switch (outcome.status) {
    case 'updated': {
      const parts = [
        outcome.title ? og.partTitle : '',
        outcome.description ? og.partDescription : '',
        outcome.cover ? og.partCover : '',
      ].filter((part) => part !== '');
      return parts.length > 0 ? og.updated(parts.join(', ')) : og.updatedMeta;
    }
    case 'unchanged':
      return og.unchanged;
    case 'fallback':
      return og.fallback;
    case 'no_server':
      return og.noServer;
    case 'http_error':
      return og.httpError(outcome.code);
    case 'network_error':
      return og.networkError;
    case 'skipped':
      return og.skipped;
  }
}
