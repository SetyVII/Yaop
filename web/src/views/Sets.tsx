// Sets (screens 25/26): saved queries evaluated with the contract engine (`evaluate`) over the
// vault's wire JSON, rendered as table, list, gallery or kanban. Kanban cards move between
// columns with HTML5 drag events and write the property through `ws.patch`.

import { useEffect, useMemo, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, Orb, Pill, Segmented } from '../components/Primitives';
import { Icon } from '../components/Icon';
import { evaluate, type QueryGroup } from '../core/query/query';
import { wireObjectJson, type WireObject } from '../core/model/wireobject';
import { localDate } from '../state/workspace';
import type { Json, JsonObject } from '../core/model/wire';
import type { PropertyOption, TypeDef } from '../core/model/typedef';
import './views.css';

type ViewKind = 'table' | 'list' | 'gallery' | 'kanban';

const VIEWS: ViewKind[] = ['table', 'list', 'gallery', 'kanban'];

export function SetsView({ setId }: { setId?: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const [picked, setPicked] = useState<string | undefined>(setId);
  const [limit, setLimit] = useState(100);
  const today = localDate(new Date());

  useEffect(() => {
    if (setId) setPicked(setId);
  }, [setId]);

  const sets = useMemo(
    () => [...ws.ofType('set')].sort((a, b) => a.title.localeCompare(b.title)),
    [ws, app.version],
  );

  const active = sets.find((item) => item.id === picked) ?? sets[0];

  const query = active ? readQuery(active) : null;
  const result = useMemo(() => {
    if (!active) return null;
    return evaluate(readQuery(active), ws.all().map(wireObjectJson), today);
  }, [ws, active?.id, app.version, today]);

  const byId = useMemo(() => new Map(ws.all().map((object) => [object.id, object])), [ws, app.version]);
  const viewKind = viewOf(active);

  const groups: QueryGroup[] | null = result && 'groups' in result ? result.groups : null;
  const ordered = useMemo(() => {
    if (!result || 'error' in result) return [];
    if ('ids' in result) return result.ids.map((id) => byId.get(id)).filter((object): object is WireObject => Boolean(object));
    const seen = new Set<string>();
    const list: WireObject[] = [];
    for (const group of result.groups) {
      for (const id of group.ids) {
        if (seen.has(id)) continue;
        seen.add(id);
        const object = byId.get(id);
        if (object) list.push(object);
      }
    }
    return list;
  }, [result, byId]);

  const createSet = async () => {
    const object = await ws.create({
      typeId: 'set',
      title: '',
      properties: { query: { version: 1 }, view: 'table' },
    });
    setPicked(object.id);
  };

  const setView = (kind: ViewKind) => {
    if (!active) return;
    void ws.patch(active.id, (draft) => {
      draft.properties = { ...draft.properties, view: kind };
    });
  };

  if (sets.length === 0) {
    return (
      <div className="page">
        <header className="page-head">
          <span className="type-orb">
            <Orb kind="set" size={40} />
          </span>
          <div className="titles">
            <h1>{t.sets.title}</h1>
          </div>
        </header>
        <div className="page-scroll">
          <Empty
            title={t.sets.empty}
            hint={t.sets.emptyHint}
            action={
              <button type="button" className="button" onClick={() => void createSet()}>
                {t.sets.newSet}
              </button>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="page sets-page">
      <header className="page-head">
        <span className="type-orb type-chip-set">
          <Icon name="sets" size={20} />
        </span>
        <div className="titles">
          <h1>{t.sets.title}</h1>
          <span className="sub">{active?.title || t.sets.title}</span>
        </div>
        <div className="tools">
          <button type="button" className="button" data-variant="ghost" onClick={() => void createSet()}>
            <Icon name="plus" size={14} /> {t.sets.newSet}
          </button>
          {active ? (
            <button type="button" className="button" data-variant="ghost" onClick={() => app.openObject(active.id)}>
              {t.actions.edit}
            </button>
          ) : null}
        </div>
      </header>

      <div className="sets-layout">
        <nav className="sets-rail" aria-label={t.sets.title}>
          {sets.map((item) => (
            <button
              key={item.id}
              type="button"
              className="sets-item"
              aria-current={item.id === active?.id ? 'true' : undefined}
              onClick={() => setPicked(item.id)}
            >
              <span className="sets-item-title">{item.title || t.sets.title}</span>
              {filterCount(readQuery(item)) > 0 ? (
                <span className="mono">{filterCount(readQuery(item))}</span>
              ) : null}
            </button>
          ))}
        </nav>

        <div className="sets-main">
          <div className="toolbar sets-toolbar">
            <Segmented
              label={t.views.overview}
              value={viewKind}
              onChange={setView}
              options={VIEWS.map((kind) => ({
                value: kind,
                label: (
                  <>
                    <Icon name={kind === 'table' ? 'table' : kind === 'list' ? 'list' : kind === 'gallery' ? 'gallery' : 'kanban'} size={14} />
                    {kind === 'table' ? t.views.table : kind === 'list' ? t.views.list : kind === 'gallery' ? t.views.gallery : t.views.kanban}
                  </>
                ),
              }))}
            />
            <span className="spacer" />
            <span className="kicker">{t.views.objectsCount(ordered.length)}</span>
          </div>

          {query ? <QueryPills query={query} {...(active ? { onEdit: () => app.openObject(active.id) } : {})} /> : null}

          <div className="sets-scroll">
            {result === null ? null : 'error' in result ? (
              <Empty title={t.views.noResults} hint={`${result.error}`} />
            ) : ordered.length === 0 ? (
              <Empty title={t.views.noResults} hint={t.views.noResultsHint} />
            ) : viewKind === 'kanban' ? (
              <Kanban
                groups={groups}
                query={query}
                objects={ordered}
                onMove={(id, prop, key) => applyGroup(id, prop, key, ws)}
                ws={ws}
                lang={lang}
              />
            ) : viewKind === 'table' ? (
              <SetTable objects={ordered.slice(0, limit)} query={query} active={active} ws={ws} />
            ) : viewKind === 'list' ? (
              <SetList objects={ordered.slice(0, limit)} />
            ) : (
              <SetGallery objects={ordered.slice(0, limit)} />
            )}
            {viewKind !== 'kanban' && ordered.length > limit ? (
              <div className="load-more">
                <button type="button" className="button" data-variant="ghost" onClick={() => setLimit(ordered.length)}>
                  {t.views.seeAll}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function Kanban({
  groups,
  query,
  objects,
  onMove,
  ws,
  lang,
}: {
  groups: QueryGroup[] | null;
  query: JsonObject | null;
  objects: WireObject[];
  onMove: (id: string, prop: string, key: string | null) => void;
  ws: ReturnType<typeof useWorkspace>;
  lang: 'es' | 'en';
}) {
  const app = useApp();
  const { t } = app;
  const [over, setOver] = useState<string | null>(null);
  const group = isObject(query?.['group']) ? (query?.['group'] as JsonObject) : null;
  const prop = typeof group?.['prop'] === 'string' ? group['prop'] : 'status';
  const explicitOrder = Array.isArray(group?.['order'])
    ? (group?.['order'] as Json[]).filter((key): key is string => typeof key === 'string')
    : [];

  const columns = useMemo(() => {
    if (groups) return groups;
    const buckets = new Map<string | null, WireObject[]>();
    for (const object of objects) {
      const value = object.properties[prop];
      const keys = groupKeys(value);
      if (keys.length === 0) keys.push(null);
      for (const key of keys) {
        const list = buckets.get(key);
        if (list) list.push(object);
        else buckets.set(key, [object]);
      }
    }
    const preferred = prop === 'status' ? ['not_started', 'todo', 'in_progress', 'done'] : [];
    const rest = [...buckets.keys()]
      .filter((key): key is string => key !== null && !preferred.includes(key))
      .sort();
    const order =
      explicitOrder.length > 0
        ? explicitOrder
        : [...preferred.filter((key) => buckets.has(key)), ...rest];
    const out: QueryGroup[] = [];
    for (const key of order) {
      const list = buckets.get(key);
      if (list) out.push({ key, ids: list.map((object) => object.id) });
    }
    const missing = buckets.get(null);
    if (missing) out.push({ key: null, ids: missing.map((object) => object.id) });
    return out;
  }, [groups, objects, prop, explicitOrder]);

  const defs = useMemo(() => {
    const types = query && Array.isArray(query['types']) ? query['types'].filter((id): id is string => typeof id === 'string') : [];
    const ids = types.length > 0 ? types : [...new Set(objects.map((object) => object.type_id))];
    return ids.map((id) => ws.typeDef(id)).filter((def): def is TypeDef => Boolean(def));
  }, [query, ws, objects]);

  const byId = new Map(objects.map((object) => [object.id, object]));

  return (
    <div className="kanban">
      {columns.map((column) => {
        const key = column.key;
        const columnId = key ?? '__null__';
        return (
          <section
            key={columnId}
            className={`kanban-col${over === columnId ? ' is-over' : ''}`}
            aria-label={groupLabel(key, defs, lang, t.views.empty)}
            onDragOver={(event) => {
              event.preventDefault();
              setOver(columnId);
            }}
            onDragLeave={() => setOver((current) => (current === columnId ? null : current))}
            onDrop={(event) => {
              event.preventDefault();
              setOver(null);
              const id = event.dataTransfer.getData('text/plain');
              if (id !== '') onMove(id, prop, key);
            }}
          >
            <header className="kanban-head">
              <span className="kanban-dot" aria-hidden="true" data-key={key ?? ''} />
              <span className="kanban-col-title">{groupLabel(key, defs, lang, t.views.empty)}</span>
              <span className="pill">{column.ids.length}</span>
            </header>
            <div className="kanban-body">
              {column.ids.map((id) => {
                const object = byId.get(id);
                if (!object) return null;
                return (
                  <article
                    key={id}
                    className="kanban-card"
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData('text/plain', id);
                      event.dataTransfer.effectAllowed = 'move';
                    }}
                  >
                    <button type="button" className="kanban-title" onClick={() => app.openObject(id)}>
                      <span>{object.title || t.editor.untitled}</span>
                    </button>
                    <span className={`card-type type-chip-${orbKindOf(object.type_id)}`}>
                      <span className="card-type-dot" aria-hidden="true" />
                      {ws.typeLabel(object.type_id, lang)}
                    </span>
                  </article>
                );
              })}
              {column.ids.length === 0 ? <p className="muted kanban-empty">{t.views.empty}</p> : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}

const OP_SYMBOL: Record<string, string> = {
  eq: '=',
  neq: '≠',
  lt: '<',
  lte: '≤',
  gt: '>',
  gte: '≥',
  contains: '∋',
  has_any: '∋',
  has_all: '⊇',
  empty: '∅',
  not_empty: '≠ ∅',
};

/** The query as a sentence of pills (screen 25): CONSULTA · Tipo = X AND prop op value | Orden · Agrupar. */
function QueryPills({ query, onEdit }: { query: JsonObject; onEdit?: () => void }) {
  const app = useApp();
  const { t, lang } = app;
  const ws = useWorkspace();
  const types = Array.isArray(query['types']) ? query['types'].filter((id): id is string => typeof id === 'string') : [];
  const filters = Array.isArray(query['filters']) ? (query['filters'] as Json[]) : [];
  const sort = Array.isArray(query['sort']) ? (query['sort'] as Json[]) : [];
  const group = isObject(query['group']) ? (query['group'] as JsonObject) : null;
  const joiner = query['match'] === 'any' ? 'OR' : 'AND';
  const conditions: React.ReactNode[] = [];
  if (types.length > 0) {
    conditions.push(
      <span key="types" className="query-pill">
        <span className="query-key">{t.editor.types}</span>
        <span className="query-op">=</span>
        <strong>{types.map((id) => ws.typeLabel(id, lang)).join(', ')}</strong>
      </span>,
    );
  }
  filters.forEach((filter, index) => {
    if (!isObject(filter)) return;
    const node = filter as JsonObject;
    if (Array.isArray(node['filters'])) {
      conditions.push(
        <span key={`g-${index}`} className="query-pill">
          <strong>{`${t.sets.filters} · ${node['filters'].length}`}</strong>
        </span>,
      );
      return;
    }
    const value = node['value'];
    const shown = Array.isArray(value) ? value.join(', ') : value === undefined || value === null ? '' : String(value);
    conditions.push(
      <span key={`f-${index}`} className="query-pill">
        <span className="query-key">{String(node['prop'] ?? '')}</span>
        <span className="query-op">{OP_SYMBOL[String(node['op'] ?? '')] ?? String(node['op'] ?? '')}</span>
        {shown !== '' ? <strong>{shown}</strong> : null}
      </span>,
    );
  });
  return (
    <div className="query-bar">
      <span className="query-label">{t.sets.query}</span>
      {conditions.map((condition, index) => (
        <span key={index} className="query-chain">
          {index > 0 ? <span className="query-join">{joiner}</span> : null}
          {condition}
        </span>
      ))}
      {sort.length > 0 || group ? <span className="query-sep" aria-hidden="true" /> : null}
      {sort.map((criterion, index) =>
        isObject(criterion) ? (
          <span key={`sort-${index}`} className="query-pill">
            <span className="query-key">{t.actions.sort}:</span>
            <strong>{String(criterion['prop'] ?? '')}</strong>
            <Icon name={criterion['dir'] === 'desc' ? 'arrowRight' : 'arrowRight'} size={12} className={criterion['dir'] === 'desc' ? 'query-dir is-desc' : 'query-dir'} />
          </span>
        ) : null,
      )}
      {group ? (
        <span className="query-pill">
          <span className="query-key">{t.actions.group}:</span>
          <strong>{String(group['prop'] ?? '')}</strong>
        </span>
      ) : null}
      {onEdit ? (
        <button type="button" className="query-add" onClick={onEdit}>
          <Icon name="plus" size={13} /> {t.sets.addFilter}
        </button>
      ) : null}
    </div>
  );
}

function SetTable({
  objects,
  query,
  active,
  ws,
}: {
  objects: WireObject[];
  query: JsonObject | null;
  active: WireObject | undefined;
  ws: ReturnType<typeof useWorkspace>;
}) {
  const app = useApp();
  const { t, lang } = app;
  const columns = tableColumns(objects, query, active, ws);
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">{t.tags.name}</th>
            {columns.map((key) => (
              <th key={key} scope="col">
                {columnLabel(key, query, ws, lang)}
              </th>
            ))}
            <th scope="col">{t.editor.types}</th>
          </tr>
        </thead>
        <tbody>
          {objects.map((object) => (
            <tr key={object.id}>
              <td>
                <button type="button" className="cell-title" onClick={() => app.openObject(object.id)}>
                  <Orb kind="note" size={14} />
                  {object.title || t.editor.untitled}
                </button>
              </td>
              {columns.map((key) => (
                <td key={key} className="mono">
                  {cellText(object.properties[key])}
                </td>
              ))}
              <td className="mono">{ws.typeLabel(object.type_id, lang)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SetList({ objects }: { objects: WireObject[] }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  return (
    <div className="obj-list">
      {objects.map((object) => (
        <button key={object.id} type="button" className="list-row" onClick={() => app.openObject(object.id)}>
          <Orb kind="note" size={16} />
          <span className="list-title">{object.title || t.editor.untitled}</span>
          <span className="list-meta mono">{ws.typeLabel(object.type_id, lang)}</span>
        </button>
      ))}
    </div>
  );
}

function SetGallery({ objects }: { objects: WireObject[] }) {
  const app = useApp();
  const { t, lang } = app;
  const ws = useWorkspace();
  return (
    <div className="grid-cards">
      {objects.map((object) => (
        <button key={object.id} type="button" className="card obj-card" onClick={() => app.openObject(object.id)}>
          <span className="card-preview">{summary(object)}</span>
          <span className="card-body">
            <span className="card-title">{object.title || t.editor.untitled}</span>
            <span className="card-meta mono">{ws.typeLabel(object.type_id, lang)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

function readQuery(object: WireObject): JsonObject {
  const raw = object.properties['query'];
  if (isObject(raw)) return { version: 1, ...raw };
  return { version: 1 };
}

function viewOf(object: WireObject | undefined): ViewKind {
  const value = object?.properties['view'];
  return value === 'list' || value === 'gallery' || value === 'kanban' ? value : 'table';
}

function filterCount(query: JsonObject): number {
  return Array.isArray(query['filters']) ? query['filters'].length : 0;
}

function applyGroup(id: string, prop: string, key: string | null, ws: ReturnType<typeof useWorkspace>): void {
  if (prop === '' || prop === 'blocks' || prop.startsWith('@')) return;
  void ws.patch(id, (draft) => {
    const properties = { ...draft.properties };
    const current = properties[prop];
    if (key === null) {
      delete properties[prop];
    } else if (Array.isArray(current)) {
      const list = current.filter((item): item is string => typeof item === 'string');
      if (!list.includes(key)) list.push(key);
      properties[prop] = list;
    } else {
      properties[prop] = key;
    }
    draft.properties = properties;
  });
}

function groupKeys(value: Json | undefined): Array<string | null> {
  if (Array.isArray(value)) {
    const keys = value.map((item) => keyOf(item)).filter((key): key is string => key !== null);
    return keys;
  }
  const key = keyOf(value);
  return key === null ? [] : [key];
}

function keyOf(value: Json | undefined): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') return value === '' ? null : value;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (isObject(value)) {
    const start = value['start'];
    return typeof start === 'string' ? start.slice(0, 10) : null;
  }
  return null;
}

function groupLabel(key: string | null, defs: TypeDef[], lang: 'es' | 'en', empty: string): string {
  if (key === null) return empty;
  for (const def of defs) {
    for (const property of def.properties) {
      const option: PropertyOption | undefined = property.options?.find((item) => item.id === key);
      if (option) return option.labels[lang] ?? option.labels['en'] ?? option.id;
    }
  }
  return key;
}

function tableColumns(
  objects: WireObject[],
  query: JsonObject | null,
  active: WireObject | undefined,
  ws: ReturnType<typeof useWorkspace>,
): string[] {
  const stored = active?.properties['view_columns'];
  if (Array.isArray(stored)) {
    const keys = stored.filter((item): item is string => typeof item === 'string');
    if (keys.length > 0) return keys.slice(0, 6);
  }
  const types = Array.isArray(query?.['types']) ? query['types'].filter((id): id is string => typeof id === 'string') : [];
  for (const type of types) {
    const def = ws.typeDef(type);
    const keys = (def?.properties ?? [])
      .map((property) => property.key)
      .filter((key) => key !== 'blocks' && key !== 'tags');
    if (keys.length > 0) return keys.slice(0, 4);
  }
  const keys = new Set<string>();
  for (const object of objects) {
    for (const key of Object.keys(object.properties)) {
      if (key === 'blocks' || key === 'tags' || key.startsWith('d:')) continue;
      keys.add(key);
      if (keys.size >= 4) break;
    }
    if (keys.size >= 4) break;
  }
  return [...keys];
}

function columnLabel(
  key: string,
  query: JsonObject | null,
  ws: ReturnType<typeof useWorkspace>,
  lang: 'es' | 'en',
): string {
  const types = Array.isArray(query?.['types']) ? query['types'].filter((id): id is string => typeof id === 'string') : [];
  for (const type of types) {
    const property = ws.typeDef(type)?.properties.find((item) => item.key === key);
    if (property) return property.labels[lang] ?? property.labels['en'] ?? property.key;
  }
  return key;
}

function cellText(value: Json | undefined): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? '✓' : '';
  if (Array.isArray(value)) return value.map((item) => cellText(item)).filter((item) => item !== '').join(', ');
  if (isObject(value)) {
    const start = value['start'];
    const end = value['end'];
    const first = typeof start === 'string' ? start.slice(0, 10) : '';
    const last = typeof end === 'string' ? end.slice(0, 10) : '';
    return first && last && last !== first ? `${first} → ${last}` : first;
  }
  return '';
}

function summary(object: WireObject): string {
  const blocks = Array.isArray(object.properties['blocks']) ? object.properties['blocks'] : [];
  for (const block of blocks) {
    if (!isObject(block)) continue;
    const text = typeof block['text'] === 'string' ? block['text'] : '';
    if (text.trim() !== '') return text.trim().slice(0, 160);
  }
  return '';
}

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const ORB_KIND_OF: Record<string, string> = {
  journal: 'journal',
  project: 'project',
  task: 'task',
  book: 'book',
  web: 'web',
  person: 'person',
  audio: 'audio',
  image: 'image',
  pdf: 'pdf',
  habit: 'habit',
  set: 'set',
  tag: 'tag',
};

function orbKindOf(typeId: string): string {
  return ORB_KIND_OF[typeId] ?? 'note';
}
