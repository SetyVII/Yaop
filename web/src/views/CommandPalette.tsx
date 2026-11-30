// ⌘K palette (screen 04): objects, blocks, tags, commands and quick creation in one list.
// Pure filtering over the in-memory index, so it is instant and never leaves the browser.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/app';
import { Kbd } from '../components/Primitives';
import { journalDayOf, longDay, objectTitle } from '../i18n';
import { Icon, TypeChip, type IconName } from '../components/Icon';
import './palette.css';

type Result =
  | { kind: 'object'; id: string; title: string; typeId: string }
  | { kind: 'block'; objectId: string; blockId: string; text: string }
  | { kind: 'tag'; name: string }
  | { kind: 'command'; id: string; label: string; icon: IconName; run: () => void }
  | { kind: 'create'; title: string };

type Filter = 'all' | 'objects' | 'blocks' | 'commands';

const COMMAND_ICON: Record<string, IconName> = {
  today: 'today',
  calendar: 'calendar',
  tasks: 'tasks',
  inbox: 'inbox',
  tags: 'tags',
  graph: 'graph',
  settings: 'settings',
  sync: 'sync',
  theme: 'moon',
  lock: 'lock',
};

export function CommandPalette() {
  const app = useApp();
  const { paletteOpen, ws } = app;
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  // Time of the last local search, shown in the footer (a ref: measuring must not re-render).
  const elapsed = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!paletteOpen) return;
    setQuery('');
    setCursor(0);
    setFilter('all');
    window.setTimeout(() => inputRef.current?.focus(), 10);
    // Escape closes from anywhere: the palette may not have the focus yet.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') app.setPalette(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paletteOpen, app]);

  const results = useMemo<Result[]>(() => {
    if (!ws) return [];
    const q = query.trim();
    const commands: Result[] = [
      { kind: 'command', id: 'quickcapture', icon: 'spark', label: `${app.t.nav.quickCapture} (Alt+N)`, run: () => app.setQuickCapture(true) },
      { kind: 'command', id: 'today', icon: COMMAND_ICON['today'] ?? 'command', label: app.t.nav.home, run: () => app.openView('today') },
      { kind: 'command', id: 'calendar', icon: COMMAND_ICON['calendar'] ?? 'command', label: app.t.nav.calendar, run: () => app.openView('calendar') },
      { kind: 'command', id: 'tasks', icon: COMMAND_ICON['tasks'] ?? 'command', label: app.t.nav.tasks, run: () => app.openView('tasks') },
      { kind: 'command', id: 'inbox', icon: COMMAND_ICON['inbox'] ?? 'command', label: app.t.nav.review, run: () => app.openView('inbox') },
      { kind: 'command', id: 'tags', icon: COMMAND_ICON['tags'] ?? 'command', label: app.t.nav.tags, run: () => app.openView('tags') },
      { kind: 'command', id: 'types', icon: 'library', label: app.t.nav.types, run: () => app.openView('types') },
      { kind: 'command', id: 'graph', icon: COMMAND_ICON['graph'] ?? 'command', label: app.t.nav.graph, run: () => app.openView('graph') },
      { kind: 'command', id: 'settings', icon: COMMAND_ICON['settings'] ?? 'command', label: app.t.nav.settings, run: () => app.setSettings(true) },
      { kind: 'command', id: 'sync', icon: COMMAND_ICON['sync'] ?? 'command', label: app.t.settings.syncNow, run: () => void app.syncNow() },
      {
        kind: 'command',
        id: 'theme',
        icon: 'moon',
        label: app.t.nav.theme,
        run: () => app.setTheme(app.theme === 'light' ? 'dark' : 'light'),
      },
      { kind: 'command', id: 'lock', icon: COMMAND_ICON['lock'] ?? 'command', label: app.t.app.lock, run: app.lock },
    ];
    if (q === '') {
      return [
        ...commands.slice(0, 5),
        ...ws
          .all()
          .filter((object) => object.trashed_at === '')
          .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
          .slice(0, 6)
          .map((object) => ({ kind: 'object' as const, id: object.id, title: object.title, typeId: object.type_id })),
      ];
    }
    // Release 74: filter search with `@token` / `-@token` anywhere in the query (e.g. `money @books`, `reunión @task -@work`).
    const includeTypes = new Set<string>();
    const excludeTypes = new Set<string>();
    const includeTags = new Set<string>();
    const excludeTags = new Set<string>();
    const allTypes = [...ws.customTypes(), ...ws.standardTypes()];
    const allTagNames = [...ws.tagIndex().keys()];
    const words = q.split(/\s+/);
    const remaining: string[] = [];
    for (const word of words) {
      const isExclude = word.startsWith('-@');
      const isInclude = !isExclude && word.startsWith('@');
      if (isInclude || isExclude) {
        const token = word.slice(isExclude ? 2 : 1).toLowerCase();
        if (token === '') continue;
        const matchedType = allTypes.find(
          (td) =>
            td.id.toLowerCase() === token ||
            ws.typeLabel(td.id, 'es').toLowerCase().startsWith(token) ||
            ws.typeLabel(td.id, 'en').toLowerCase().startsWith(token),
        );
        if (matchedType) {
          if (isExclude) excludeTypes.add(matchedType.id);
          else includeTypes.add(matchedType.id);
          continue;
        }
        const matchedTag = allTagNames.find((name) => name.toLowerCase() === token || name.toLowerCase().startsWith(token));
        if (matchedTag) {
          if (isExclude) excludeTags.add(matchedTag.toLowerCase());
          else includeTags.add(matchedTag.toLowerCase());
          continue;
        }
      }
      remaining.push(word);
    }
    const hasAtFilter = includeTypes.size > 0 || excludeTypes.size > 0 || includeTags.size > 0 || excludeTags.size > 0;
    const searchText = remaining.join(' ').trim();
    const matchesAt = (obj: { type_id: string; properties: Record<string, unknown> }): boolean => {
      if (includeTypes.size > 0 && !includeTypes.has(obj.type_id)) return false;
      if (excludeTypes.has(obj.type_id)) return false;
      const objTags = Array.isArray(obj.properties['tags'])
        ? obj.properties['tags'].filter((t): t is string => typeof t === 'string').map((t) => t.toLowerCase())
        : [];
      for (const req of includeTags) {
        if (!objTags.includes(req)) return false;
      }
      for (const ex of excludeTags) {
        if (objTags.includes(ex)) return false;
      }
      return true;
    };

    const lower = searchText.toLowerCase();
    const started = performance.now();
    let objects: Result[] = [];
    let blocks: Result[] = [];
    if (hasAtFilter && searchText === '') {
      objects = ws
        .all()
        .filter((o) => o.trashed_at === '' && o.properties['is_template'] !== true && matchesAt(o))
        .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
        .slice(0, 12)
        .map((object) => ({
          kind: 'object' as const,
          id: object.id,
          title: object.title,
          typeId: object.type_id,
        }));
      elapsed.current = performance.now() - started;
    } else {
      const found = ws.search.search(searchText, hasAtFilter ? 32 : 8);
      elapsed.current = performance.now() - started;
      objects = found.objects
        .map(({ id }) => ws.get(id))
        .filter((o): o is NonNullable<typeof o> => o !== undefined && (!hasAtFilter || matchesAt(o)))
        .slice(0, 8)
        .map((object) => ({
          kind: 'object' as const,
          id: object.id,
          title: object.title,
          typeId: object.type_id,
        }));
      // A daily note is stored as its ISO date, so "lunes" or "noviembre" finds it by the day it shows.
      if (searchText.length >= 3 && !hasAtFilter) {
        const want = fold(searchText);
        const seen = new Set(objects.map((r) => (r.kind === 'object' ? r.id : '')));
        const days = ws
          .all()
          .filter((o) => o.trashed_at === '' && !seen.has(o.id))
          .filter((o) => {
            const day = journalDayOf(o);
            return day !== null && fold(longDay(day, app.lang)).includes(want);
          })
          .sort((a, b) => (a.title < b.title ? 1 : -1))
          .slice(0, Math.max(0, 8 - objects.length))
          .map((object) => ({ kind: 'object' as const, id: object.id, title: object.title, typeId: object.type_id }));
        objects = [...objects, ...days];
      }
      blocks = found.blocks
        .filter((hit) => {
          if (!hasAtFilter) return true;
          const obj = ws.get(hit.objectId);
          return obj !== undefined && matchesAt(obj);
        })
        .slice(0, 4)
        .map((hit) => ({
          kind: 'block' as const,
          objectId: hit.objectId,
          blockId: hit.blockId,
          text: hit.text,
        }));
    }
    const tags: Result[] = [...ws.tagIndex().keys()]
      .filter((name) => name.toLowerCase().includes(lower))
      .slice(0, 4)
      .map((name) => ({ kind: 'tag' as const, name }));
    const cmds = commands.filter((command) => command.kind === 'command' && command.label.toLowerCase().includes(lower));
    const create: Result = { kind: 'create', title: q };
    if (filter === 'objects') return [...objects, ...tags, create];
    if (filter === 'blocks') return [...blocks, create];
    if (filter === 'commands') return cmds;
    return [...objects, ...blocks, ...tags, ...cmds, create];
  }, [query, ws, app, filter]);

  if (!paletteOpen) return null;

  const run = (result: Result, mode: 'normal' | 'split' | 'newTab' = 'normal') => {
    app.setPalette(false);
    const openId = (id: string) => {
      if (mode === 'split') app.openObject(id, true);
      else if (mode === 'newTab') app.openTab({ id: `object:${id}`, kind: 'object', target: id });
      else app.openObject(id);
    };
    if (result.kind === 'object') openId(result.id);
    else if (result.kind === 'block') openId(result.objectId);
    else if (result.kind === 'tag') app.openView('tag', result.name);
    else if (result.kind === 'create') void createQuick();
    else result.run();
  };

  const createQuick = async () => {
    if (!ws) return;
    const title = query.trim();
    app.setPalette(false);
    const object = await ws.create({ typeId: 'note', title });
    app.openObject(object.id);
  };

  const found = results.filter((result) => result.kind === 'object' || result.kind === 'block' || result.kind === 'tag');
  const sections: Array<{ id: string; label: string; items: Result[] }> = [
    {
      id: 'found',
      label: query.trim() === '' ? app.t.search.recent : `${app.t.search.inVault} · ${found.length}`,
      items: found,
    },
    { id: 'commands', label: app.t.search.commands, items: results.filter((result) => result.kind === 'command') },
    { id: 'create', label: app.t.search.quickCreateTitle, items: results.filter((result) => result.kind === 'create') },
  ].filter((section) => section.items.length > 0);
  const order = sections.flatMap((section) => section.items);

  return (
    <div className="palette-scrim anim-fade" onMouseDown={() => app.setPalette(false)}>
      <div
        className="palette anim-pop"
        role="dialog"
        aria-modal="true"
        aria-label={app.t.search.placeholder}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="palette-input">
          <Icon name="search" size={20} />
          <input
            ref={inputRef}
            value={query}
            placeholder={app.t.search.placeholder}
            onChange={(event) => {
              setQuery(event.target.value);
              setCursor(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') app.setPalette(false);
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setCursor((value) => Math.min(order.length - 1, value + 1));
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setCursor((value) => Math.max(0, value - 1));
              }
              if (event.key === 'Enter') {
                event.preventDefault();
                const result = order[cursor];
                const mode = event.shiftKey ? 'split' : event.ctrlKey || event.metaKey ? 'newTab' : 'normal';
                if (result) run(result, mode);
                else if (query.trim() !== '') void createQuick();
              }
            }}
          />
          <Kbd>Esc</Kbd>
        </div>
        <div className="palette-filters" role="radiogroup" aria-label={app.t.actions.filter}>
          {(['all', 'objects', 'blocks', 'commands'] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={filter === value}
              className={`filter-chip filter-chip-sm${filter === value ? ' is-active' : ''}`}
              onClick={() => {
                setFilter(value);
                setCursor(0);
                inputRef.current?.focus();
              }}
            >
              {value === 'all'
                ? app.t.views.all
                : value === 'objects'
                  ? app.t.search.objects
                  : value === 'blocks'
                    ? app.t.search.blocks
                    : app.t.search.commands}
            </button>
          ))}
        </div>
        <div className="palette-results">
          {sections.map((section) => (
            <div key={section.id} className="palette-section">
              <div className="palette-section-label">{section.label}</div>
              {section.items.map((result) => {
                const index = order.indexOf(result);
                const selected = index === cursor;
                return (
                  <button
                    key={keyOf(result)}
                    type="button"
                    className="palette-item"
                    aria-selected={selected}
                    onMouseEnter={() => setCursor(index)}
                    onClick={(event) => {
                      const mode = event.shiftKey ? 'split' : event.ctrlKey || event.metaKey ? 'newTab' : 'normal';
                      run(result, mode);
                    }}
                  >
                    <ResultIcon result={result} />
                    <span className="palette-text">
                      <span className="palette-label">{labelOf(result, app)}</span>
                      {subOf(result, app) ? <span className="palette-sub">{subOf(result, app)}</span> : null}
                    </span>
                    {result.kind === 'create' ? null : <span className="palette-kind">{kindLabel(result, app)}</span>}
                    <span className="palette-enter" aria-hidden="true">
                      <Icon name="enter" size={14} />
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
          {order.length === 0 ? <div className="palette-empty">{app.t.search.noResults}</div> : null}
        </div>
        <div className="palette-foot">
          <span>
            <Kbd>↑↓</Kbd> {app.t.editor.menuNavigate}
          </span>
          <span>
            <Kbd>↵</Kbd> {app.t.actions.open}
          </span>
          <span className="spacer" />
          <span className="mono">{query.trim() === '' ? app.t.search.hint : app.t.search.timing(elapsed.current)}</span>
        </div>
      </div>
    </div>
  );
}

function keyOf(result: Result): string {
  if (result.kind === 'create') return 'create';
  if (result.kind === 'object') return `o:${result.id}`;
  if (result.kind === 'block') return `b:${result.objectId}:${result.blockId}`;
  if (result.kind === 'tag') return `t:${result.name}`;
  return `c:${result.id}`;
}

function labelOf(result: Result, app: ReturnType<typeof useApp>): string {
  if (result.kind === 'object') return objectTitle({ type_id: result.typeId, title: result.title }, app.lang, app.t.editor.untitled);
  if (result.kind === 'block') return objectTitle(app.ws?.get(result.objectId), app.lang, app.t.editor.untitled);
  if (result.kind === 'tag') return `#${result.name}`;
  if (result.kind === 'create') return app.t.search.quickCreate(result.title);
  return result.label;
}

function subOf(result: Result, app: ReturnType<typeof useApp>): string {
  if (result.kind === 'block') return `«${result.text.slice(0, 90)}${result.text.length > 90 ? '…' : ''}»`;
  if (result.kind === 'object') {
    const blocks = app.ws?.get(result.id)?.properties['blocks'];
    if (!Array.isArray(blocks)) return '';
    for (const block of blocks) {
      if (block && typeof block === 'object' && !Array.isArray(block) && typeof block['text'] === 'string' && block['text'] !== '') {
        return block['text'].slice(0, 90);
      }
    }
    return '';
  }
  return '';
}

function kindLabel(result: Exclude<Result, { kind: 'create' }>, app: ReturnType<typeof useApp>): string {
  if (result.kind === 'object') return app.ws?.typeLabel(result.typeId, app.lang) ?? result.typeId;
  if (result.kind === 'block') return app.t.search.blocks;
  if (result.kind === 'tag') return app.t.search.tags;
  return app.t.search.commands;
}

function ResultIcon({ result }: { result: Result }) {
  if (result.kind === 'tag') return <span className="palette-icon"><Icon name="tags" size={14} /></span>;
  if (result.kind === 'command') return <span className="palette-icon"><Icon name={result.icon} size={14} /></span>;
  if (result.kind === 'create') return <span className="palette-icon is-solid"><Icon name="plus" size={14} /></span>;
  const typeId = result.kind === 'block' ? 'note' : result.typeId;
  return (
    <span className="palette-orb">
      <TypeChip typeId={typeId} size={18} />
    </span>
  );
}

/** Lowercase without accents, so "miercoles" finds "miércoles". */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
