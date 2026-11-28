// ⌘K palette (screen 04): objects, blocks, tags, commands and quick creation in one list.
// Pure filtering over the in-memory index, so it is instant and never leaves the browser.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/app';
import { Orb, type OrbKind } from '../components/Primitives';
import './palette.css';

type Result =
  | { kind: 'object'; id: string; title: string; typeId: string }
  | { kind: 'block'; objectId: string; blockId: string; text: string }
  | { kind: 'tag'; name: string }
  | { kind: 'command'; id: string; label: string; run: () => void };

export function CommandPalette() {
  const app = useApp();
  const { paletteOpen, ws } = app;
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!paletteOpen) return;
    setQuery('');
    setCursor(0);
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
      { kind: 'command', id: 'today', label: app.t.nav.home, run: () => app.openView('today') },
      { kind: 'command', id: 'calendar', label: app.t.nav.calendar, run: () => app.openView('calendar') },
      { kind: 'command', id: 'tasks', label: app.t.nav.tasks, run: () => app.openView('tasks') },
      { kind: 'command', id: 'inbox', label: app.t.nav.review, run: () => app.openView('inbox') },
      { kind: 'command', id: 'tags', label: app.t.nav.tags, run: () => app.openView('tags') },
      { kind: 'command', id: 'graph', label: app.t.nav.graph, run: () => app.openView('graph') },
      { kind: 'command', id: 'settings', label: app.t.nav.settings, run: () => app.setSettings(true) },
      { kind: 'command', id: 'sync', label: app.t.settings.syncNow, run: () => void app.syncNow() },
      {
        kind: 'command',
        id: 'theme',
        label: app.t.nav.theme,
        run: () => app.setTheme(app.theme === 'light' ? 'dark' : 'light'),
      },
      { kind: 'command', id: 'lock', label: app.t.app.lock, run: app.lock },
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
    const lower = q.toLowerCase();
    const found = ws.search.search(q, 8);
    const objects: Result[] = found.objects.map(({ id }) => {
      const object = ws.get(id);
      return {
        kind: 'object' as const,
        id,
        title: object?.title ?? id,
        typeId: object?.type_id ?? 'note',
      };
    });
    const blocks: Result[] = found.blocks.slice(0, 4).map((hit) => ({
      kind: 'block' as const,
      objectId: hit.objectId,
      blockId: hit.blockId,
      text: hit.text,
    }));
    const tags: Result[] = [...ws.tagIndex().keys()]
      .filter((name) => name.toLowerCase().includes(lower))
      .slice(0, 4)
      .map((name) => ({ kind: 'tag' as const, name }));
    const cmds = commands.filter((command) => command.kind === 'command' && command.label.toLowerCase().includes(lower));
    return [...objects, ...blocks, ...tags, ...cmds];
  }, [query, ws, app]);

  if (!paletteOpen) return null;

  const run = (result: Result) => {
    app.setPalette(false);
    if (result.kind === 'object') app.openObject(result.id);
    else if (result.kind === 'block') app.openObject(result.objectId);
    else if (result.kind === 'tag') app.openView('tag', result.name);
    else result.run();
  };

  const createQuick = async () => {
    if (!ws) return;
    const title = query.trim();
    app.setPalette(false);
    const object = await ws.create({ typeId: 'note', title });
    app.openObject(object.id);
  };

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
          <span aria-hidden="true" className="mono">
            ⌘K
          </span>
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
                setCursor((value) => Math.min(results.length - 1, value + 1));
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setCursor((value) => Math.max(0, value - 1));
              }
              if (event.key === 'Enter') {
                event.preventDefault();
                const result = results[cursor];
                if (result) run(result);
                else if (query.trim() !== '') void createQuick();
              }
            }}
          />
        </div>
        <div className="palette-results">
          {results.map((result, index) => (
            <button
              key={keyOf(result)}
              type="button"
              className="palette-item"
              aria-selected={index === cursor}
              onMouseEnter={() => setCursor(index)}
              onClick={() => run(result)}
            >
              <ResultIcon result={result} />
              <span className="palette-label">{labelOf(result)}</span>
              <span className="palette-kind mono">{kindLabel(result, app)}</span>
            </button>
          ))}
          {results.length === 0 && query.trim() !== '' ? (
            <button type="button" className="palette-item" onClick={() => void createQuick()}>
              <span className="palette-label">{app.t.search.quickCreate(query.trim())}</span>
            </button>
          ) : null}
          {results.length === 0 && query.trim() === '' ? (
            <div className="palette-empty">{app.t.search.noResults}</div>
          ) : null}
        </div>
        <div className="palette-foot mono">{app.t.search.hint}</div>
      </div>
    </div>
  );
}

function keyOf(result: Result): string {
  if (result.kind === 'object') return `o:${result.id}`;
  if (result.kind === 'block') return `b:${result.objectId}:${result.blockId}`;
  if (result.kind === 'tag') return `t:${result.name}`;
  return `c:${result.id}`;
}

function labelOf(result: Result): string {
  if (result.kind === 'object') return result.title || '—';
  if (result.kind === 'block') return result.text;
  if (result.kind === 'tag') return `#${result.name}`;
  return result.label;
}

function kindLabel(result: Result, app: ReturnType<typeof useApp>): string {
  if (result.kind === 'object') return app.ws?.typeLabel(result.typeId, app.lang) ?? result.typeId;
  if (result.kind === 'block') return app.t.search.blocks;
  if (result.kind === 'tag') return app.t.search.tags;
  return app.t.search.commands;
}

function ResultIcon({ result }: { result: Result }) {
  if (result.kind === 'tag') return <span className="mono">#</span>;
  if (result.kind === 'command') return <span className="mono">⌘</span>;
  if (result.kind === 'block') return <span className="mono">¶</span>;
  const orb: OrbKind =
    result.typeId === 'journal'
      ? 'journal'
      : result.typeId === 'book'
        ? 'book'
        : result.typeId === 'web'
          ? 'web'
          : result.typeId === 'person'
            ? 'person'
            : result.typeId === 'project' || result.typeId === 'task'
              ? 'project'
              : result.typeId === 'audio'
                ? 'audio'
                : 'note';
  return <Orb kind={orb} size={16} />;
}
