// The floating surfaces of the editor: the `/`, `@` and `#` menus, the block actions menu, the
// dark selection toolbar, the hover card of a mention and the pickers of the header.
//
// They are page-level: a menu is not inside a block, so opening it does not re-render a row and
// closing it does not steal the caret. Every action arrives as a callback or through the editor
// API, so nothing here mutates the vault directly except the tag picker (`ws.addTag`).

import { useEffect, useMemo, useRef, useState } from 'react';
import { Kbd, Orb, Popover } from '../components/Primitives';
import { AssetImage } from '../components/AssetImage';
import { Icon, TypeChip, type IconName } from '../components/Icon';
import { STANDARD_PALETTE, typeLabel } from '../core/model/typedef';
import { asString } from '../core/model/wire';
import { dateSuggestions, typeSlug, type DateSuggestion } from '../core/query/datequery';
import { formatDay, objectTitle } from '../i18n';
import type { Shape } from '../i18n';
import type { es } from '../i18n/es';
import { assetIdOfObject } from '../state/assets';
import { useApp } from '../state/app';
import type { ConvertOptions } from './blockops';
import { isTextBlock, typeOf } from './blockops';
import { useEditor, type BlockMenuState, type InlineMenu, type PreviewState } from './context';
import { inkOf, washOf } from './richText';
import { paletteOf } from './runs';
import { PASTE_URL_MODES, type EmbedViewMode, type PasteUrlMode } from './weblink';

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
    { type: 'group', label: t.blocks.group },
    { type: 'code', label: t.blocks.code },
    { type: 'math', label: t.blocks.math },
    { type: 'divider', label: t.blocks.divider },
    { type: 'table', label: t.blocks.table },
    { type: 'image', label: t.blocks.image },
    { type: 'audio', label: t.blocks.recordAudio },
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
  onSlashCreateObject: (typeId: string) => void;
  onMention: (objectId: string, title: string) => void;
  onPickType: (slug: string) => void;
  onDate: (iso: string, hasTime?: boolean) => void;
  onTag: (name: string) => void;
  onCreate: (typeId: string, titleOverride?: string) => void;
  onClose: () => void;
}

