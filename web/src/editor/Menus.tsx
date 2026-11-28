// The floating surfaces of the editor: the `/`, `@` and `#` menus, the block actions menu, the
// dark selection toolbar, the hover card of a mention and the pickers of the header.
//
// They are page-level: a menu is not inside a block, so opening it does not re-render a row and
// closing it does not steal the caret. Every action arrives as a callback or through the editor
// API, so nothing here mutates the vault directly except the tag picker (`ws.addTag`).

import { useEffect, useMemo, useRef, useState } from 'react';
import { Kbd, Orb, Popover } from '../components/Primitives';
import { Icon, type IconName } from '../components/Icon';
import { STANDARD_PALETTE } from '../core/model/typedef';
import { asString } from '../core/model/wire';
import { formatDay } from '../i18n';
import type { Shape } from '../i18n';
import type { es } from '../i18n/es';
import { useApp } from '../state/app';
import type { ConvertOptions } from './blockops';
import { isTextBlock, typeOf } from './blockops';
import { useEditor, type BlockMenuState, type InlineMenu, type PreviewState } from './context';
import { inkOf, washOf } from './richText';
import { paletteOf } from './runs';
import { PASTE_URL_MODES, type PasteUrlMode } from './weblink';

/** Anchor of a popover under an element. */
export function anchorOf(el: Element): { x: number; y: number } {
  const box = el.getBoundingClientRect();
  return { x: box.left, y: box.bottom + 4 };
}

/** One entry of the `/` menu: the type it converts the block into. */
interface Command {
  type: string;
  label: string;
  level?: number;
  options?: ConvertOptions;
}

/** The `/` menu, in the order of the design: text, headings, lists, then the blocks. */
export function slashCommands(t: Shape<typeof es>): Command[] {
  return [
    { type: 'paragraph', label: t.blocks.paragraph },
    { type: 'heading', label: t.blocks.heading1, level: 1 },
    { type: 'heading', label: t.blocks.heading2, level: 2 },
    { type: 'heading', label: t.blocks.heading3, level: 3 },
    { type: 'heading', label: t.blocks.heading4, level: 4 },
    { type: 'bullet_list', label: t.blocks.bullet_list },
    { type: 'numbered_list', label: t.blocks.numbered_list },
    { type: 'alphabetic_list', label: t.blocks.alphabetic_list },
    { type: 'roman_list', label: t.blocks.roman_list },
    { type: 'todo', label: t.blocks.todo },
    { type: 'toggle', label: t.blocks.toggle },
    { type: 'quote', label: t.blocks.quote },
    { type: 'callout', label: t.blocks.callout },
    { type: 'code', label: t.blocks.code },
    { type: 'math', label: t.blocks.math },
    { type: 'divider', label: t.blocks.divider },
    { type: 'table', label: t.blocks.table },
    { type: 'image', label: t.blocks.image },
    { type: 'audio', label: t.blocks.audio },
    { type: 'pdf', label: t.blocks.pdf },
    { type: 'bookmark', label: t.blocks.bookmark },
    { type: 'embed', label: t.blocks.embed },
    { type: 'canvas', label: t.blocks.canvas },
  ];
}

/** Commands of the "turn into" list, without the media cards. */
export function turnCommands(t: Shape<typeof es>, type: string): Command[] {
  return slashCommands(t).filter((command) => {
    if (!['paragraph', 'heading', 'bullet_list', 'numbered_list', 'alphabetic_list', 'roman_list', 'todo', 'toggle', 'quote', 'callout', 'code', 'math', 'divider'].includes(command.type)) {
      return false;
    }
    return command.type !== type;
  });
}

/** Lowercase without diacritics: "/codigo" finds "Código" (Spanish is typed without accents). */
export function fold(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '');
}

function matches(label: string, type: string, query: string): boolean {
  const needle = fold(query.trim());
  if (needle === '') return true;
  return fold(label).includes(needle) || type.includes(needle);
}

