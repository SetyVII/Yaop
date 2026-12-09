// The `/`, `@` and `#` menus that open at the caret while typing.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Kbd, Orb, Popover } from '../components/Primitives';
import { AssetImage } from '../components/AssetImage';
import { Icon, TypeChip } from '../components/Icon';
import { typeLabel } from '../core/model/typedef';
import { dateSuggestions, typeSlug, type DateSuggestion } from '../core/query/datequery';
import { formatDay, objectTitle } from '../i18n';
import type { Shape } from '../i18n';
import type { es } from '../i18n/es';
import { assetIdOfObject } from '../state/assets';
import { useApp } from '../state/app';
import { useEditor, type InlineMenu } from './context';
import { inkOf, washOf } from './richText';
import { type Command, blockIcon, fold, markdownHint, matches, orbOf, slashCommands } from './blockCatalog';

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
