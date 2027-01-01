// Inline collapsible property header inside the Web editor (Capacities-style):
// - Keeps empty optional metadata (icon, description, aliases, cover) hidden until enabled via
//   the Appearance popover, plus a Wide Layout toggle.
// - Edits all type properties inline (checkbox, number, text, url/email/phone, DatePicker,
//   select/multi_select with on-the-fly option creation, object-ref with on-the-fly object creation).

import { useEffect, useRef, useState } from 'react';
import { DatePicker } from '../components/DatePicker';
import { Icon } from '../components/Icon';
import { Popover } from '../components/Primitives';
import {
  STANDARD_PALETTE,
  paletteName,
  propertyLabel,
  type PropertyDef,
  type TypeDef,
} from '../core/model/typedef';
import { typeSlug } from '../core/query/datequery';
import { asString, type Json } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { useApp, useWorkspace } from '../state/app';
import { safeHref } from './weblink';

const QUICK_EMOJIS = ['📝', '📚', '💡', '🎯', '🚀', '🧠', '📌', '🌱', '⚡', '🔖', '👤', '🗓️'];

export interface AppearanceButtonProps {
  object: WireObject;
  wideLayout: boolean;
  onToggleWide: () => void;
  onOpenCover: () => void;
  showDesc: boolean;
  onToggleDesc: () => void;
  showAliases: boolean;
  onToggleAliases: () => void;
  readOnly: boolean;
}

export function AppearanceButton({
  object,
  wideLayout,
  onToggleWide,
  onOpenCover,
  showDesc,
  onToggleDesc,
  showAliases,
  onToggleAliases,
  readOnly,
}: AppearanceButtonProps) {
  const { t } = useApp();
  const ws = useWorkspace();
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);

  if (readOnly) return null;
  const currentIcon = asString(object.properties['icon']);

  const setIcon = (emoji: string | undefined) => {
    void ws.patch(object.id, (draft) => {
      const next = { ...draft.properties };
      if (emoji) next['icon'] = emoji;
      else delete next['icon'];
      draft.properties = next;
    });
    setEmojiOpen(false);
    setAnchor(null);
  };

  return (
    <>
      <button
        type="button"
        className="icon-button"
        title={t.editor.appearance}
        aria-label={t.editor.appearance}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setEmojiOpen(false);
          setAnchor({ x: Math.max(8, box.right - 220), y: box.bottom + 6 });
        }}
      >
        <Icon name="color" size={14} />
      </button>

      {anchor ? (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} width={220}>
          {emojiOpen ? (
            <div className="appearance-emojis">
              <div className="menu-label">{t.editor.addIcon}</div>
              <div className="emoji-grid">
                {QUICK_EMOJIS.map((em) => (
                  <button key={em} type="button" className="emoji-btn" onClick={() => setIcon(em)}>
                    {em}
                  </button>
                ))}
              </div>
              {currentIcon !== '' ? (
                <button type="button" className="menu-item is-danger" onClick={() => setIcon(undefined)}>
                  {t.actions.remove}
                </button>
              ) : null}
            </div>
          ) : (
            <div>
              <div className="menu-label">{t.editor.appearance}</div>
              <button type="button" className="menu-item" onClick={() => setEmojiOpen(true)}>
                <Icon name="sun" size={14} />
                <span>{currentIcon !== '' ? t.editor.changeIcon : t.editor.addIcon}</span>
              </button>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  onToggleDesc();
                  setAnchor(null);
                }}
              >
                <Icon name="paragraph" size={14} />
                <span>{showDesc ? t.editor.hideDescription : t.editor.addDescription}</span>
              </button>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  onToggleAliases();
                  setAnchor(null);
                }}
              >
                <Icon name="tags" size={14} />
                <span>{showAliases ? t.editor.hideAliases : t.editor.addAliases}</span>
              </button>
              {object.type_id !== 'image' ? (
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    onOpenCover();
                    setAnchor(null);
                  }}
                >
                  <Icon name="image" size={14} />
                  <span>{t.editor.addCover}</span>
                </button>
              ) : null}
              <div className="menu-separator" />
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  onToggleWide();
                  setAnchor(null);
                }}
              >
                <Icon name={wideLayout ? 'check' : 'gallery'} size={14} />
                <span>{t.editor.wideLayout}</span>
              </button>
            </div>
          )}
        </Popover>
      ) : null}
    </>
  );
}