// ── Inline menus (`/`, `@`, `#`) ─────────────────────────────────────────────

export interface InlineMenuProps {
  menu: InlineMenu;
  onSlash: (command: Command) => void;
  onMention: (objectId: string, title: string) => void;
  onDate: (iso: string) => void;
  onTag: (name: string) => void;
  onCreate: (typeId: string) => void;
  onClose: () => void;
}

export function InlineMenus(props: InlineMenuProps) {
  const { menu, onClose } = props;
  const api = useEditor();
  const app = useApp();
  const ws = app.ws;
  const t = api.t;

  const commands = useMemo(
    () => slashCommands(t).filter((command) => matches(command.label, command.type, menu.kind === 'slash' ? menu.query : '')),
    [t, menu.kind, menu.query],
  );

  const objects = useMemo(() => {
    if (!ws || menu.kind !== 'at') return [];
    const needle = fold(menu.query.trim());
    return ws
      .all()
      .filter((object) => {
        if (object.trashed_at !== '' || object.properties['is_template'] === true) return false;
        if (object.type_id === 'tag' && object.title === '') return false;
        if (needle === '') return true;
        return fold(object.title).includes(needle);
      })
      .sort((a, b) => (a.title < b.title ? -1 : 1))
      .slice(0, 8);
  }, [ws, menu.kind, menu.query]);

  const tags = useMemo(() => {
    if (!ws || menu.kind !== 'hash') return [];
    const needle = fold(menu.query.trim());
    return [...ws.tagIndex().values()]
      .filter((entry) => needle === '' || fold(entry.name).includes(needle))
      .sort((a, b) => b.objects.size - a.objects.size || (a.name < b.name ? -1 : 1))
      .slice(0, 10);
  }, [ws, menu.kind, menu.query]);

  const types = useMemo(() => {
    if (!ws) return [];
    return [...ws.customTypes(), ...ws.standardTypes()].filter(
      (def) => def.id !== 'tag' && def.id !== 'set',
    );
  }, [ws]);

  // Relative days, labelled with the locale (never a literal): "@hoy" keeps the first row
  // because its label starts with `t.actions.today`.
  const dates = useMemo(() => {
    const out: Array<{ iso: string; label: string; today: boolean }> = [];
    const now = new Date();
    const needle = fold(menu.query.trim());
    for (const offset of [0, 1, 7]) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const day = formatDay(iso, api.lang);
      const label = offset === 0 ? `${t.actions.today} · ${day}` : day;
      if (needle === '' || fold(label).includes(needle)) out.push({ iso, label, today: offset === 0 });
    }
    return out;
  }, [api.lang, menu.query, t]);

  // Keyboard first: ↑↓ move, Enter/Tab insert. The listener runs in the capture phase so the
  // block underneath never sees those keys while the menu has something to pick.
  const listRef = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [menu.kind, menu.query]);
  useEffect(() => {
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>('.menu-item') ?? []);
    items.forEach((item, index) => item.setAttribute('aria-selected', index === active ? 'true' : 'false'));
    items[active]?.scrollIntoView({ block: 'nearest' });
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>('.menu-item') ?? []);
      if (items.length === 0) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActive((current) => (current + step + items.length) % items.length);
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        event.stopPropagation();
        items[Math.min(active, items.length - 1)]?.click();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [active]);

  return (
    <div className="menu-host" data-menu-for={menu.blockId}>
      <Popover anchor={menu.anchor} onClose={onClose} width={300}>
        <div
          ref={listRef}
          className="menu-list"
          onMouseMove={(event) => {
            const item = (event.target as HTMLElement).closest('.menu-item');
            if (!item || !listRef.current) return;
            const index = Array.from(listRef.current.querySelectorAll('.menu-item')).indexOf(item);
            if (index >= 0 && index !== active) setActive(index);
          }}
        >
        {menu.kind === 'slash' ? (
          <div>
            <div className="menu-label">{t.editor.slashTitle}</div>
            {commands.length === 0 ? <div className="menu-empty">{t.views.noResults}</div> : null}
            {commands.map((command) => (
              <button
                key={`${command.type}-${command.level ?? 0}`}
                type="button"
                className="menu-item"
                onClick={() => props.onSlash(command)}
              >
                <span className="menu-icon" aria-hidden="true">
                  <Icon name={blockIcon(command.type, command.level)} size={16} />
                </span>
                <span className="menu-title">{command.label}</span>
                {markdownHint(command.type, command.level) ? (
                  <span className="shortcut">{markdownHint(command.type, command.level)}</span>
                ) : null}
              </button>
            ))}
          </div>
        ) : null}

        {menu.kind === 'at' ? (
          <div>
            <div className="menu-label">{t.editor.dates}</div>
            {dates.map((entry) => (
              <button key={entry.iso} type="button" className="menu-item" onClick={() => props.onDate(entry.iso)}>
                <span className="menu-icon menu-icon-date" aria-hidden="true">
                  {entry.iso.slice(8, 10)}
                </span>
                <span className="menu-title">{entry.label}</span>
                {entry.today ? <Icon name="enter" size={13} className="menu-enter" /> : null}
              </button>
            ))}
            <div className="menu-separator" />
            <div className="menu-label">{t.editor.objects}</div>
            {objects.length === 0 ? <div className="menu-empty">{t.views.noResults}</div> : null}
            {objects.map((object) => (
              <button
                key={object.id}
                type="button"
                className="menu-item"
                onClick={() => props.onMention(object.id, object.title || t.editor.untitled)}
              >
                <Orb kind={orbOf(object.type_id)} size={10} />
                <span className="menu-title">{object.title || t.editor.untitled}</span>
                <span className="menu-hint">{ws?.typeLabel(object.type_id, api.lang)}</span>
              </button>
            ))}
            <div className="menu-separator" />
            <div className="menu-label">{t.editor.types}</div>
            {types.map((def) => (
              <button
                key={def.id}
                type="button"
                className="menu-item"
                onClick={() => props.onCreate(def.id)}
              >
                <span className="menu-icon" aria-hidden="true">
                  <Icon name="plus" size={15} />
                </span>
                {t.editor.createAs(menu.query.trim() || t.editor.untitled, ws?.typeLabel(def.id, api.lang) ?? def.id)}
              </button>
            ))}
          </div>
        ) : null}

        {menu.kind === 'hash' ? (
          <div>
            <div className="menu-label">{t.editor.hashTitle}</div>
            {tags.length === 0 && menu.query.trim() === '' ? (
              <div className="menu-empty">{t.tags.empty}</div>
            ) : null}
            {tags.map((entry) => (
              <button
                key={entry.name}
                type="button"
                className="menu-item"
                onClick={() => props.onTag(entry.name)}
              >
                <span className="tag-dot" style={{ background: washOf(entry.color), color: inkOf(entry.color) }} aria-hidden="true">
                  #
                </span>
                <span className="menu-title">#{entry.name}</span>
                <span className="menu-hint">{t.views.objectsCount(entry.objects.size)}</span>
              </button>
            ))}
            {menu.query.trim() === '' ? null : (
              <>
                <div className="menu-separator" />
                <button type="button" className="menu-item" onClick={() => props.onTag(menu.query.trim())}>
                  <span className="menu-icon" aria-hidden="true">
                    <Icon name="plus" size={15} />
                  </span>
                  {t.actions.newTag}: #{menu.query.trim()}
                </button>
              </>
            )}
          </div>
        ) : null}
        </div>
        <div className="menu-footer" aria-hidden="true">
          <span>
            <Kbd>↑↓</Kbd> {t.editor.menuNavigate}
          </span>
          <span>
            <Kbd>↵</Kbd> {t.editor.menuInsert}
          </span>
          <span>
            <Kbd>Esc</Kbd>
          </span>
        </div>
      </Popover>
    </div>
  );
}