function isoDateOf(offsetDays: number, withTime = false): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (!withTime) return iso;
  return `${iso}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function suggestionLabel(s: DateSuggestion, t: Shape<typeof es>, lang: 'es' | 'en'): string {
  const ds = t.editor.dateShortcuts;
  const time = s.hasTime ? s.iso.slice(11, 16) : '';
  const day = formatDay(s.iso.slice(0, 10), lang);
  switch (s.key) {
    case 'now':
      return `${ds.now} · ${time}`;
    case 'today':
      return s.hasTime ? ds.atTime(ds.today, time) : ds.today;
    case 'tomorrow':
      return s.hasTime ? ds.atTime(ds.tomorrow, time) : ds.tomorrow;
    case 'yesterday':
      return ds.yesterday;
    case 'next-week':
      return ds.nextWeek;
    case 'offset':
      return s.dayOffset >= 0 ? ds.inDays(s.dayOffset) : ds.daysAgo(-s.dayOffset);
    case 'time':
      return ds.atTime(ds.today, time);
    default:
      return s.hasTime ? ds.atTime(day, time) : day;
  }
}

export function InlineMenus(props: InlineMenuProps) {
  const { menu, onClose } = props;
  const api = useEditor();
  const app = useApp();
  const ws = app.ws;
  const t = api.t;

  const types = useMemo(() => {
    if (!ws) return [];
    return [...ws.customTypes(), ...ws.standardTypes()].filter(
      (def) => def.id !== 'tag' && def.id !== 'set',
    );
  }, [ws]);

  const typeBySlug = useMemo(() => {
    const map = new Map<string, (typeof types)[number]>();
    for (const def of types) {
      map.set(typeSlug(def.id), def);
      map.set(typeSlug(typeLabel(def, 'es')), def);
      map.set(typeSlug(typeLabel(def, 'en')), def);
    }
    return map;
  }, [types, api.lang]);

  // `@type/name` parsing: when query contains `/`, narrow objects and creation to that type.
  const atParsed = useMemo(() => {
    if (menu.kind !== 'at') return { filterType: null as (typeof types)[number] | null, needle: '' };
    const slashIdx = menu.query.indexOf('/');
    if (slashIdx > 0) {
      const slug = typeSlug(menu.query.slice(0, slashIdx));
      const matched = typeBySlug.get(slug) ?? null;
      if (matched) return { filterType: matched, needle: menu.query.slice(slashIdx + 1) };
    }
    return { filterType: null, needle: menu.query };
  }, [menu.kind, menu.query, typeBySlug]);

  const commands = useMemo(
    () => slashCommands(t).filter((command) => matches(command.label, command.type, menu.kind === 'slash' ? menu.query : '')),
    [t, menu.kind, menu.query],
  );

  const slashObjectTypes = useMemo(() => {
    if (menu.kind !== 'slash') return [];
    const q = fold(menu.query.trim());
    return types.filter((def) => {
      if (q === '') return true;
      const lbl = typeLabel(def, api.lang);
      return fold(lbl).includes(q) || fold(def.id).includes(q) || fold(t.editor.newOfType(lbl)).includes(q);
    });
  }, [menu.kind, menu.query, types, api.lang, t]);

  const slashDateShortcuts = useMemo(() => {
    if (menu.kind !== 'slash') return [];
    const ds = t.editor.dateShortcuts;
    const all = [
      { key: 'now', label: ds.now, iso: isoDateOf(0, true), hasTime: true },
      { key: 'today', label: ds.today, iso: isoDateOf(0), hasTime: false },
      { key: 'tomorrow', label: ds.tomorrow, iso: isoDateOf(1), hasTime: false },
      { key: 'yesterday', label: ds.yesterday, iso: isoDateOf(-1), hasTime: false },
      { key: 'next-week', label: ds.nextWeek, iso: isoDateOf(7), hasTime: false },
      { key: 'last-week', label: ds.lastWeek, iso: isoDateOf(-7), hasTime: false },
    ];
    const q = fold(menu.query.trim());
    if (q === '') return all;
    return all.filter((item) => fold(item.label).includes(q) || item.key.includes(q));
  }, [menu.kind, menu.query, t]);

  const matchingAtTypes = useMemo(() => {
    if (menu.kind !== 'at' || atParsed.filterType !== null) return [];
    const q = fold(menu.query.trim());
    if (q === '') return [];
    return types
      .filter((def) => {
        const lbl = typeLabel(def, api.lang);
        return fold(lbl).startsWith(q) || fold(def.id).startsWith(q);
      })
      .slice(0, 4);
  }, [menu.kind, menu.query, atParsed.filterType, types, api.lang]);

  const objects = useMemo(() => {
    if (!ws || menu.kind !== 'at') return [];
    const needle = fold(atParsed.needle.trim());
    return ws
      .all()
      .filter((object) => {
        if (object.trashed_at !== '' || object.properties['is_template'] === true) return false;
        if (object.type_id === 'tag' && object.title === '') return false;
        if (atParsed.filterType && object.type_id !== atParsed.filterType.id) return false;
        if (needle === '') return true;
        return fold(object.title).includes(needle);
      })
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
      .slice(0, 10);
  }, [ws, menu.kind, atParsed]);

  const tags = useMemo(() => {
    if (!ws || menu.kind !== 'hash') return [];
    const needle = fold(menu.query.trim());
    return [...ws.tagIndex().values()]
      .filter((entry) => needle === '' || fold(entry.name).includes(needle))
      .sort((a, b) => b.objects.size - a.objects.size || (a.name < b.name ? -1 : 1))
      .slice(0, 10);
  }, [ws, menu.kind, menu.query]);

  // Natural-language dates (`pkmcore/editor/datequery` port): exact matches go first,
  // loose prefixes go after objects; empty query shows Today / Tomorrow / Next week.
  const dates = useMemo(() => {
    if (menu.kind !== 'at' || atParsed.filterType !== null) return { exact: [], loose: [] };
    const q = menu.query.trim();
    if (q === '') {
      const ds = t.editor.dateShortcuts;
      return {
        exact: [
          { iso: isoDateOf(0), hasTime: false, label: ds.today, detail: formatDay(isoDateOf(0), api.lang), today: true },
          { iso: isoDateOf(1), hasTime: false, label: ds.tomorrow, detail: formatDay(isoDateOf(1), api.lang), today: false },
          { iso: isoDateOf(7), hasTime: false, label: ds.nextWeek, detail: formatDay(isoDateOf(7), api.lang), today: false },
        ],
        loose: [],
      };
    }
    const found = dateSuggestions(q, new Date(), api.lang === 'es', 5);
    const mapEntry = (s: DateSuggestion) => ({
      iso: s.iso,
      hasTime: s.hasTime,
      label: suggestionLabel(s, t, api.lang),
      detail: s.hasTime
        ? `${formatDay(s.iso.slice(0, 10), api.lang)} · ${s.iso.slice(11, 16)}`
        : formatDay(s.iso.slice(0, 10), api.lang),
      today: s.key === 'today',
    });
    return {
      exact: found.filter((s) => s.exact).map(mapEntry),
      loose: found.filter((s) => !s.exact).map(mapEntry),
    };
  }, [api.lang, atParsed.filterType, menu.kind, menu.query, t]);

  const createTypes = useMemo(() => {
    if (atParsed.filterType) return [atParsed.filterType];
    return types;
  }, [atParsed.filterType, types]);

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
            {commands.length > 0 ? (
              <>
                <div className="menu-label">{t.editor.slashCreateBlock}</div>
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
              </>
            ) : null}
            {slashObjectTypes.length > 0 ? (
              <>
                {commands.length > 0 ? <div className="menu-separator" /> : null}
                <div className="menu-label">{t.editor.slashCreateObject}</div>
                {slashObjectTypes.map((def) => {
                  const lbl = typeLabel(def, api.lang);
                  return (
                    <button
                      key={`obj-${def.id}`}
                      type="button"
                      className="menu-item"
                      onClick={() => props.onSlashCreateObject(def.id)}
                    >
                      <TypeChip typeId={def.id} size={22} />
                      <span className="menu-title">{t.editor.newOfType(lbl)}</span>
                    </button>
                  );
                })}
              </>
            ) : null}
            {slashDateShortcuts.length > 0 ? (
              <>
                {commands.length > 0 || slashObjectTypes.length > 0 ? <div className="menu-separator" /> : null}
                <div className="menu-label">{t.editor.slashLinkDate}</div>
                {slashDateShortcuts.map((entry) => (
                  <button
                    key={`date-${entry.key}`}
                    type="button"
                    className="menu-item"
                    onClick={() => props.onDate(entry.iso, entry.hasTime)}
                  >
                    <span className="menu-icon menu-icon-date" aria-hidden="true">
                      {entry.iso.slice(8, 10)}
                    </span>
                    <span className="menu-title">{entry.label}</span>
                    <span className="menu-hint">{entry.hasTime ? entry.iso.slice(11, 16) : formatDay(entry.iso, api.lang)}</span>
                  </button>
                ))}
              </>
            ) : null}
            {commands.length === 0 && slashObjectTypes.length === 0 && slashDateShortcuts.length === 0 ? (
              <div className="menu-empty">{t.views.noResults}</div>
            ) : null}
          </div>
        ) : null}

        {menu.kind === 'at' ? (
          <div>
            {matchingAtTypes.length > 0 ? (
              <>
                <div className="menu-label">{t.editor.types}</div>
                {matchingAtTypes.map((def) => {
                  const lbl = typeLabel(def, api.lang);
                  const slug = typeSlug(lbl);
                  return (
                    <button
                      key={`type-${def.id}`}
                      type="button"
                      className="menu-item"
                      onClick={() => props.onPickType(slug)}
                    >
                      <TypeChip typeId={def.id} size={20} />
                      <span className="menu-title">{`@${slug}/`}</span>
                      <span className="menu-hint">{lbl}</span>
                    </button>
                  );
                })}
                <div className="menu-separator" />
              </>
            ) : null}
            {dates.exact.length > 0 ? (
              <>
                <div className="menu-label">{t.editor.dates}</div>
                {dates.exact.map((entry) => (
                  <button
                    key={entry.iso}
                    type="button"
                    className="menu-item"
                    onClick={() => props.onDate(entry.iso, entry.hasTime)}
                  >
                    <span className="menu-icon menu-icon-date" aria-hidden="true">
                      {entry.iso.slice(8, 10)}
                    </span>
                    <span className="menu-title">{entry.label}</span>
                    <span className="menu-hint">{entry.detail}</span>
                    {entry.today ? <Icon name="enter" size={13} className="menu-enter" /> : null}
                  </button>
                ))}
                <div className="menu-separator" />
              </>
            ) : null}
            <div className="menu-label">
              {atParsed.filterType ? typeLabel(atParsed.filterType, api.lang) : t.editor.objects}
            </div>
            {objects.length === 0 ? <div className="menu-empty">{t.views.noResults}</div> : null}
            {objects.map((object) => {
              const thumb = assetIdOfObject(object);
              return (
                <button
                  key={object.id}
                  type="button"
                  className="menu-item"
                  onClick={() => props.onMention(object.id, object.title || t.editor.untitled)}
                >
                  {thumb !== '' ? (
                    <AssetImage
                      assetId={thumb}
                      alt=""
                      className="menu-thumb"
                      fallback={<Orb kind={orbOf(object.type_id)} size={14} />}
                    />
                  ) : (
                    <Orb kind={orbOf(object.type_id)} size={10} />
                  )}
                  <span className="menu-title">{objectTitle(object, api.lang, t.editor.untitled)}</span>
                  <span className="menu-hint">{ws?.typeLabel(object.type_id, api.lang)}</span>
                </button>
              );
            })}
            {dates.loose.length > 0 ? (
              <>
                <div className="menu-separator" />
                <div className="menu-label">{t.editor.dates}</div>
                {dates.loose.map((entry) => (
                  <button
                    key={entry.iso}
                    type="button"
                    className="menu-item"
                    onClick={() => props.onDate(entry.iso, entry.hasTime)}
                  >
                    <span className="menu-icon menu-icon-date" aria-hidden="true">
                      {entry.iso.slice(8, 10)}
                    </span>
                    <span className="menu-title">{entry.label}</span>
                    <span className="menu-hint">{entry.detail}</span>
                  </button>
                ))}
              </>
            ) : null}
            <div className="menu-separator" />
            <div className="menu-label">{t.editor.slashCreateObject}</div>
            {createTypes.map((def) => (
              <button
                key={def.id}
                type="button"
                className="menu-item"
                onClick={() => props.onCreate(def.id, atParsed.needle.trim())}
              >
                <span className="menu-icon" aria-hidden="true">
                  <Icon name="plus" size={15} />
                </span>
                {t.editor.createAs(atParsed.needle.trim() || t.editor.untitled, ws?.typeLabel(def.id, api.lang) ?? def.id)}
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
    case 'group':
      return 'library';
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
  const app = useApp();
  const ws = app.ws;
  const t = api.t;
  const [view, setView] = useState<'root' | 'turn' | 'color' | 'embedView' | 'toObject'>('root');
  const block = api.blockOf(state.blockId);
  const type = block ? typeOf(block) : 'paragraph';
  const isEmbed = type === 'embed' && block !== null && asString(block['object_id']) !== '';
  const embedObjectId = isEmbed ? asString(block['object_id']) : '';
  const currentViewMode = isEmbed ? asString(block['view_mode']) || 'link' : '';
  const grouped = block !== null && asString(block['group_id']) !== '';

  const objectTypes = useMemo(() => {
    if (!ws) return [];
    return [...ws.customTypes(), ...ws.standardTypes()].filter(
      (def) => def.id !== 'tag' && def.id !== 'set' && def.id !== 'image' && def.id !== 'audio' && def.id !== 'pdf' && def.id !== 'web',
    );
  }, [ws]);

  return (
    <div className="menu-host" data-menu-for={state.blockId}>
      <Popover anchor={state.anchor} onClose={onClose} width={250}>
        {view === 'root' ? (
          <div>
            {isEmbed ? (
              <button type="button" className="menu-item" onClick={() => setView('embedView')}>
                <Icon name="gallery" size={15} />
                {t.editor.blockView}
                <Icon name="chevron" size={14} className="shortcut-icon" />
              </button>
            ) : (
              <button type="button" className="menu-item" onClick={() => setView('turn')}>
                <Icon name="paragraph" size={15} />
                {t.editor.turnInto}
                <Icon name="chevron" size={14} className="shortcut-icon" />
              </button>
            )}
            <button type="button" className="menu-item" onClick={() => setView('color')}>
              <Icon name="color" size={15} />
              {t.editor.color}
              <Icon name="chevron" size={14} className="shortcut-icon" />
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.toggleGroup(state.blockId);
                onClose();
              }}
            >
              <Icon name="library" size={15} />
              {grouped ? t.editor.ungroupBlock : t.editor.groupBlock}
              <span className="menu-hint">Ctrl G</span>
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                onClose();
                if (grouped) api.selectGroup(state.blockId);
                else api.selectBlocks(state.blockId, 0);
              }}
            >
              <Icon name="checkCircle" size={15} />
              {grouped ? t.editor.blockMode.selectGroup : t.editor.blockMode.select}
              {grouped ? null : <span className="menu-hint">Esc</span>}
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
            {block && isTextBlock(block) ? (
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  api.copyMarkdown(state.blockId);
                  onClose();
                }}
              >
                <Icon name="code" size={15} />
                {t.editor.copyMarkdown}
              </button>
            ) : null}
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
              <button type="button" className="menu-item" onClick={() => setView('toObject')}>
                <Icon name="turnIntoObject" size={15} />
                {t.editor.turnIntoObject}
                <Icon name="chevron" size={14} className="shortcut-icon" />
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
              {isEmbed ? t.editor.removeFromNote : t.editor.deleteBlock}
            </button>
            {isEmbed && embedObjectId !== '' ? (
              <button
                type="button"
                className="menu-item is-danger"
                onClick={() => {
                  api.trashReferencedObject(embedObjectId);
                  onClose();
                }}
              >
                <Icon name="trash" size={15} />
                {t.editor.trashObject}
              </button>
            ) : null}
          </div>
        ) : null}

        {view === 'embedView' ? (
          <div>
            <button type="button" className="menu-item" onClick={() => setView('root')}>
              <Icon name="back" size={14} />
              {t.editor.blockView}
            </button>
            <div className="menu-separator" />
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.embedToInline(state.blockId);
                onClose();
              }}
            >
              <Icon name="link" size={15} />
              {t.editor.viewInline}
            </button>
            {(
              [
                ['link', t.editor.viewLink],
                ['compact', t.editor.viewCompact],
                ['wide', t.editor.viewWide],
              ] as const satisfies ReadonlyArray<readonly [EmbedViewMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className="menu-item"
                onClick={() => {
                  api.setEmbedViewMode(state.blockId, mode);
                  onClose();
                }}
              >
                <Icon name={currentViewMode === mode ? 'check' : 'gallery'} size={15} />
                {label}
              </button>
            ))}
          </div>
        ) : null}

        {view === 'toObject' ? (
          <div>
            <button type="button" className="menu-item" onClick={() => setView('root')}>
              <Icon name="back" size={14} />
              {t.editor.turnIntoObject}
            </button>
            <div className="menu-separator" />
            {objectTypes.map((def) => (
              <button
                key={def.id}
                type="button"
                className="menu-item"
                onClick={() => {
                  api.turnIntoObject(state.blockId, def.id);
                  onClose();
                }}
              >
                <TypeChip typeId={def.id} size={18} />
                <span className="menu-title">{typeLabel(def, api.lang)}</span>
              </button>
            ))}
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
  const app = useApp();
  const ws = app.ws;
  const t = api.t;
  const [panel, setPanel] = useState<'none' | 'color' | 'link' | 'toObject' | 'linkObject'>('none');
  const [href, setHref] = useState('https://');
  const [search, setSearch] = useState('');

  const objectTypes = useMemo(() => {
    if (!ws) return [];
    return [...ws.customTypes(), ...ws.standardTypes()].filter(
      (def) => def.id !== 'tag' && def.id !== 'set' && def.id !== 'image' && def.id !== 'audio' && def.id !== 'pdf' && def.id !== 'web',
    );
  }, [ws]);

  const matchingObjects = useMemo(() => {
    if (!ws || panel !== 'linkObject') return [];
    const needle = fold(search.trim());
    return ws
      .all()
      .filter((object) => {
        if (object.trashed_at !== '' || object.properties['is_template'] === true) return false;
        if (needle === '') return true;
        return fold(object.title).includes(needle);
      })
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
      .slice(0, 8);
  }, [ws, panel, search]);

  const mark = (name: 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'highlight') => {
    api.applyMark(info.blockId, info.start, info.end, name);
    onClose();
  };

  const flipUp = info.anchor.y > window.innerHeight - 260;

  return (
    <div
      className="selection-toolbar anim-pop"
      data-flip={flipUp ? 'true' : undefined}
      style={{
        left: Math.max(210, Math.min(info.anchor.x, window.innerWidth - 210)),
        top: info.anchor.y,
      }}
      role="toolbar"
      aria-label={t.actions.edit}
      onMouseDown={(event) => {
        if ((event.target as HTMLElement).tagName !== 'INPUT') event.preventDefault();
      }}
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
      <button
        type="button"
        className="sel-button"
        title={t.editor.selection.math}
        aria-label={t.editor.selection.math}
        onClick={() => {
          api.selectionToMath(info.blockId, info.start, info.end);
          onClose();
        }}
      >
        <Icon name="math" size={15} />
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
        className="sel-button"
        title={t.editor.selection.linkObject}
        aria-label={t.editor.selection.linkObject}
        onClick={() => {
          setSearch('');
          setPanel(panel === 'linkObject' ? 'none' : 'linkObject');
        }}
      >
        @
      </button>
      <button
        type="button"
        className="sel-button sel-button-text"
        title={t.editor.selection.toObject}
        onClick={() => setPanel(panel === 'toObject' ? 'none' : 'toObject')}
      >
        {t.editor.selection.toObject}
      </button>
      {panel === 'color' ? (
        <div className="sel-panel sel-panel-colors">
          <div className="sel-panel-label">{t.editor.selection.color}</div>
          <div className="sel-swatch-row">
            {STANDARD_PALETTE.map((name) => (
              <button
                key={`fg-${name}`}
                type="button"
                className="color-swatch"
                style={{ background: 'transparent', color: inkOf(name), borderColor: 'var(--border)' }}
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
              ×
            </button>
          </div>
          <div className="sel-panel-label">{t.editor.selection.bgColor}</div>
          <div className="sel-swatch-row">
            {STANDARD_PALETTE.map((name) => (
              <button
                key={`bg-${name}`}
                type="button"
                className="color-swatch"
                style={{ background: washOf(name), color: inkOf(name) }}
                aria-label={`${t.editor.selection.bgColor} ${name}`}
                title={name}
                onClick={() => {
                  api.applyStyle(info.blockId, info.start, info.end, { bg_color: name });
                  onClose();
                }}
              >
                A
              </button>
            ))}
            <button
              type="button"
              className="color-swatch color-swatch-plain"
              aria-label={`${t.editor.selection.bgColor} ${t.actions.remove}`}
              onClick={() => {
                api.applyStyle(info.blockId, info.start, info.end, { bg_color: '' });
                onClose();
              }}
            >
              ×
            </button>
          </div>
        </div>
      ) : null}
      {panel === 'toObject' ? (
        <div className="sel-panel sel-panel-list">
          <div className="sel-panel-label">{t.editor.slashCreateObject}</div>
          {objectTypes.map((def) => (
            <button
              key={def.id}
              type="button"
              className="menu-item"
              onClick={() => {
                api.selectionToObject(info.blockId, info.start, info.end, def.id);
                onClose();
              }}
            >
              <TypeChip typeId={def.id} size={18} />
              <span className="menu-title">{typeLabel(def, api.lang)}</span>
            </button>
          ))}
        </div>
      ) : null}
      {panel === 'linkObject' ? (
        <div className="sel-panel sel-panel-list">
          <input
            className="sel-input"
            value={search}
            autoFocus
            placeholder={t.nav.searchPlaceholder}
            aria-label={t.editor.selection.linkObject}
            onChange={(event) => setSearch(event.target.value)}
          />
          {matchingObjects.length === 0 ? <div className="menu-empty">{t.views.noResults}</div> : null}
          {matchingObjects.map((obj) => (
            <button
              key={obj.id}
              type="button"
              className="menu-item"
              onClick={() => {
                api.selectionLinkObject(info.blockId, info.start, info.end, obj.id, obj.title || t.editor.untitled);
                onClose();
              }}
            >
              <Orb kind={orbOf(obj.type_id)} size={10} />
              <span className="menu-title">{obj.title || t.editor.untitled}</span>
              <span className="menu-hint">{ws?.typeLabel(obj.type_id, api.lang)}</span>
            </button>
          ))}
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
