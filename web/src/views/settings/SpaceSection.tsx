// Settings › space: the types hub (screen 17) — types, their properties and select options.

import { useState } from 'react';
import { useApp } from '../../state/app';
import {
  STANDARD_PALETTE,
  emptyTypeDef,
  paletteName,
  propertyLabel,
  typeLabel,
  type PropertyDef,
  type PropertyKind,
  type PropertyOption,
  type TypeDef,
} from '../../core/model/typedef';
import type { Workspace } from '../../state/workspace';
import type { Lang } from '../../i18n';
import { Row } from './shared';

const PROPERTY_KINDS: PropertyKind[] = [
  'text',
  'number',
  'date',
  'select',
  'multi_select',
  'checkbox',
  'url',
  'object',
  'media',
];

export function SpaceSection({ ws, query }: { ws: Workspace; query: string }) {
  const app = useApp();
  const { t, lang } = app;
  const [newName, setNewName] = useState('');
  const custom = ws.customTypes();
  const standard = ws.standardTypes();

  const createType = async () => {
    const name = newName.trim();
    if (name === '') return;
    const def = emptyTypeDef(newTypeId(name), name);
    await ws.saveType(def);
    setNewName('');
    app.toast(t.toast.saved);
  };

  return (
    <div className="settings-rows">
      <Row label={t.settings.types} hint={t.settings.typesHint} query={query} wide />

      <Row label={t.settings.newType} query={query}>
        <div className="row">
          <input
            className="input"
            value={newName}
            aria-label={t.settings.newType}
            placeholder={t.settings.newType}
            onChange={(event) => setNewName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void createType();
              }
            }}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" className="button" disabled={newName.trim() === ''} onClick={() => void createType()}>
            {t.actions.create}
          </button>
        </div>
      </Row>

      {custom.map((def) => (
        <TypeCard
          key={def.id}
          def={def}
          lang={lang}
          query={query}
          allTypes={[...standard, ...custom]}
          onSave={(next) => void ws.saveType(next)}
        />
      ))}

      <Row label={t.nav.types} query={query} wide>
        <ul className="settings-type-list">
          {standard.map((def) => {
            const merged = ws.typeDef(def.id) ?? def;
            return (
              <li key={def.id} className="settings-type">
                <details>
                  <summary className="settings-type-name" style={{ cursor: 'pointer' }}>
                    {typeLabel(merged, lang)}
                  </summary>
                  <TypeCard
                    def={merged}
                    lang={lang}
                    query=""
                    allTypes={[...standard, ...custom]}
                    onSave={(next) => void ws.saveType(next)}
                    inline
                  />
                </details>
              </li>
            );
          })}
        </ul>
      </Row>
    </div>
  );
}