function blockIcon(type: string, level?: number): IconName {
  switch (type) {
    case 'heading':
      return level === 2 ? 'h2' : level === 3 ? 'h3' : level === 4 ? 'h4' : 'h1';
    case 'bullet_list':
    case 'alphabetic_list':
      return 'bullet';
    case 'numbered_list':
    case 'roman_list':
      return 'numbered';
    case 'todo':
      return 'todo';
    case 'toggle':
      return 'toggle';
    case 'quote':
      return 'quote';
    case 'callout':
      return 'callout';
    case 'code':
      return 'code';
    case 'math':
      return 'math';
    case 'divider':
      return 'divider';
    case 'table':
      return 'table';
    case 'image':
      return 'image';
    case 'audio':
      return 'audio';
    case 'pdf':
      return 'pdf';
    case 'bookmark':
      return 'web';
    case 'embed':
      return 'link';
    case 'canvas':
      return 'canvas';
    default:
      return 'paragraph';
  }
}

/** The Markdown shortcut that also creates the block (docs/keyboard.md), shown as a hint. */
function markdownHint(type: string, level?: number): string {
  switch (type) {
    case 'heading':
      return '#'.repeat(level ?? 1);
    case 'bullet_list':
      return '-';
    case 'numbered_list':
      return '1.';
    case 'todo':
      return '[]';
    case 'quote':
      return '>';
    case 'code':
      return '```';
    case 'divider':
      return '---';
    case 'math':
      return '$$';
    default:
      return '';
  }
}

