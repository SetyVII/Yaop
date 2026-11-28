// Object Types manager & creator for Web (paridad con `desktop/qml/TypesPage.qml` + Capacities).
// Left rail lists custom & base types; right pane creates a new type (with starter templates)
// or edits an existing type's properties, select/multi-select options, and object templates.

import { useMemo, useState } from 'react';
import { Icon, TypeChip } from '../components/Icon';
import {
  STANDARD_PALETTE,
  STANDARD_TYPES,
  paletteName,
  propertyLabel,
  typeLabel,
  type PropertyDef,
  type PropertyKind,
  type PropertyOption,
  type TypeDef,
} from '../core/model/typedef';
import { typeSlug } from '../core/query/datequery';
import { useApp, useWorkspace } from '../state/app';
import './views.css';

const KINDS: readonly PropertyKind[] = ['text', 'number', 'date', 'select', 'multi_select', 'checkbox', 'url', 'object'];

interface TypeStarter {
  id: string;
  es: string;
  en: string;
  props: Array<{ key: string; es: string; en: string; kind: PropertyKind; options?: PropertyOption[] }>;
}

const STARTERS: readonly TypeStarter[] = [
  {
    id: 'meeting',
    es: 'Reunión',
    en: 'Meeting',
    props: [
      { key: 'date', es: 'Fecha', en: 'Date', kind: 'date' },
      { key: 'attendees', es: 'Asistentes', en: 'Attendees', kind: 'object' },
      {
        key: 'status',
        es: 'Estado',
        en: 'Status',
        kind: 'select',
        options: [
          { id: 'planned', labels: { es: 'Planificada', en: 'Planned' }, color: 'blue' },
          { id: 'done', labels: { es: 'Realizada', en: 'Done' }, color: 'green' },
        ],
      },
    ],
  },
  {
    id: 'recipe',
    es: 'Receta',
    en: 'Recipe',
    props: [
      { key: 'prep_minutes', es: 'Tiempo (min)', en: 'Time (min)', kind: 'number' },
      { key: 'source', es: 'Fuente', en: 'Source', kind: 'url' },
      {
        key: 'meal',
        es: 'Comida',
        en: 'Meal',
        kind: 'select',
        options: [
          { id: 'breakfast', labels: { es: 'Desayuno', en: 'Breakfast' }, color: 'orange' },
          { id: 'lunch', labels: { es: 'Almuerzo', en: 'Lunch' }, color: 'green' },
          { id: 'dinner', labels: { es: 'Cena', en: 'Dinner' }, color: 'purple' },
        ],
      },
    ],
  },
  {
    id: 'idea',
    es: 'Idea',
    en: 'Idea',
    props: [
      {
        key: 'stage',
        es: 'Fase',
        en: 'Stage',
        kind: 'select',
        options: [
          { id: 'seed', labels: { es: 'Semilla', en: 'Seed' }, color: 'yellow' },
          { id: 'exploring', labels: { es: 'Explorando', en: 'Exploring' }, color: 'blue' },
          { id: 'ready', labels: { es: 'Lista', en: 'Ready' }, color: 'green' },
        ],
      },
      { key: 'favorite', es: 'Destacada', en: 'Starred', kind: 'checkbox' },
    ],
  },
];

const STANDARD_IDS = new Set(STANDARD_TYPES.map((t) => t.id));

