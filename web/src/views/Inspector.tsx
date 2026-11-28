// Right pane (screens 29/38): for an object tab it shows the type, tags, the properties of the
// type definition, the loose properties kept after a type change and the backlinks. For any other
// tab it shows a compact "Explorar" panel with shortcuts and recent objects.

import { useState } from 'react';
import { useApp, useWorkspace, type Tab } from '../state/app';
import { Orb, type OrbKind } from '../components/Primitives';
import { propertyLabel, typeLabel, type PropertyDef, type TypeDef } from '../core/model/typedef';
import type { Json, JsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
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
  if (tab.kind === 'object' && tab.target) return <ObjectInspector objectId={tab.target} />;
  return <ExplorePanel />;
}

function ObjectInspector({ objectId }: { objectId: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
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
      <section className="inspector-section">
        <div className="label">{t.editor.types}</div>
        <div className="insp-type">
          <Orb kind={ORB_KIND[object.type_id] ?? 'note'} size={22} />
          <select
            className="select"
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
        </div>
      </section>

      <section className="inspector-section">
        <div className="label">{t.nav.tags}</div>
        <div className="insp-tags">
          {tagsOf(object).map((name) => (
            <span key={name} className="insp-tag">
              #{name}
              <button
                type="button"
                aria-label={`${t.actions.remove} #${name}`}
                title={t.actions.remove}
                onClick={() => void ws.removeTag(objectId, name)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <TagForm objectId={objectId} key={objectId} />
      </section>

      {def && def.properties.length > 0 ? (
        <section className="inspector-section">
          <div className="label">{t.editor.properties}</div>
          {(def.properties ?? [])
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
        </section>
      ) : null}

      <section className="inspector-section">
        <div className="label">{`${t.editor.backlinks} · ${backlinks.length}`}</div>
        {backlinks.length === 0 ? (
          <p className="muted">{t.person.noBacklinks}</p>
        ) : (
          <ul className="insp-backlinks">
            {backlinks.slice(0, 10).map((id) => {
              const source = ws.get(id);
              return (
                <li key={id}>
                  <button type="button" className="insp-backlink" onClick={() => app.openObject(id)}>
                    <Orb kind={ORB_KIND[source?.type_id ?? 'note'] ?? 'note'} size={12} />
                    <span>{source?.title || t.editor.untitled}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {loose.length > 0 ? (
        <section className="inspector-section">
          <div className="label">{t.editor.looses}</div>
          <p className="insp-hint">{t.editor.loosesHint}</p>
          <ul className="insp-loose">
            {loose.map((key) => (
              <li key={key}>
                <span className="mono insp-loose-key">{key}</span>
                <span className="mono insp-loose-value">{readValue(object.properties[key])}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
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

  if (property.kind === 'checkbox') {
    return (
      <label className="insp-check">
        <input
          type="checkbox"
          checked={value === true}
          onChange={(event) => onWrite(property.key, event.target.checked ? true : undefined)}
        />
        <span>{label}</span>
      </label>
    );
  }

  if (property.kind === 'select') {
    return (
      <label className="insp-field">
        <span>{label}</span>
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
      <label className="insp-field">
        <span>{label}</span>
        <input
          className="input"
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
      <label className="insp-field">
        <span>{label}</span>
        <input
          className="input"
          type="date"
          defaultValue={dateValue(value)}
          onBlur={(event) => onWrite(property.key, event.target.value === '' ? undefined : event.target.value)}
        />
      </label>
    );
  }

  if (property.kind === 'multi_select') {
    return (
      <label className="insp-field">
        <span>{label}</span>
        <input
          className="input"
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
      <div className="insp-field">
        <span>{label}</span>
        <span className="mono insp-static">{listValue(value).join(', ')}</span>
      </div>
    );
  }

  if (property.kind === 'media') {
    return (
      <div className="insp-field">
        <span>{label}</span>
        <span className="mono insp-static">{readValue(value)}</span>
      </div>
    );
  }

  return (
    <label className="insp-field">
      <span>{label}</span>
      <input
        className="input"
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
  const recent = ws
    .all()
    .filter((object) => object.trashed_at === '' && object.properties['is_template'] !== true)
    .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
    .slice(0, 6);

  return (
    <>
      <section className="inspector-section">
        <div className="label">{t.views.overview}</div>
        <div className="insp-shortcuts">
          <button type="button" className="insp-shortcut" onClick={() => app.openView('graph')}>
            <span aria-hidden="true">✳</span>
            {t.nav.graph}
          </button>
          <button type="button" className="insp-shortcut" onClick={() => app.setPalette(true)}>
            <span aria-hidden="true">⌕</span>
            {t.nav.search}
          </button>
          <button type="button" className="insp-shortcut" onClick={() => app.openView('tags')}>
            <span aria-hidden="true">#</span>
            {t.nav.tags}
          </button>
          <button
            type="button"
            className="insp-shortcut"
            onClick={() => {
              void ws.create({ typeId: 'note' }).then((object) => app.openObject(object.id));
            }}
          >
            <span aria-hidden="true">+</span>
            {t.nav.new}
          </button>
        </div>
      </section>

      <section className="inspector-section">
        <div className="label">{t.search.objects}</div>
        {recent.length === 0 ? (
          <p className="muted">{t.views.empty}</p>
        ) : (
          <ul className="insp-recent">
            {recent.map((object) => (
              <li key={object.id}>
                <button type="button" className="insp-recent-item" onClick={() => app.openObject(object.id)}>
                  <Orb kind={ORB_KIND[object.type_id] ?? 'note'} size={12} />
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