const ORB_OF_TYPE: Record<string, Parameters<typeof Orb>[0]['kind']> = {
  journal: 'journal',
  project: 'project',
  task: 'project',
  book: 'book',
  web: 'web',
  person: 'person',
  audio: 'audio',
  image: 'image',
  pdf: 'pdf',
  tag: 'tag',
};

function orbOf(typeId: string) {
  return ORB_OF_TYPE[typeId] ?? 'note';
}

// ── Block actions menu (`⋮⋮`) ───────────────────────────────────────────────

export function BlockActionsMenu({ state, onClose }: { state: BlockMenuState; onClose: () => void }) {
  const api = useEditor();
  const t = api.t;
  const [view, setView] = useState<'root' | 'turn' | 'color'>('root');
  const block = api.blockOf(state.blockId);
  const type = block ? typeOf(block) : 'paragraph';

  return (
    <div className="menu-host" data-menu-for={state.blockId}>
      <Popover anchor={state.anchor} onClose={onClose} width={240}>
        {view === 'root' ? (
          <div>
            <button type="button" className="menu-item" onClick={() => setView('turn')}>
              <Icon name="paragraph" size={15} />
              {t.editor.turnInto}
              <Icon name="chevron" size={14} className="shortcut-icon" />
            </button>
            <button type="button" className="menu-item" onClick={() => setView('color')}>
              <Icon name="color" size={15} />
              {t.editor.color}
              <Icon name="chevron" size={14} className="shortcut-icon" />
            </button>
            <div className="menu-separator" />
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.duplicate(state.blockId);
                onClose();
              }}
            >
              <Icon name="copy" size={15} />
              {t.editor.duplicateBlock}
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.copyLink(state.blockId);
                onClose();
              }}
            >
              <Icon name="link" size={15} />
              {t.editor.copyLink}
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.move(state.blockId, -1);
                onClose();
              }}
            >
              <Icon name="arrowUp" size={15} />
              {t.editor.moveUp}
              <span className="menu-hint">{'Ctrl ⇧ ↑'}</span>
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.move(state.blockId, 1);
                onClose();
              }}
            >
              <Icon name="arrowDown" size={15} />
              {t.editor.moveDown}
              <span className="menu-hint">{'Ctrl ⇧ ↓'}</span>
            </button>
            {block && isTextBlock(block) ? (
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  api.turnIntoObject(state.blockId);
                  onClose();
                }}
              >
                <Icon name="turnIntoObject" size={15} />
                {t.editor.turnIntoObject}
              </button>
            ) : null}
            <div className="menu-separator" />
            <button
              type="button"
              className="menu-item is-danger"
              onClick={() => {
                api.remove(state.blockId);
                onClose();
              }}
            >
              <Icon name="trash" size={15} />
              {t.editor.deleteBlock}
            </button>
          </div>
        ) : null}

        {view === 'turn' ? (
          <div>
            <button type="button" className="menu-item" onClick={() => setView('root')}>
              <Icon name="back" size={14} />
              {t.editor.turnInto}
            </button>
            <div className="menu-separator" />
            {turnCommands(t, type).map((command) => (
              <button
                key={`${command.type}-${command.level ?? 0}`}
                type="button"
                className="menu-item"
                onClick={() => {
                  const options: ConvertOptions = {};
                  if (command.level !== undefined) options.level = command.level;
                  api.convert(state.blockId, command.type, options);
                  onClose();
                }}
              >
                <span className="menu-icon" aria-hidden="true">
                  <Icon name={blockIcon(command.type, command.level)} size={16} />
                </span>
                {command.label}
              </button>
            ))}
          </div>
        ) : null}

        {view === 'color' ? (
          <div>
            <button type="button" className="menu-item" onClick={() => setView('root')}>
              <Icon name="back" size={14} />
              {t.editor.color}
            </button>
            <div className="menu-separator" />
            <ColorGrid
              onPick={(name) => {
                api.editFields(state.blockId, { block_color: name });
                onClose();
              }}
            />
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.editFields(state.blockId, { block_color: '' });
                onClose();
              }}
            >
              {t.actions.remove}
            </button>
          </div>
        ) : null}
      </Popover>
    </div>
  );
}