export function PropertyHeader({
  object,
  readOnly,
}: {
  object: WireObject;
  readOnly: boolean;
}) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const def = ws.typeDef(object.type_id);
  const [collapsed, setCollapsed] = useState(true);

  const props = (def?.properties ?? []).filter(
    (p) => p.key !== 'blocks' && p.key !== 'tags' && p.key !== 'cover_image' && p.key !== 'thumbnail_url' && p.key !== 'favicon_url',
  );

  if (props.length === 0) return null;

  const summaryParts: string[] = [];
  for (const prop of props) {
    if (summaryParts.length >= 2) break;
    const raw = object.properties[prop.key];
    if (raw === undefined || raw === null || raw === '') continue;
    if (prop.kind === 'checkbox') {
      if (raw === true) summaryParts.push(`✓ ${propertyLabel(prop, lang)}`);
    } else if (prop.kind === 'select' && typeof raw === 'string') {
      const opt = (prop.options ?? []).find((o) => o.id === raw);
      summaryParts.push(opt ? (opt.labels[lang] ?? opt.labels['en'] ?? opt.id) : raw);
    } else if (prop.kind === 'object') {
      const firstId = Array.isArray(raw) ? asString(raw[0]) : asString(raw);
      const target = firstId ? ws.get(firstId) : undefined;
      if (target) summaryParts.push(`@${target.title || t.editor.untitled}`);
    } else if (prop.kind === 'date') {
      const d = typeof raw === 'string' ? raw.slice(0, 10) : '';
      if (d) summaryParts.push(d);
    } else if (typeof raw === 'string' || typeof raw === 'number') {
      const text = String(raw).trim();
      if (text) summaryParts.push(text.length > 22 ? `${text.slice(0, 20)}…` : text);
    }
  }

  const write = (key: string, value: Json | undefined) => {
    if (readOnly) return;
    void ws.patch(object.id, (draft) => {
      const next = { ...draft.properties };
      if (value === undefined) delete next[key];
      else next[key] = value;
      draft.properties = next;
    });
  };

  const createOptionOnTheFly = async (prop: PropertyDef, label: string): Promise<string> => {
    const clean = label.trim();
    const id = typeSlug(clean).replace(/-/g, '_') || `opt_${Date.now()}`;
    if (!def) return id;
    const existing = prop.options ?? [];
    if (!existing.some((o) => o.id === id)) {
      const color = STANDARD_PALETTE[existing.length % STANDARD_PALETTE.length] ?? 'blue';
      const nextDef: TypeDef = {
        ...def,
        properties: def.properties.map((p) =>
          p.key === prop.key
            ? { ...p, options: [...existing, { id, labels: { es: clean, en: clean }, color }] }
            : p,
        ),
      };
      await ws.saveType(nextDef);
    }
    return id;
  };

  return (
    <section className={`prop-header${collapsed ? ' is-collapsed' : ''}`} aria-label={t.editor.properties}>
      <button
        type="button"
        className="prop-header-pill"
        aria-expanded={!collapsed}
        onClick={() => setCollapsed((c) => !c)}
      >
        {summaryParts.length > 0 ? (
          <>
            <span className="prop-summary-vals">{summaryParts.join(' · ')}</span>
            <span className="prop-summary-sep" aria-hidden="true">·</span>
          </>
        ) : null}
        <span className="prop-summary-count">{t.editor.propertiesCount(props.length)}</span>
        <Icon name="chevron" size={12} className={`prop-summary-caret${collapsed ? '' : ' is-open'}`} />
      </button>

      {!collapsed ? (
        <div className="prop-header-grid">
          {props.map((prop) => (
            <InlinePropRow
              key={`${object.id}:${prop.key}`}
              prop={prop}
              value={object.properties[prop.key]}
              readOnly={readOnly}
              onWrite={write}
              onCreateOption={(label) => createOptionOnTheFly(prop, label)}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function InlinePropRow({
  prop,
  value,
  readOnly,
  onWrite,
  onCreateOption,
}: {
  prop: PropertyDef;
  value: Json | undefined;
  readOnly: boolean;
  onWrite: (key: string, value: Json | undefined) => void;
  onCreateOption: (label: string) => Promise<string>;
}) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const label = propertyLabel(prop, lang);
  const [newOpt, setNewOpt] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setPickerOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPickerOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [pickerOpen]);

  const isEmail = prop.key === 'email';
  const isPhone = prop.key === 'phone' || prop.key === 'telefono';
  const strVal = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';

  return (
    <div className="prop-row">
      <span className="prop-row-label">{label}</span>
      <div className="prop-row-val">
        {prop.kind === 'checkbox' ? (
          <input
            type="checkbox"
            className="insp-switch"
            disabled={readOnly}
            checked={value === true}
            onChange={(e) => onWrite(prop.key, e.target.checked ? true : undefined)}
          />
        ) : prop.kind === 'date' ? (
          <DatePicker
            value={typeof value === 'string' ? value : ''}
            onChange={(next) => onWrite(prop.key, next)}
          />
        ) : prop.kind === 'number' ? (
          <input
            className="prop-input"
            type="number"
            disabled={readOnly}
            placeholder={t.views.none}
            defaultValue={typeof value === 'number' ? String(value) : ''}
            onBlur={(e) => {
              const raw = e.target.value.trim();
              onWrite(prop.key, raw === '' ? undefined : Number(raw));
            }}
          />
        ) : prop.kind === 'select' ? (
          <div className="prop-select-wrap" ref={wrapRef}>
            <button
              type="button"
              className="prop-chip-trigger"
              disabled={readOnly}
              onClick={() => setPickerOpen((o) => !o)}
            >
              {(() => {
                const found = (prop.options ?? []).find((o) => o.id === strVal);
                if (!found) return <span className="muted">{t.views.none}</span>;
                const c = paletteName(found.color);
                return (
                  <span
                    className="insp-chip"
                    style={{ background: `var(--pal-${c})`, color: `var(--pal-${c}-ink)` }}
                  >
                    {found.labels[lang] ?? found.labels['en'] ?? found.id}
                  </span>
                );
              })()}
            </button>
            {pickerOpen ? (
              <div className="prop-inline-menu">
                {(prop.options ?? []).map((opt) => {
                  const c = paletteName(opt.color);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className="menu-item"
                      onClick={() => {
                        onWrite(prop.key, opt.id === strVal ? undefined : opt.id);
                        setPickerOpen(false);
                      }}
                    >
                      <span
                        className="insp-chip"
                        style={{ background: `var(--pal-${c})`, color: `var(--pal-${c}-ink)` }}
                      >
                        {opt.labels[lang] ?? opt.labels['en'] ?? opt.id}
                      </span>
                    </button>
                  );
                })}
                <div className="prop-inline-add">
                  <input
                    className="input"
                    value={newOpt}
                    placeholder={t.typesPage.newOptionPlaceholder}
                    onChange={(e) => setNewOpt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newOpt.trim() !== '') {
                        e.preventDefault();
                        void onCreateOption(newOpt).then((id) => {
                          onWrite(prop.key, id);
                          setNewOpt('');
                          setPickerOpen(false);
                        });
                      }
                    }}
                  />
                </div>
              </div>
            ) : null}
          </div>
        ) : prop.kind === 'multi_select' ? (
          <div
            className="prop-multi-wrap"
            ref={wrapRef}
            onClick={(e) => {
              if (readOnly) return;
              const target = e.target as HTMLElement;
              if (target.closest('.insp-chip-x') || target.closest('.prop-inline-menu')) return;
              setPickerOpen(true);
              inputRef.current?.focus();
            }}
          >
            {(Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : []).map((id) => {
              const found = (prop.options ?? []).find((o) => o.id === id);
              const c = paletteName(found?.color ?? 'gray');
              return (
                <span
                  key={id}
                  className="insp-chip"
                  style={{ background: `var(--pal-${c})`, color: `var(--pal-${c}-ink)` }}
                >
                  {found ? (found.labels[lang] ?? found.labels['en'] ?? found.id) : id}
                  {!readOnly ? (
                    <button
                      type="button"
                      className="insp-chip-x"
                      onClick={(e) => {
                        e.stopPropagation();
                        const prev = Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
                        const next = prev.filter((item) => item !== id);
                        onWrite(prop.key, next.length > 0 ? next : undefined);
                      }}
                    >
                      ×
                    </button>
                  ) : null}
                </span>
              );
            })}
            {!readOnly ? (
              <input
                ref={inputRef}
                className="prop-chip-input"
                value={newOpt}
                placeholder="+"
                onFocus={() => setPickerOpen(true)}
                onChange={(e) => {
                  setNewOpt(e.target.value);
                  setPickerOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newOpt.trim() !== '') {
                    e.preventDefault();
                    const q = newOpt.trim().toLowerCase();
                    const match = (prop.options ?? []).find(
                      (o) =>
                        o.id.toLowerCase() === q ||
                        (o.labels[lang] ?? '').toLowerCase() === q ||
                        (o.labels['en'] ?? '').toLowerCase() === q,
                    );
                    const prev = Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
                    if (match) {
                      if (!prev.includes(match.id)) onWrite(prop.key, [...prev, match.id]);
                      setNewOpt('');
                    } else {
                      void onCreateOption(newOpt).then((id) => {
                        if (!prev.includes(id)) onWrite(prop.key, [...prev, id]);
                        setNewOpt('');
                      });
                    }
                  }
                }}
              />
            ) : null}
            {pickerOpen
              ? (() => {
                  const q = newOpt.trim().toLowerCase();
                  const opts = (prop.options ?? []).filter((opt) => {
                    if (q === '') return true;
                    const lbl = (opt.labels[lang] ?? opt.labels['en'] ?? opt.id).toLowerCase();
                    return lbl.includes(q) || opt.id.toLowerCase().includes(q);
                  });
                  const exact = opts.some(
                    (o) =>
                      o.id.toLowerCase() === q ||
                      (o.labels[lang] ?? '').toLowerCase() === q ||
                      (o.labels['en'] ?? '').toLowerCase() === q,
                  );
                  if (opts.length === 0 && q === '') return null;
                  const prev = Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
                  return (
                    <div className="prop-inline-menu">
                      {opts.map((opt) => {
                        const active = prev.includes(opt.id);
                        const c = paletteName(opt.color);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className="menu-item"
                            onClick={() => {
                              const next = active ? prev.filter((x) => x !== opt.id) : [...prev, opt.id];
                              onWrite(prop.key, next.length > 0 ? next : undefined);
                              inputRef.current?.focus();
                            }}
                          >
                            <span
                              className="insp-chip"
                              style={{ background: `var(--pal-${c})`, color: `var(--pal-${c}-ink)` }}
                            >
                              {opt.labels[lang] ?? opt.labels['en'] ?? opt.id}
                            </span>
                            {active ? <Icon name="check" size={12} /> : null}
                          </button>
                        );
                      })}
                      {q !== '' && !exact ? (
                        <button
                          type="button"
                          className="menu-item"
                          onClick={() => {
                            void onCreateOption(newOpt).then((id) => {
                              if (!prev.includes(id)) onWrite(prop.key, [...prev, id]);
                              setNewOpt('');
                              inputRef.current?.focus();
                            });
                          }}
                        >
                          <Icon name="plus" size={13} />
                          <span>{newOpt.trim()}</span>
                        </button>
                      ) : null}
                    </div>
                  );
                })()
              : null}
          </div>
        ) : prop.kind === 'object' ? (
          <div className="prop-obj-wrap" ref={wrapRef}>
            {(() => {
              const target = strVal !== '' ? ws.get(strVal) : undefined;
              if (target) {
                return (
                  <span className="prop-obj-chip">
                    <button type="button" onClick={() => app.openObject(target.id)}>
                      {target.title || t.editor.untitled}
                    </button>
                    {!readOnly ? (
                      <button type="button" onClick={() => onWrite(prop.key, undefined)} aria-label={t.actions.remove}>
                        ×
                      </button>
                    ) : null}
                  </span>
                );
              }
              return (
                <input
                  className="prop-input"
                  value={newOpt}
                  disabled={readOnly}
                  placeholder={t.views.none}
                  onFocus={() => setPickerOpen(true)}
                  onBlur={() => window.setTimeout(() => setPickerOpen(false), 160)}
                  onChange={(e) => setNewOpt(e.target.value)}
                />
              );
            })()}
            {pickerOpen ? (
              <div className="prop-inline-menu">
                {ws
                  .all()
                  .filter(
                    (o) =>
                      o.trashed_at === '' &&
                      o.properties['is_template'] !== true &&
                      (!prop.target_type || o.type_id === prop.target_type) &&
                      (newOpt.trim() === '' || o.title.toLowerCase().includes(newOpt.trim().toLowerCase())),
                  )
                  .slice(0, 6)
                  .map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      className="menu-item"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        onWrite(prop.key, o.id);
                        setNewOpt('');
                        setPickerOpen(false);
                      }}
                    >
                      <span className="menu-title">{o.title || t.editor.untitled}</span>
                    </button>
                  ))}
                {newOpt.trim() !== '' ? (
                  <button
                    type="button"
                    className="menu-item"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      const typeId = prop.target_type || 'person';
                      void ws.create({ typeId, title: newOpt.trim() }).then((created) => {
                        onWrite(prop.key, created.id);
                        setNewOpt('');
                        setPickerOpen(false);
                      });
                    }}
                  >
                    <Icon name="plus" size={13} />
                    <span>{t.editor.createAs(newOpt.trim(), ws.typeLabel(prop.target_type || 'person', lang))}</span>
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="prop-text-wrap">
            <input
              className="prop-input"
              disabled={readOnly}
              placeholder={t.views.none}
              defaultValue={strVal}
              onBlur={(e) => {
                const raw = e.target.value.trim();
                onWrite(prop.key, raw === '' ? undefined : raw);
              }}
            />
            {strVal !== '' && (prop.kind === 'url' || isEmail || isPhone) ? (
              <a
                className="prop-ext-link"
                href={isEmail ? `mailto:${strVal}` : isPhone ? `tel:${strVal.replace(/\s+/g, '')}` : safeHref(strVal)}
                target={prop.kind === 'url' ? '_blank' : undefined}
                rel={prop.kind === 'url' ? 'noreferrer noopener' : undefined}
                title={t.actions.open}
              >
                <Icon name="open" size={12} />
              </a>
            ) : null}
            {strVal !== '' && prop.kind === 'url' ? (
              <button
                type="button"
                className="prop-ext-link"
                title={t.actions.copy}
                onClick={() => {
                  void navigator.clipboard?.writeText(strVal);
                  app.toast(t.actions.copied);
                }}
              >
                <Icon name="copy" size={12} />
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
