// Right pane (screens 29/38): for an object tab it shows the type, tags, the properties of the
// type definition, the loose properties kept after a type change and the backlinks. For any other
// tab it shows a compact "Explorar" panel with shortcuts and recent objects. A daily note (and
// "Hoy") gets the day panel: month, habits, tasks and what was created or refers to the day.

import { useMemo, useState } from 'react';
import { useApp, useWorkspace, type Tab } from '../state/app';
import { Orb, Segmented, type OrbKind } from '../components/Primitives';
import { formatDay } from '../i18n';
import { Icon } from '../components/Icon';
import { propertyLabel, typeLabel, type PropertyDef, type TypeDef } from '../core/model/typedef';
import type { Json, JsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { DayPanel } from './DayPanel';
import { noteDay } from './journalday';
import { dailyId, localDate } from '../state/workspace';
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
  const [pane, setPane] = useState<'props' | 'links'>('props');
  const object = ws.get(objectId);
  if (!object) {
    return <div className="inspector-section muted">{t.editor.untitled}</div>;
  }

  const def = ws.typeDef(object.type_id);
  const typeMap = new Map<string, TypeDef>();
  for (const item of [...ws.standardTypes(), ...ws.customTypes()]) typeMap.set(item.id, item);
  const backlinks = ws.backlinks(objectId);
  const keys = new Set((def?.properties ?? []).map((property) => property.key));
  const loose = Object.keys(object.properties)
    .filter((key) => !keys.has(key) && !SPECIAL_KEYS.has(key) && !key.startsWith('d:'))
    .sort();

  const write = (key: string, value: Json | undefined) => {
    void ws.patch(objectId, (draft) => {
      const properties = { ...draft.properties };
      if (value === undefined) delete properties[key];
      else properties[key] = value;
      draft.properties = properties;
    });
  };

  return (
    <>
      <Segmented
        label={t.editor.properties}
        value={pane}
        onChange={setPane}
        options={[
          { value: 'props', label: t.editor.properties },
          { value: 'links', label: `${t.editor.links} · ${backlinks.length}` },
        ]}
      />

      {pane === 'props' ? (
        <div className="insp-pane" key="props">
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
            {object.created_at ? (
              <div className="insp-prop">
                <span className="insp-prop-label">{t.editor.created}</span>
                <span className="insp-prop-value">{formatDay(object.created_at.slice(0, 10), lang, { weekday: undefined })}</span>
              </div>
            ) : null}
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
            <div className="insp-prop">
              <span className="insp-prop-label">{t.editor.state}</span>
              <span className="insp-prop-value insp-ok">
                <span className="insp-ok-dot" aria-hidden="true" />
                {t.editor.encryptedLocal}
              </span>
            </div>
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
        </div>
      ) : null}

      {pane === 'links' || backlinks.length > 0 ? (
        <div className="insp-pane" key="links">
          <div className="insp-section-label">{`${t.editor.backlinks} · ${backlinks.length}`}</div>
          {backlinks.length === 0 ? (
            <p className="muted">{t.person.noBacklinks}</p>
          ) : (
            <ul className="insp-backlinks anim-stagger">
              {backlinks.slice(0, pane === 'links' ? 30 : 3).map((id) => {
                const source = ws.get(id);
                const snippet = source ? mentionSnippet(source, object.title) : '';
                return (
                  <li key={id}>
                    <button type="button" className="insp-backlink-card" onClick={() => app.openObject(id)}>
                      <span className="insp-backlink-head">
                        <Orb kind={ORB_KIND[source?.type_id ?? 'note'] ?? 'note'} size={10} />
                        <strong>{source?.title || t.editor.untitled}</strong>
                        <span className="insp-backlink-type">{ws.typeLabel(source?.type_id ?? 'note', lang)}</span>
                      </span>
                      {snippet !== '' ? <span className="insp-snippet">«…{snippet}…»</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </>
  );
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
      <label className="insp-prop">
        <span className="insp-prop-label">{label}</span>
        <input
          className="input"
          placeholder={empty}
          type="date"
          defaultValue={dateValue(value)}
          onBlur={(event) => onWrite(property.key, event.target.value === '' ? undefined : event.target.value)}
        />
      </label>
    );
  }

  if (property.kind === 'multi_select') {
    return (
      <label className="insp-prop">
        <span className="insp-prop-label">{label}</span>
        <input
          className="input"
          placeholder={empty}
          defaultValue={listValue(value).join(', ')}
          onBlur={(event) => {
            const list = event.target.value
              .split(',')
              .map((item) => item.trim())
              .filter((item) => item !== '')
              .map((item) => optionId(property, item, lang));
            onWrite(property.key, list.length > 0 ? list : undefined);
          }}
        />
      </label>
    );
  }

  if (property.kind === 'object') {
    return (
      <div className="insp-prop">
        <span className="insp-prop-label">{label}</span>
        <span className="mono insp-static">{listValue(value).join(', ')}</span>
      </div>
    );
  }

  if (property.kind === 'media') {
    return (
      <div className="insp-prop">
        <span className="insp-prop-label">{label}</span>
        <span className="mono insp-static">{readValue(value)}</span>
      </div>
    );
  }

  return (
    <label className="insp-prop">
      <span className="insp-prop-label">{label}</span>
      <input
        className="input"
        placeholder={empty}
        defaultValue={str(value)}
        onBlur={(event) => onWrite(property.key, event.target.value === '' ? undefined : event.target.value)}
      />
    </label>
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
        .slice(0, 6),
    [ws, app.version],
  );

  return (
    <>
      <section className="inspector-section">
        <h3 className="insp-title">{t.views.explore}</h3>
        <div className="insp-cards anim-stagger">
          <button type="button" className="insp-card" onClick={() => app.openView('graph')}>
            <Orb kind="book" size={24} />
            <strong>{t.nav.graph}</strong>
            <span>{t.views.graphHint}</span>
          </button>
          <button type="button" className="insp-card" onClick={() => app.setPalette(true)}>
            <Orb kind="journal" size={24} />
            <strong>{t.nav.search}</strong>
            <span>{t.views.searchHint}</span>
          </button>
        </div>
        <div className="insp-shortcuts">
          <button type="button" className="pill" onClick={() => app.openView('tags')}>
            <Icon name="tags" size={13} />
            {t.nav.tags}
          </button>
          <button
            type="button"
            className="pill"
            onClick={() => {
              void ws.create({ typeId: 'note' }).then((object) => app.openObject(object.id));
            }}
          >
            <Icon name="plus" size={13} />
            {t.nav.new}
          </button>
        </div>
      </section>

      <section className="inspector-section">
        <div className="insp-row-head">
          <span className="insp-subtitle">{t.views.relevant}</span>
          <button type="button" className="insp-link" onClick={() => app.setPalette(true)}>
            <Icon name="search" size={12} /> {t.views.findMore}
          </button>
        </div>
        {recent.length === 0 ? (
          <p className="muted">{t.views.empty}</p>
        ) : (
          <ul className="insp-recent anim-stagger">
            {recent.map((object) => (
              <li key={object.id}>
                <button type="button" className="insp-recent-item" onClick={() => app.openObject(object.id)}>
                  <span className={`type-chip type-chip-${ORB_KIND[object.type_id] ?? 'note'}`} aria-hidden="true">
                    <span />
                  </span>
                  <span>{object.title || t.editor.untitled}</span>
                  <span className="mono">{ws.typeLabel(object.type_id, lang)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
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