function ColorGrid({ onPick }: { onPick: (name: string) => void }) {
  const api = useEditor();
  return (
    <div className="color-grid">
      {STANDARD_PALETTE.map((name) => (
        <button
          key={name}
          type="button"
          className="color-swatch"
          style={{ background: washOf(name), color: inkOf(name) }}
          aria-label={`${api.t.editor.color} ${name}`}
          title={name}
          onClick={() => onPick(name)}
        >
          A
        </button>
      ))}
      <button
        type="button"
        className="color-swatch color-swatch-plain"
        aria-label={`${api.t.editor.color} ${api.t.actions.remove}`}
        onClick={() => onPick('')}
      >
        A
      </button>
    </div>
  );
}

// ── Selection toolbar ───────────────────────────────────────────────────────

export interface SelectionInfo {
  blockId: string;
  start: number;
  end: number;
  anchor: { x: number; y: number };
}

export function SelectionToolbar({ info, onClose }: { info: SelectionInfo; onClose: () => void }) {
  const api = useEditor();
  const t = api.t;
  const [panel, setPanel] = useState<'none' | 'color' | 'link'>('none');
  const [href, setHref] = useState('https://');

  const mark = (name: 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'highlight') => {
    api.applyMark(info.blockId, info.start, info.end, name);
    onClose();
  };

  return (
    <div
      className="selection-toolbar anim-pop"
      style={{ left: info.anchor.x, top: info.anchor.y }}
      role="toolbar"
      aria-label={t.actions.edit}
      onMouseDown={(event) => event.preventDefault()}
    >
      <button type="button" className="sel-button" title={t.editor.selection.bold} aria-label={t.editor.selection.bold} onClick={() => mark('bold')}>
        <Icon name="bold" size={15} stroke={2.25} />
      </button>
      <button type="button" className="sel-button" title={t.editor.selection.italic} aria-label={t.editor.selection.italic} onClick={() => mark('italic')}>
        <Icon name="italic" size={15} />
      </button>
      <button type="button" className="sel-button" title={t.editor.selection.underline} aria-label={t.editor.selection.underline} onClick={() => mark('underline')}>
        <Icon name="underline" size={15} />
      </button>
      <button type="button" className="sel-button" title={t.editor.selection.strike} aria-label={t.editor.selection.strike} onClick={() => mark('strike')}>
        <Icon name="strike" size={15} />
      </button>
      <button type="button" className="sel-button" title={t.editor.selection.code} aria-label={t.editor.selection.code} onClick={() => mark('code')}>
        <Icon name="code" size={15} />
      </button>
      <span className="sel-divider" aria-hidden="true" />
      <button
        type="button"
        className="sel-button"
        title={t.editor.selection.link}
        aria-label={t.editor.selection.link}
        onClick={() => setPanel(panel === 'link' ? 'none' : 'link')}
      >
        <Icon name="link" size={15} />
      </button>
      <button
        type="button"
        className="sel-button"
        title={t.editor.selection.color}
        aria-label={t.editor.selection.color}
        onClick={() => setPanel(panel === 'color' ? 'none' : 'color')}
      >
        <Icon name="color" size={15} />
      </button>
      <button
        type="button"
        className="sel-button"
        title={t.editor.selection.highlight}
        aria-label={t.editor.selection.highlight}
        onClick={() => mark('highlight')}
      >
        <Icon name="highlight" size={15} />
      </button>
      <span className="sel-divider" aria-hidden="true" />
      <button
        type="button"
        className="sel-button sel-button-text"
        title={t.editor.selection.toObject}
        onClick={() => {
          api.selectionToObject(info.blockId, info.start, info.end);
          onClose();
        }}
      >
        {t.editor.selection.toObject}
      </button>
      {panel === 'color' ? (
        <div className="sel-panel">
          {STANDARD_PALETTE.map((name) => (
            <button
              key={name}
              type="button"
              className="color-swatch"
              style={{ background: washOf(name), color: inkOf(name) }}
              aria-label={`${t.editor.selection.color} ${name}`}
              title={name}
              onClick={() => {
                api.applyStyle(info.blockId, info.start, info.end, { text_color: name });
                onClose();
              }}
            >
              A
            </button>
          ))}
          <button
            type="button"
            className="color-swatch color-swatch-plain"
            aria-label={`${t.editor.selection.color} ${t.actions.remove}`}
            onClick={() => {
              api.applyStyle(info.blockId, info.start, info.end, { text_color: '' });
              onClose();
            }}
          >
            A
          </button>
        </div>
      ) : null}
      {panel === 'link' ? (
        <div className="sel-panel sel-panel-link">
          <input
            className="sel-input"
            value={href}
            aria-label={t.editor.selection.link}
            placeholder={t.editor.selection.link}
            onChange={(event) => setHref(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              const clean = href.trim();
              if (clean !== '') api.applyStyle(info.blockId, info.start, info.end, { href: clean });
              onClose();
            }}
          />
          <button
            type="button"
            className="sel-button"
            aria-label={t.actions.insert}
            title={t.actions.insert}
            onClick={() => {
              const clean = href.trim();
              if (clean !== '') api.applyStyle(info.blockId, info.start, info.end, { href: clean });
              onClose();
            }}
          >
            ↵
          </button>
        </div>
      ) : null}
    </div>
  );
}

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
            <span className="hover-title">{object?.title || t.editor.untitled}</span>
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
}: {
  onPick: (objectId: string) => void;
  onClose: () => void;
}) {
  const app = useApp();
  const api = useEditor();
  const [query, setQuery] = useState('');
  const needle = fold(query.trim());
  const objects = (app.ws?.all() ?? [])
    .filter((object) => object.trashed_at === '' && (needle === '' || fold(object.title).includes(needle)))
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
      {objects.length === 0 ? <div className="menu-empty">{api.t.views.noResults}</div> : null}
      {objects.map((object) => (
        <button key={object.id} type="button" className="menu-item" onClick={() => onPick(object.id)}>
          <span className="menu-title">{object.title || api.t.editor.untitled}</span>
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
