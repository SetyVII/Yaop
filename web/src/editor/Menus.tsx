// Small floating surfaces of the editor: the hover card of a mention, the object and tag pickers,
// header tags and the paste-URL menu. The `/`/`@`/`#` menus, the block actions menu and the
// selection toolbar have their own files.
//
// They are page-level: a menu is not inside a block, so opening it does not re-render a row and
// closing it does not steal the caret. Every action arrives as a callback or through the editor
// API, so nothing here mutates the vault directly except the tag picker (`ws.addTag`).

import { useEffect, useRef, useState } from 'react';
import { Popover } from '../components/Primitives';
import { Icon, type IconName } from '../components/Icon';
import { STANDARD_PALETTE } from '../core/model/typedef';
import { asString } from '../core/model/wire';
import { formatDay, objectTitle } from '../i18n';
import { useApp } from '../state/app';
import { useEditor, type PreviewState } from './context';
import { inkOf, washOf } from './richText';
import { paletteOf } from './runs';
import { PASTE_URL_MODES, type PasteUrlMode } from './weblink';
import { fold } from './blockCatalog';

/** Anchor of a popover under an element. */
export function anchorOf(el: Element): { x: number; y: number } {
  const box = el.getBoundingClientRect();
  return { x: box.left, y: box.bottom + 4 };
}

/** One entry of the `/` menu: the type it converts the block into. */

// ── Hover card ──────────────────────────────────────────────────────────────