export function TypesView({ initialTypeId }: { initialTypeId?: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;

  const [creating, setCreating] = useState(!initialTypeId);
  const [selectedId, setSelectedId] = useState(initialTypeId || 'note');

  // Create form state
  const [draftName, setDraftName] = useState('');
  const [draftProps, setDraftProps] = useState<PropertyDef[]>([
    { key: 'date', labels: { es: 'Fecha', en: 'Date' }, kind: 'date' },
    { key: 'status', labels: { es: 'Estado', en: 'Status' }, kind: 'select', options: [] },
  ]);
  const [newDraftPropName, setNewDraftPropName] = useState('');
  const [newDraftPropKind, setNewDraftPropKind] = useState<PropertyKind>('text');

  // Edit existing type state
  const [addPropName, setAddPropName] = useState('');
  const [addPropKind, setAddPropKind] = useState<PropertyKind>('text');
  const [optionInputs, setOptionInputs] = useState<Record<string, string>>({});

  const customTypes = useMemo(() => ws.customTypes(), [ws, app.version]);
  const standardTypes = useMemo(
    () => ws.standardTypes().filter((d) => d.id !== 'tag' && d.id !== 'set'),
    [ws, app.version],
  );
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const obj of ws.all()) {
      if (obj.trashed_at !== '' || obj.properties['is_template'] === true) continue;
      map.set(obj.type_id, (map.get(obj.type_id) ?? 0) + 1);
    }
    return map;
  }, [ws, app.version]);

  const activeDef: TypeDef | undefined = !creating ? ws.typeDef(selectedId) : undefined;
  const templates = useMemo(() => {
    if (!activeDef) return [];
    return ws
      .all()
      .filter((o) => o.trashed_at === '' && o.type_id === activeDef.id && o.properties['is_template'] === true);
  }, [ws, activeDef, app.version]);

  const applyStarter = (starter: TypeStarter) => {
    setDraftName(lang === 'es' ? starter.es : starter.en);
    setDraftProps(
      starter.props.map((p) => ({
        key: p.key,
        labels: { es: p.es, en: p.en },
        kind: p.kind,
        ...(p.options ? { options: p.options } : {}),
      })),
    );
  };

  const addDraftProp = () => {
    const name = newDraftPropName.trim();
    if (name === '') return;
    const key = typeSlug(name).replace(/-/g, '_') || `prop_${draftProps.length + 1}`;
    if (draftProps.some((p) => p.key === key)) return;
    setDraftProps((prev) => [
      ...prev,
      {
        key,
        labels: { es: name, en: name },
        kind: newDraftPropKind,
        ...(newDraftPropKind === 'select' || newDraftPropKind === 'multi_select' ? { options: [] } : {}),
      },
    ]);
    setNewDraftPropName('');
  };

  const handleCreateType = async (event: React.FormEvent) => {
    event.preventDefault();
    const clean = draftName.trim();
    if (clean === '') return;
    let id = typeSlug(clean);
    if (id === '' || ws.typeDef(id)) id = `${id || 'type'}_${Math.random().toString(16).slice(2, 6)}`;
    const def: TypeDef = {
      id,
      labels: { es: clean, en: clean },
      properties: draftProps,
    };
    await ws.saveType(def);
    setSelectedId(id);
    setCreating(false);
    setDraftName('');
    app.toast(t.typesPage.created(clean));
  };

  const handleAddProperty = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeDef) return;
    const name = addPropName.trim();
    if (name === '') return;
    const key = typeSlug(name).replace(/-/g, '_');
    if (key === '' || activeDef.properties.some((p) => p.key === key)) return;
    const nextProp: PropertyDef = {
      key,
      labels: { es: name, en: name },
      kind: addPropKind,
      ...(addPropKind === 'select' || addPropKind === 'multi_select' ? { options: [] } : {}),
    };
    const nextDef: TypeDef = {
      ...activeDef,
      properties: [...activeDef.properties, nextProp],
    };
    await ws.saveType(nextDef);
    setAddPropName('');
    app.toast(t.toast.saved);
  };

  const handleRemoveProperty = async (key: string) => {
    if (!activeDef) return;
    const nextDef: TypeDef = {
      ...activeDef,
      properties: activeDef.properties.filter((p) => p.key !== key),
    };
    await ws.saveType(nextDef);
    app.toast(t.toast.saved);
  };

  const handleAddOption = async (propKey: string) => {
    if (!activeDef) return;
    const raw = (optionInputs[propKey] ?? '').trim();
    if (raw === '') return;
    const optId = typeSlug(raw).replace(/-/g, '_') || `opt_${Date.now()}`;
    const color = STANDARD_PALETTE[Math.floor(Math.random() * STANDARD_PALETTE.length)] ?? 'blue';
    const nextDef: TypeDef = {
      ...activeDef,
      properties: activeDef.properties.map((p) => {
        if (p.key !== propKey) return p;
        const existing = p.options ?? [];
        if (existing.some((o) => o.id === optId)) return p;
        return {
          ...p,
          options: [...existing, { id: optId, labels: { es: raw, en: raw }, color }],
        };
      }),
    };
    await ws.saveType(nextDef);
    setOptionInputs((prev) => ({ ...prev, [propKey]: '' }));
    app.toast(t.toast.saved);
  };

  const handleCreateTemplate = async () => {
    if (!activeDef) return;
    const created = await ws.create({
      typeId: activeDef.id,
      title: `${typeLabel(activeDef, lang)} · ${t.typesPage.template}`,
      properties: { is_template: true },
    });
    app.openObject(created.id);
  };

  const isStandardProp = (typeId: string, key: string): boolean => {
    const std = STANDARD_TYPES.find((s) => s.id === typeId);
    return Boolean(std?.properties.some((p) => p.key === key));
  };

  return (
    <div className="page types-page">
      <header className="page-head">
        <span className="type-orb type-chip-note">
          <Icon name="library" size={20} />
        </span>
        <div className="titles">
          <h1>{t.nav.types}</h1>
          <span className="sub">{t.typesPage.subtitle}</span>
        </div>
        <div className="tools">
          <button
            type="button"
            className="button"
            data-variant={creating ? 'primary' : undefined}
            onClick={() => setCreating(true)}
          >
            <Icon name="plus" size={14} /> {t.typesPage.newType}
          </button>
        </div>
      </header>

      <div className="types-layout">
        <nav className="types-rail" aria-label={t.nav.types}>
          {customTypes.length > 0 ? (
            <>
              <div className="types-rail-heading">{t.typesPage.customTypes}</div>
              {customTypes.map((def) => (
                <button
                  key={def.id}
                  type="button"
                  className="types-rail-item"
                  aria-current={!creating && selectedId === def.id ? 'true' : undefined}
                  onClick={() => {
                    setSelectedId(def.id);
                    setCreating(false);
                  }}
                >
                  <TypeChip typeId={def.id} size={18} />
                  <span className="types-rail-name">{typeLabel(def, lang)}</span>
                  <span className="mono">{counts.get(def.id) ?? 0}</span>
                </button>
              ))}
            </>
          ) : null}

          <div className="types-rail-heading">{t.typesPage.baseTypes}</div>
          {standardTypes.map((def) => (
            <button
              key={def.id}
              type="button"
              className="types-rail-item"
              aria-current={!creating && selectedId === def.id ? 'true' : undefined}
              onClick={() => {
                setSelectedId(def.id);
                setCreating(false);
              }}
            >
              <TypeChip typeId={def.id} size={18} />
              <span className="types-rail-name">{typeLabel(def, lang)}</span>
              <span className="mono">{counts.get(def.id) ?? 0}</span>
            </button>
          ))}
        </nav>

        <div className="types-main">
          {creating ? (
            <form className="types-card" onSubmit={(e) => void handleCreateType(e)}>
              <h2>{t.typesPage.createHeading}</h2>
              <p className="muted">{t.typesPage.startersHint}</p>

              <div className="types-starters">
                {STARTERS.map((s) => (
                  <button key={s.id} type="button" className="pill" onClick={() => applyStarter(s)}>
                    + {lang === 'es' ? s.es : s.en}
                  </button>
                ))}
              </div>

              <label className="types-field">
                <span>{t.typesPage.nameLabel}</span>
                <input
                  className="input"
                  value={draftName}
                  placeholder={t.typesPage.namePlaceholder}
                  autoFocus
                  onChange={(e) => setDraftName(e.target.value)}
                />
              </label>

              <div className="types-section-head">{t.editor.properties}</div>
              <div className="types-prop-list">
                {draftProps.map((prop) => (
                  <div key={prop.key} className="types-prop-row">
                    <span className="types-prop-name">{propertyLabel(prop, lang)}</span>
                    <span className="mono types-prop-kind">{t.typesPage.kinds[prop.kind] ?? prop.kind}</span>
                    <button
                      type="button"
                      className="button"
                      data-variant="ghost"
                      onClick={() => setDraftProps((prev) => prev.filter((p) => p.key !== prop.key))}
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="types-add-prop">
                <input
                  className="input"
                  value={newDraftPropName}
                  placeholder={t.typesPage.propNamePlaceholder}
                  onChange={(e) => setNewDraftPropName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addDraftProp();
                    }
                  }}
                />
                <select
                  className="select"
                  value={newDraftPropKind}
                  onChange={(e) => setNewDraftPropKind(e.target.value as PropertyKind)}
                >
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t.typesPage.kinds[k]}
                    </option>
                  ))}
                </select>
                <button type="button" className="button" onClick={addDraftProp}>
                  <Icon name="plus" size={13} /> {t.typesPage.addProp}
                </button>
              </div>

              <div className="types-actions">
                <button type="submit" className="button" data-variant="primary" disabled={draftName.trim() === ''}>
                  {t.typesPage.createButton}
                </button>
              </div>
            </form>
          ) : activeDef ? (
            <div className="types-card">
              <div className="types-detail-head">
                <TypeChip typeId={activeDef.id} size={28} />
                <div className="titles">
                  <h2>{typeLabel(activeDef, lang)}</h2>
                  <span className="mono muted">
                    {STANDARD_IDS.has(activeDef.id) ? t.typesPage.baseTypeBadge : t.typesPage.customTypeBadge} ·{' '}
                    {t.views.objectsCount(counts.get(activeDef.id) ?? 0)}
                  </span>
                </div>
                <button
                  type="button"
                  className="button"
                  onClick={() => app.openView('library', activeDef.id)}
                >
                  {t.actions.open} <Icon name="open" size={13} />
                </button>
              </div>

              <div className="types-section-head">{t.editor.properties}</div>
              <div className="types-prop-list">
                {activeDef.properties
                  .filter((p) => p.key !== 'blocks' && p.key !== 'tags')
                  .map((prop) => {
                    const std = isStandardProp(activeDef.id, prop.key);
                    const hasOpts = prop.kind === 'select' || prop.kind === 'multi_select';
                    return (
                      <div key={prop.key} className="types-prop-card">
                        <div className="types-prop-row">
                          <span className="types-prop-name">{propertyLabel(prop, lang)}</span>
                          <span className="mono types-prop-kind">{t.typesPage.kinds[prop.kind] ?? prop.kind}</span>
                          {!std ? (
                            <button
                              type="button"
                              className="button"
                              data-variant="ghost"
                              aria-label={t.actions.delete}
                              onClick={() => void handleRemoveProperty(prop.key)}
                            >
                              <Icon name="trash" size={13} />
                            </button>
                          ) : null}
                        </div>
                        {hasOpts ? (
                          <div className="types-options">
                            <div className="types-option-chips">
                              {(prop.options ?? []).map((opt) => {
                                const c = paletteName(opt.color);
                                return (
                                  <span
                                    key={opt.id}
                                    className="insp-chip"
                                    style={{ background: `var(--pal-${c})`, color: `var(--pal-${c}-ink)` }}
                                  >
                                    {opt.labels[lang] ?? opt.labels['en'] ?? opt.id}
                                  </span>
                                );
                              })}
                            </div>
                            <div className="types-option-add">
                              <input
                                className="input"
                                value={optionInputs[prop.key] ?? ''}
                                placeholder={t.typesPage.newOptionPlaceholder}
                                onChange={(e) =>
                                  setOptionInputs((prev) => ({ ...prev, [prop.key]: e.target.value }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleAddOption(prop.key);
                                  }
                                }}
                              />
                              <button
                                type="button"
                                className="button"
                                onClick={() => void handleAddOption(prop.key)}
                              >
                                <Icon name="plus" size={12} />
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
              </div>

              <form className="types-add-prop" onSubmit={(e) => void handleAddProperty(e)}>
                <input
                  className="input"
                  value={addPropName}
                  placeholder={t.typesPage.propNamePlaceholder}
                  onChange={(e) => setAddPropName(e.target.value)}
                />
                <select
                  className="select"
                  value={addPropKind}
                  onChange={(e) => setAddPropKind(e.target.value as PropertyKind)}
                >
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t.typesPage.kinds[k]}
                    </option>
                  ))}
                </select>
                <button type="submit" className="button" data-variant="primary" disabled={addPropName.trim() === ''}>
                  <Icon name="plus" size={13} /> {t.typesPage.addProp}
                </button>
              </form>

              <div className="types-section-head">
                <span>{t.typesPage.templates}</span>
                <button type="button" className="button" data-variant="ghost" onClick={() => void handleCreateTemplate()}>
                  <Icon name="plus" size={13} /> {t.typesPage.newTemplate}
                </button>
              </div>
              {templates.length === 0 ? (
                <p className="muted">{t.typesPage.noTemplates}</p>
              ) : (
                <div className="types-templates">
                  {templates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      className="types-template-row"
                      onClick={() => app.openObject(tpl.id)}
                    >
                      <Icon name="note" size={14} />
                      <span>{tpl.title || t.editor.untitled}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