function TypeCard({
  def,
  lang,
  query,
  allTypes,
  onSave,
  inline = false,
}: {
  def: TypeDef;
  lang: Lang;
  query: string;
  allTypes: TypeDef[];
  onSave: (def: TypeDef) => void;
  inline?: boolean;
}) {
  const { t } = useApp();
  const [key, setKey] = useState('');
  const [kind, setKind] = useState<PropertyKind>('text');
  const [targetType, setTargetType] = useState('');

  const body = (
    <div className="settings-type">
      {inline ? null : <span className="settings-type-name">{typeLabel(def, lang)}</span>}
      <PropertyList def={def} lang={lang} />
      <div className="row settings-wrap">
        <input
          className="input settings-property-key"
          value={key}
          aria-label={t.settings.addProperty}
          placeholder={t.settings.addProperty}
          onChange={(event) => setKey(event.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <select
          className="select settings-property-kind"
          value={kind}
          aria-label={t.settings.properties}
          onChange={(event) => setKind(event.target.value as PropertyKind)}
        >
          {PROPERTY_KINDS.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
        {kind === 'object' ? (
          <select
            className="select settings-property-kind"
            value={targetType}
            aria-label={t.editor.type}
            onChange={(event) => setTargetType(event.target.value)}
          >
            <option value="">{t.nav.libraryAll}</option>
            {allTypes.map((typeOption) => (
              <option key={typeOption.id} value={typeOption.id}>
                {typeLabel(typeOption, lang)}
              </option>
            ))}
          </select>
        ) : null}
        <button
          type="button"
          className="button"
          disabled={key.trim() === ''}
          onClick={() => {
            const clean = propertyKeyOf(key);
            if (clean === '') return;
            onSave(
              withProperty(def, {
                key: clean,
                labels: { es: clean, en: clean },
                kind,
                ...(kind === 'object' && targetType !== '' ? { target_type: targetType } : {}),
              }),
            );
            setKey('');
          }}
        >
          {t.settings.addProperty}
        </button>
      </div>
      {def.properties
        .filter((property) => property.kind === 'object' || property.key === 'author' || property.key === 'recommended_by')
        .map((property) => (
          <div key={`ref-${property.key}`} className="row settings-wrap">
            <span className="settings-label">
              {propertyLabel(property, lang)} (@)
            </span>
            <select
              className="select settings-property-kind"
              value={property.target_type ?? ''}
              aria-label={propertyLabel(property, lang)}
              onChange={(event) => {
                const chosen = event.target.value;
                const updated: PropertyDef = {
                  ...property,
                  kind: chosen !== '' ? 'object' : property.kind,
                  ...(chosen !== '' ? { target_type: chosen } : { target_type: undefined }),
                };
                onSave({
                  ...def,
                  properties: def.properties.map((p) => (p.key === property.key ? updated : p)),
                });
              }}
            >
              <option value="">{t.nav.libraryAll}</option>
              {allTypes.map((typeOption) => (
                <option key={typeOption.id} value={typeOption.id}>
                  {typeLabel(typeOption, lang)}
                </option>
              ))}
            </select>
          </div>
        ))}
      {def.properties
        .filter((property) => property.kind === 'select' || property.kind === 'multi_select')
        .map((property) => (
          <OptionEditor
            key={property.key}
            def={def}
            property={property}
            lang={lang}
            onSave={onSave}
          />
        ))}
    </div>
  );

  if (inline) return body;
  return (
    <Row label={typeLabel(def, lang)} hint={t.settings.properties} query={query} wide>
      {body}
    </Row>
  );
}

/** Option labels and pastel colours of one select property (spec/types.md §Palette). */
function OptionEditor({
  def,
  property,
  lang,
  onSave,
}: {
  def: TypeDef;
  property: PropertyDef;
  lang: Lang;
  onSave: (def: TypeDef) => void;
}) {
  const { t } = useApp();
  const [fresh, setFresh] = useState('');

  const add = () => {
    const label = fresh.trim();
    if (label === '') return;
    onSave(withOption(def, property.key, { id: newOptionId(), labels: { [lang]: label }, color: 'gray' }));
    setFresh('');
  };

  return (
    <div className="settings-options">
      <span className="settings-label">{propertyLabel(property, lang)}</span>
      <ul className="settings-option-list">
        {(property.options ?? []).map((option) => (
          <OptionRow
            key={option.id}
            option={option}
            lang={lang}
            onSave={(next) => onSave(withOption(def, property.key, next))}
          />
        ))}
      </ul>
      <div className="row">
        <input
          className="input"
          value={fresh}
          aria-label={t.settings.addProperty}
          placeholder={t.settings.addProperty}
          onChange={(event) => setFresh(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
          autoComplete="off"
          spellCheck={false}
        />
        <button type="button" className="button" data-variant="ghost" disabled={fresh.trim() === ''} onClick={add}>
          {t.actions.insert}
        </button>
      </div>
    </div>
  );
}

function OptionRow({
  option,
  lang,
  onSave,
}: {
  option: PropertyOption;
  lang: Lang;
  onSave: (option: PropertyOption) => void;
}) {
  const { t } = useApp();
  const [label, setLabel] = useState(option.labels[lang] ?? option.labels['en'] ?? option.id);
  const [color, setColor] = useState(option.color);

  return (
    <li className="settings-option">
      <input
        className="input settings-option-label"
        value={label}
        aria-label={t.settings.properties}
        onChange={(event) => setLabel(event.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
      <div className="settings-swatches" role="group" aria-label={t.settings.properties}>
        {STANDARD_PALETTE.map((name) => (
          <button
            key={name}
            type="button"
            className="settings-swatch"
            aria-pressed={color === name}
            aria-label={name}
            title={name}
            style={{ background: `var(--pal-${paletteName(name)})` }}
            onClick={() => setColor(name)}
          />
        ))}
      </div>
      <button
        type="button"
        className="button"
        data-variant="ghost"
        onClick={() => onSave({ ...option, labels: { ...option.labels, [lang]: label.trim() }, color })}
      >
        {t.actions.save}
      </button>
    </li>
  );
}

function PropertyList({ def, lang }: { def: TypeDef; lang: Lang }) {
  return (
    <ul className="settings-properties">
      {def.properties.map((property) => (
        <li key={property.key} className="settings-property">
          <span>{propertyLabel(property, lang)}</span>
          <span className="mono settings-mono">{property.kind}</span>
          {property.options === undefined || property.options.length === 0 ? null : (
            <span className="mono settings-mono">
              {(property.options ?? []).map((option) => option.labels[lang] ?? option.labels['en'] ?? option.id).join(' · ')}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function propertyKeyOf(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

function newTypeId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const suffix = randomHex(4);
  return slug === '' ? `type_${suffix}` : `${slug}_${suffix}`;
}

function newOptionId(): string {
  return `opt_${randomHex(6)}`;
}

function randomHex(bytes: number): string {
  const buffer = globalThis.crypto.getRandomValues(new Uint8Array(bytes));
  let hex = '';
  for (const byte of buffer) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

function withProperty(def: TypeDef, property: PropertyDef): TypeDef {
  return {
    ...def,
    properties: [...def.properties.filter((item) => item.key !== property.key), property],
  };
}

function withOption(def: TypeDef, key: string, option: PropertyOption): TypeDef {
  return {
    ...def,
    properties: def.properties.map((property) =>
      property.key !== key
        ? property
        : { ...property, options: [...(property.options ?? []).filter((item) => item.id !== option.id), option] },
    ),
  };
}