export function HoverCard({ preview, onClose }: { preview: PreviewState; onClose: () => void }) {
  const app = useApp();
  const api = useEditor();
  const t = api.t;
  const ws = app.ws;
  const object = preview.objectId ? ws?.get(preview.objectId) : undefined;
  const tag = preview.name ? ws?.tagIndex().get(preview.name) : undefined;
  const firstBlock = object
    ? (Array.isArray(object.properties['blocks']) ? object.properties['blocks'] : []).find(
        (block) => typeof (block as { text?: unknown }).text === 'string' && (block as { text: string }).text !== '',
      )
    : undefined;
  const snippet = firstBlock ? asString((firstBlock as { text?: string | undefined }).text as string | undefined) : '';

  return (
    <div
      className="hover-card anim-fade"
      style={{ left: preview.anchor.x, top: preview.anchor.y }}
      onMouseLeave={onClose}
    >
      <div className="hover-inner">
        {preview.kind === 'mention' ? (
          <button
            type="button"
            className="hover-body"
            onClick={() => {
              if (preview.objectId) api.openObject(preview.objectId);
              onClose();
            }}
          >
            <span className="hover-title">{objectTitle(object, api.lang, t.editor.untitled)}</span>
            <span className="hover-meta">{object ? api.typeLabel(object.type_id) : preview.objectId}</span>
            {snippet === '' ? null : <span className="hover-snippet">{snippet}</span>}
          </button>
        ) : null}
        {preview.kind === 'tag' ? (
          <button
            type="button"
            className="hover-body"
            onClick={() => {
              if (preview.name) app.openView('tag', preview.name);
              onClose();
            }}
          >
            <span className="hover-title">#{preview.name}</span>
            <span className="hover-meta">
              {t.views.objectsCount(tag?.objects.size ?? 0)} · {t.tags.blocks} {tag?.blocks.length ?? 0}
            </span>
          </button>
        ) : null}
        {preview.kind === 'date' && preview.date ? (
          <div className="hover-body">
            <span className="hover-title">{formatDay(preview.date.slice(0, 10), api.lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
            <span className="hover-meta">{preview.date.replace('T', ' ')}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ── Pickers ─────────────────────────────────────────────────────────────────

export function ObjectPicker({
  onPick,
  onClose,
  exclude,
  create,
}: {
  onPick: (objectId: string) => void;
  onClose: () => void;
  /** An object never offered (the one being edited). */
  exclude?: string;
  /** A first entry that makes a new object instead of picking one. */
  create?: { label: string; onCreate: () => void };
}) {
  const app = useApp();
  const api = useEditor();
  const [query, setQuery] = useState('');
  const needle = fold(query.trim());
  const objects = (app.ws?.all() ?? [])
    .filter((object) => object.trashed_at === '' && object.id !== exclude && (needle === '' || fold(object.title).includes(needle)))
    .slice(0, 20);

  return (
    <Popover onClose={onClose} width={260}>
      <input
        className="input"
        value={query}
        autoFocus
        placeholder={api.t.search.placeholder}
        aria-label={api.t.search.placeholder}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="menu-separator" />
      {create ? (
        <button type="button" className="menu-item" onClick={create.onCreate}>
          <Icon name="plus" size={14} />
          <span className="menu-title">{create.label}</span>
        </button>
      ) : null}
      {objects.length === 0 ? <div className="menu-empty">{api.t.views.noResults}</div> : null}
      {objects.map((object) => (
        <button key={object.id} type="button" className="menu-item" onClick={() => onPick(object.id)}>
          <span className="menu-title">{objectTitle(object, app.lang, api.t.editor.untitled)}</span>
          <span className="menu-hint">{app.ws?.typeLabel(object.type_id, app.lang)}</span>
        </button>
      ))}
    </Popover>
  );
}

/** `+ Etiqueta`: search, create and colour, persisted with `ws.addTag` + `ws.setTagMeta`. */
export function TagPicker({ objectId, onClose }: { objectId: string; onClose: () => void }) {
  const app = useApp();
  const api = useEditor();
  const t = api.t;
  const ws = app.ws;
  const [query, setQuery] = useState('');
  const [color, setColor] = useState('blue');
  const needle = fold(query.trim().replace(/^#/, ''));
  const entries = [...(ws?.tagIndex().values() ?? [])]
    .filter((entry) => needle === '' || fold(entry.name).includes(needle))
    .sort((a, b) => b.objects.size - a.objects.size || (a.name < b.name ? -1 : 1))
    .slice(0, 8);
  const existing = entries.some((entry) => fold(entry.name) === needle);

  const add = async (name: string, tagColor?: string) => {
    if (!ws) return;
    const clean = name.trim().replace(/^#/, '');
    if (clean === '') return;
    await ws.addTag(objectId, clean);
    if (tagColor) await ws.setTagMeta(clean, { color: tagColor });
    onClose();
  };

  return (
    <Popover onClose={onClose} width={280}>
      <input
        className="input"
        value={query}
        autoFocus
        placeholder={t.search.placeholder}
        aria-label={t.actions.addTag}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          if (needle === '') return;
          const found = entries.find((entry) => fold(entry.name) === needle);
          void add(found?.name ?? needle, found ? undefined : color);
        }}
      />
      <div className="menu-separator" />
      {entries.map((entry) => (
        <button key={entry.name} type="button" className="menu-item" onClick={() => void add(entry.name)}>
          <span className="tag-dot" style={{ background: washOf(entry.color), color: inkOf(entry.color) }} aria-hidden="true">
            #
          </span>
          <span className="menu-title">#{entry.name}</span>
          <span className="menu-hint">{t.views.objectsCount(entry.objects.size)}</span>
        </button>
      ))}
      {needle !== '' && !existing ? (
        <>
          <div className="menu-separator" />
          <div className="menu-label">{t.actions.newTag}</div>
          <div className="color-grid">
            {STANDARD_PALETTE.map((name) => (
              <button
                key={name}
                type="button"
                className={`color-swatch${name === color ? ' is-active' : ''}`}
                style={{ background: washOf(name), color: inkOf(name) }}
                aria-label={`${t.tags.color} ${name}`}
                title={name}
                onClick={() => setColor(name)}
              >
                A
              </button>
            ))}
          </div>
          <button type="button" className="menu-item" onClick={() => void add(needle, color)}>
            <span className="menu-icon" aria-hidden="true">
              +
            </span>
            #{needle}
          </button>
        </>
      ) : null}
    </Popover>
  );
}

/** A tag pill of the header row. */
export function HeaderTag({ name, color, onRemove, onClick }: { name: string; color: string; onRemove: () => void; onClick?: () => void }) {
  const api = useEditor();
  const palette = paletteOf(color) ?? 'gray';
  return (
    <span className="header-tag" style={{ background: `var(--pal-${palette})`, color: `var(--pal-${palette}-ink)` }}>
      <button type="button" className="header-tag-name" onClick={onClick}>
        #{name}
      </button>
      <button type="button" className="header-tag-remove" aria-label={`${api.t.actions.remove} #${name}`} onClick={onRemove}>
        <Icon name="close" size={11} stroke={2.25} />
      </button>
    </span>
  );
}

// ── Paste a URL as… ─────────────────────────────────────────────────────────

const PASTE_ICONS: Record<PasteUrlMode, IconName> = {
  link: 'inlineText',
  mention: 'web',
  compact: 'web',
  bookmark: 'web',
  full: 'web',
  remove: 'trash',
};

/**
 * The menu under a pasted URL. The URL is already in the text as a link, so dismissing the menu
 * (Escape, a click elsewhere, typing on) keeps it that way; ↑ ↓ Enter pick without the mouse.
 */
export function PasteUrlMenu({
  anchor,
  onPick,
  onClose,
}: {
  anchor: { x: number; y: number };
  onPick: (mode: PasteUrlMode) => void;
  onClose: () => void;
}) {
  const api = useEditor();
  const t = api.t.editor.pasteUrl;
  const [active, setActive] = useState(0);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActive((current) => (current + step + PASTE_URL_MODES.length) % PASTE_URL_MODES.length);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        onPick(PASTE_URL_MODES[activeRef.current] ?? 'link');
      } else if (event.key !== 'Escape' && !event.metaKey && !event.ctrlKey && event.key.length === 1) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onPick, onClose]);

  return (
    <div className="menu-host">
      <Popover anchor={anchor} onClose={onClose} width={300}>
        <div className="paste-url-menu">
          {PASTE_URL_MODES.map((mode, index) => (
            <button
              key={mode}
              type="button"
              className="menu-item"
              aria-selected={index === active}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onPick(mode)}
            >
              <Icon name={PASTE_ICONS[mode]} size={15} />
              <span className="menu-title">{t[mode]}</span>
            </button>
          ))}
        </div>
      </Popover>
    </div>
  );
}
