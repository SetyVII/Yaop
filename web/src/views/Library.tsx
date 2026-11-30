// Type pages (`library:<type>`), the pinned list (`library:pinned`) and the all-types overview
// (screens 09–13, 30–33). A card changes shape with the type: block preview for notes, vertical
// cover for books, favicon + domain for web links, square mosaic for images, a media card for
// audio/PDF and a status pill for tasks.

import { useEffect, useMemo, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, Orb, Popover, Segmented, SplitButton, Waveform, type OrbKind } from '../components/Primitives';
import { AssetImage } from '../components/AssetImage';
import { Icon, TypeChip, typeIconName, typeTone } from '../components/Icon';
import { assetIdOfObject } from '../state/assets';
import { paletteName, propertyLabel, typeLabel, type PropertyDef, type PropertyOption, type TypeDef } from '../core/model/typedef';
import { formatDay, objectTitle } from '../i18n';
import type { Json, JsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import './views.css';

type ViewKind = 'gallery' | 'wall' | 'table' | 'list';
type SortKind = 'updated' | 'created' | 'title_asc' | 'title_desc' | 'manual';

function readManualOrder(key: string): string[] {
  try {
    const raw = localStorage.getItem(`yaop.manualOrder.${key}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeManualOrder(key: string, ids: string[]): void {
  try {
    localStorage.setItem(`yaop.manualOrder.${key}`, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
}

const ORB_KIND: Record<string, OrbKind> = {
  note: 'note',
  journal: 'journal',
  project: 'project',
  book: 'book',
  web: 'web',
  person: 'person',
  task: 'task',
  habit: 'habit',
  audio: 'audio',
  image: 'image',
  pdf: 'pdf',
  set: 'set',
  tag: 'tag',
  whiteboard: 'canvas',
  canvas: 'canvas',
  collection: 'note',
};

function orbOf(typeId: string | undefined): OrbKind {
  return (typeId && ORB_KIND[typeId]) || 'note';
}

export function Library({ typeId }: { typeId?: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const [view, setView] = useState<ViewKind>('gallery');
  const [sort, setSort] = useState<SortKind>('updated');
  const [manualOrder, setManualOrder] = useState<string[]>(() => readManualOrder(typeId ?? 'all'));
  const [dragId, setDragId] = useState<string | null>(null);
  const [groupBy, setGroupBy] = useState<string>('none');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(36);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setLimit(36);
    setQuery('');
    setGroupBy('none');
    setManualOrder(readManualOrder(typeId ?? 'all'));
  }, [typeId]);

  const pinned = typeId === 'pinned';
  const def = typeId && !pinned ? ws.typeDef(typeId) : undefined;
  const objects = useMemo(
    () => (pinned ? ws.pinned() : typeId ? ws.ofType(typeId) : []),
    [ws, typeId, pinned, app.version],
  );

  const selectProps = useMemo(
    () => (def?.properties ?? []).filter((p) => p.kind === 'select'),
    [def],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const base =
      needle === ''
        ? [...objects]
        : (() => {
            const hits = ws.search.search(needle, 50);
            const ids = new Set<string>(hits.objects.map((hit) => hit.id));
            for (const block of hits.blocks) ids.add(block.objectId);
            return objects.filter((object) => ids.has(object.id) || object.title.toLowerCase().includes(needle));
          })();
    base.sort((a, b) => {
      if (sort === 'manual') {
        const ia = manualOrder.indexOf(a.id);
        const ib = manualOrder.indexOf(b.id);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.updated_at < b.updated_at ? 1 : -1;
      }
      if (sort === 'created') return a.created_at < b.created_at ? 1 : -1;
      if (sort === 'title_asc') return (a.title || '').localeCompare(b.title || '');
      if (sort === 'title_desc') return (b.title || '').localeCompare(a.title || '');
      return a.updated_at < b.updated_at ? 1 : -1;
    });
    return base;
  }, [objects, query, ws, sort, manualOrder]);

  const reorderManual = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const current = filtered.map((o) => o.id);
    const fromIdx = current.indexOf(fromId);
    const toIdx = current.indexOf(toId);
    if (fromIdx === -1 || toIdx === -1) return;
    current.splice(fromIdx, 1);
    current.splice(toIdx, 0, fromId);
    setManualOrder(current);
    writeManualOrder(typeId ?? 'all', current);
  };

  const grouped = useMemo(() => {
    if (groupBy === 'none') return null;
    const map = new Map<string, { label: string; items: WireObject[] }>();
    const add = (key: string, label: string, item: WireObject) => {
      const bucket = map.get(key);
      if (bucket) bucket.items.push(item);
      else map.set(key, { label, items: [item] });
    };
    const prop = selectProps.find((p) => p.key === groupBy);
    for (const item of filtered) {
      if (groupBy === 'tag') {
        const tags = readTags(item);
        if (tags.length === 0) add('__none__', t.libraryTools.ungrouped, item);
        else add(tags[0]!, `#${tags[0]!}`, item);
      } else if (prop) {
        const raw = str(item.properties[prop.key]);
        if (raw === '') {
          add('__none__', t.libraryTools.ungrouped, item);
        } else {
          const opt = (prop.options ?? []).find((o) => o.id === raw);
          const lbl = opt ? (opt.labels[lang] ?? opt.labels['en'] ?? opt.id) : raw;
          add(raw, lbl, item);
        }
      }
    }
    return [...map.entries()].map(([key, bucket]) => ({ key, ...bucket }));
  }, [groupBy, filtered, selectProps, lang, t.libraryTools.ungrouped]);

  const customTypes = useMemo(
    () => [...ws.customTypes(), ...ws.standardTypes()],
    [ws, app.version],
  );

  const createObject = async (id: string) => {
    await app.requestCreate(id);
  };

  if (!typeId) return <Overview />;

  const heading = pinned ? t.nav.pinned : ws.typeLabel(typeId, lang);
  const total = objects.length;
  const visible = filtered.slice(0, limit);

  return (
    <div className="page">
      <header className="page-head">
        <span className={`type-orb type-chip-${pinned ? 'tag' : typeTone(typeId)}`}>
          <Icon name={pinned ? 'pinned' : typeIconName(typeId)} size={22} />
        </span>
        <div className="titles">
          <h1>{heading}</h1>
          <span className="sub">{t.views.objectsCount(total)}</span>
        </div>
        <div className="tools">
          {pinned ? null : (
            <>
              <button
                type="button"
                className="button"
                data-variant="ghost"
                title={t.libraryTools.configureType}
                onClick={() => app.openView('types', typeId)}
              >
                <Icon name="settings" size={14} /> {t.libraryTools.configureType}
              </button>
              <SplitButton
                label={t.nav.new}
                icon={<Icon name="plus" size={15} />}
                onPrimary={() => void createObject(typeId)}
                onSecondary={(anchor) => {
                  const rect = anchor.getBoundingClientRect();
                  setMenu({ x: rect.left, y: rect.bottom + 6 });
                }}
                secondaryLabel={t.actions.more}
              />
              {menu ? (
                <Popover anchor={menu} onClose={() => setMenu(null)} width={230} align="end">
                  <div className="menu-label">{t.editor.types}</div>
                  {customTypes.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="menu-item"
                      onClick={() => {
                        setMenu(null);
                        void createObject(item.id);
                      }}
                    >
                      <TypeChip typeId={item.id} size={18} />
                      {typeLabel(item, lang)}
                    </button>
                  ))}
                </Popover>
              ) : null}
            </>
          )}
        </div>
      </header>

      <div className="toolbar">
        <Segmented
          label={t.actions.filter}
          value={view}
          onChange={setView}
          options={(['gallery', 'wall', 'table', 'list'] as const).map((kind) => ({
            value: kind,
            label: (
              <>
                <Icon
                  name={kind === 'gallery' ? 'gallery' : kind === 'wall' ? 'library' : kind === 'table' ? 'table' : 'list'}
                  size={14}
                />
                {kind === 'gallery'
                  ? t.views.gallery
                  : kind === 'wall'
                    ? t.libraryTools.wall
                    : kind === 'table'
                      ? t.views.table
                      : t.views.list}
              </>
            ),
          }))}
        />
        <select
          className="select toolbar-select"
          aria-label={t.actions.sort}
          value={sort}
          onChange={(event) => setSort(event.target.value as SortKind)}
        >
          <option value="updated">{t.libraryTools.sortUpdated}</option>
          <option value="created">{t.libraryTools.sortCreated}</option>
          <option value="title_asc">{t.libraryTools.sortTitleAsc}</option>
          <option value="title_desc">{t.libraryTools.sortTitleDesc}</option>
          <option value="manual">{lang === 'es' ? 'Orden manual (arrastrar)' : 'Manual order (drag)'}</option>
        </select>
        <select
          className="select toolbar-select"
          aria-label={t.actions.group}
          value={groupBy}
          onChange={(event) => setGroupBy(event.target.value)}
        >
          <option value="none">{t.libraryTools.groupNone}</option>
          <option value="tag">{t.libraryTools.groupTag}</option>
          {selectProps.map((prop) => (
            <option key={prop.key} value={prop.key}>
              {propertyLabel(prop, lang)}
            </option>
          ))}
        </select>
        <input
          className="input toolbar-search"
          value={query}
          placeholder={t.nav.search}
          aria-label={t.nav.search}
          onChange={(event) => {
            setQuery(event.target.value);
            setLimit(48);
          }}
        />
        <span className="spacer" />
        <span className="kicker">{t.views.objectsCount(filtered.length)}</span>
      </div>

      <div className="page-scroll">
        {filtered.length === 0 ? (
          <Empty
            title={query.trim() === '' ? t.views.empty : t.views.noResults}
            hint={query.trim() === '' ? (pinned ? undefined : t.views.emptyHint) : t.views.noResultsHint}
          />
        ) : grouped ? (
          <div className="lib-groups">
            {grouped.map((group) => {
              const groupIds = group.items.map((o) => o.id);
              return (
                <section key={group.key} className="lib-group">
                  <h2 className="lib-group-head">
                    <span>{group.label}</span>
                    <span className="mono muted">{group.items.length}</span>
                  </h2>
                  {view === 'table' ? (
                    <ObjectTable objects={group.items} def={def} />
                  ) : view === 'list' ? (
                    <div className="obj-list">
                      {group.items.map((object) => (
                        <ObjectRow key={object.id} object={object} />
                      ))}
                    </div>
                  ) : (
                    <div className={view === 'wall' ? 'lib-wall' : `grid-cards lib-grid lib-grid-${pinned ? 'pinned' : typeId}`}>
                      {group.items.map((object, idx) => (
                        <ObjectCard key={object.id} object={object} onPeek={() => app.openPeek(groupIds, idx)} />
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        ) : view === 'table' ? (
          <ObjectTable objects={visible} def={def} />
        ) : view === 'list' ? (
          <div className="obj-list">
            {visible.map((object) => (
              <div
                key={object.id}
                className={`lib-drag-wrap${sort === 'manual' ? ' is-manual' : ''}${dragId === object.id ? ' is-dragging' : ''}`}
                draggable={sort === 'manual'}
                onDragStart={() => setDragId(object.id)}
                onDragOver={(e) => sort === 'manual' && e.preventDefault()}
                onDrop={() => {
                  if (dragId) reorderManual(dragId, object.id);
                  setDragId(null);
                }}
                onDragEnd={() => setDragId(null)}
              >
                <ObjectRow object={object} />
              </div>
            ))}
          </div>
        ) : view === 'wall' ? (
          <div className="lib-wall">
            {visible.map((object, idx) => (
              <div
                key={object.id}
                className={`lib-drag-wrap${sort === 'manual' ? ' is-manual' : ''}${dragId === object.id ? ' is-dragging' : ''}`}
                draggable={sort === 'manual'}
                onDragStart={() => setDragId(object.id)}
                onDragOver={(e) => sort === 'manual' && e.preventDefault()}
                onDrop={() => {
                  if (dragId) reorderManual(dragId, object.id);
                  setDragId(null);
                }}
                onDragEnd={() => setDragId(null)}
              >
                <ObjectCard
                  object={object}
                  onPeek={() => app.openPeek(visible.map((o) => o.id), idx)}
                />
              </div>
            ))}
          </div>
        ) : (
          <div className={`grid-cards lib-grid lib-grid-${pinned ? 'pinned' : typeId}`}>
            {visible.map((object, idx) => (
              <div
                key={object.id}
                className={`lib-drag-wrap${sort === 'manual' ? ' is-manual' : ''}${dragId === object.id ? ' is-dragging' : ''}`}
                draggable={sort === 'manual'}
                onDragStart={() => setDragId(object.id)}
                onDragOver={(e) => sort === 'manual' && e.preventDefault()}
                onDrop={() => {
                  if (dragId) reorderManual(dragId, object.id);
                  setDragId(null);
                }}
                onDragEnd={() => setDragId(null)}
              >
                <ObjectCard
                  object={object}
                  onPeek={() => app.openPeek(visible.map((o) => o.id), idx)}
                />
              </div>
            ))}
          </div>
        )}
        {filtered.length > visible.length ? (
          <div className="load-more">
            <button type="button" className="button" data-variant="ghost" onClick={() => setLimit(filtered.length)}>
              {t.views.seeAll}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Overview() {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const [filter, setFilter] = useState<string>('all');

  const { all, counts, defs } = useMemo(() => {
    const skip = new Set(['tag', 'set', 'collection', 'whiteboard']);
    const list = ws
      .all()
      .filter((object) => object.trashed_at === '' && object.properties['is_template'] !== true && !skip.has(object.type_id))
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
    const byType = new Map<string, number>();
    for (const object of list) byType.set(object.type_id, (byType.get(object.type_id) ?? 0) + 1);
    const known = [...ws.standardTypes(), ...ws.customTypes()].filter((def) => byType.has(def.id));
    return { all: list, counts: byType, defs: known };
  }, [ws, app.version]);

  const pinnedCount = useMemo(() => ws.pinned().length, [ws, app.version]);
  const shown =
    filter === 'all' ? all : filter === 'pinned' ? ws.pinned() : all.filter((object) => object.type_id === filter);

  return (
    <div className="page">
      <header className="page-head">
        <span className="type-orb type-chip-note">
          <Icon name="library" size={20} />
        </span>
        <div className="titles">
          <h1>{t.nav.library}</h1>
          <span className="sub">
            {t.views.objectsCount(all.length)} · {t.views.libraryHint}
          </span>
        </div>
        <div className="tools">
          <button type="button" className="button" data-variant="ghost" onClick={() => app.setPalette(true)}>
            <Icon name="search" size={14} /> {t.nav.search}
          </button>
        </div>
      </header>

      <div className="toolbar filter-chips" role="radiogroup" aria-label={t.actions.filter}>
        <FilterChip active={filter === 'all'} onClick={() => setFilter('all')} label={t.views.all} count={all.length} />
        {pinnedCount > 0 ? (
          <FilterChip
            active={filter === 'pinned'}
            onClick={() => setFilter('pinned')}
            label={t.nav.pinned}
            count={pinnedCount}
            icon={<Icon name="pinned" size={12} />}
          />
        ) : null}
        {defs.map((def) => (
          <FilterChip
            key={def.id}
            active={filter === def.id}
            onClick={() => setFilter(def.id)}
            label={typeLabel(def, lang)}
            count={counts.get(def.id) ?? 0}
            icon={<Icon name={typeIconName(def.id)} size={12} />}
          />
        ))}
      </div>

      <div className="page-scroll">
        {shown.length === 0 ? (
          <Empty title={t.views.empty} hint={t.views.emptyHint} />
        ) : (
          <div className="grid-cards lib-grid" key={filter}>
            {shown.slice(0, 60).map((object) => (
              <ObjectCard key={object.id} object={object} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  label,
  count,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
  icon?: React.ReactNode;
}) {
  return (
    <button type="button" role="radio" aria-checked={active} className={`filter-chip${active ? ' is-active' : ''}`} onClick={onClick}>
      {icon}
      <span>{label}</span>
      <span className="filter-chip-count">{count}</span>
    </button>
  );
}

function ObjectCard({ object, onPeek }: { object: WireObject; onPeek?: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const open = (event: React.MouseEvent) => {
    if (onPeek && !event.metaKey && !event.ctrlKey) {
      onPeek();
      return;
    }
    app.openObject(object.id);
  };
  const tags = readTags(object);
  const title = objectTitle(object, lang, t.editor.untitled);
  const preview = object.type_id === 'task' ? '' : blockPreview(object);
  const kind = orbOf(object.type_id);

  const chip = (
    <span className={`card-type type-chip-${kind}`}>
      <span className="card-type-dot" aria-hidden="true" />
      {ws.typeLabel(object.type_id, lang)}
    </span>
  );

  const foot = (
    <span className="card-foot-row">
      {/* No tags: the row keeps only the date instead of an "Empty" label on every card. */}
      <span className="obj-tags">
        {tags.length === 0 ? null : (
          <>
            <Icon name="tag" size={13} className="card-foot-icon" />
            {tags.slice(0, 3).map((name) => <MiniTag key={name} name={name} />)}
          </>
        )}
      </span>
      <span className="mono card-date">{dateLabel(object.updated_at, lang)}</span>
    </span>
  );

  const body = (
    <span className="card-body">
      <span className={`card-title${object.title ? '' : ' is-untitled'}`}>{title}</span>
      {object.type_id === 'web' && domainOf(object) !== '' ? (
        <span className="card-meta web-line">
          <span className="favicon" aria-hidden="true">
            {(domainOf(object).charAt(0) || '·').toUpperCase()}
          </span>
          <span className="domain">{domainOf(object)}</span>
          <Icon name="open" size={13} className="ext" />
        </span>
      ) : null}
      {object.type_id === 'book' ? <BookMeta object={object} /> : null}
      {object.type_id === 'task' ? <TaskMeta object={object} /> : null}
      {object.type_id === 'audio' || object.type_id === 'pdf' ? <MediaMeta object={object} /> : null}
      {object.type_id === 'image' && str(object.properties['file_name']) !== '' ? (
        <span className="card-meta mono">{str(object.properties['file_name'])}</span>
      ) : null}
    </span>
  );

  let media: React.ReactNode = null;
  if (object.type_id === 'book') {
    const bookCover = assetIdOfObject(object);
    media = (
      <span className="media book-shelf" aria-hidden="true">
        <span className={`cover cover-${kind}`}>
          {bookCover !== '' ? (
            <AssetImage
              assetId={bookCover}
              alt={title}
              className="card-thumb"
              fallback={<Orb kind="book" size={34} />}
            />
          ) : (
            <>
              <Orb kind="book" size={34} />
              <span className="cover-title">{str(object.properties['author']) || title}</span>
            </>
          )}
        </span>
      </span>
    );
  } else if (object.type_id === 'image') {
    const assetId = assetIdOfObject(object);
    media = (
      <span className="media square image-tile" aria-hidden="true">
        {assetId !== '' ? (
          <AssetImage
            assetId={assetId}
            alt={title}
            className="card-thumb"
            fallback={<Orb kind="image" size={44} />}
          />
        ) : (
          <Orb kind="image" size={44} />
        )}
      </span>
    );
  } else if (object.type_id === 'audio') {
    media = (
      <span className="media media-band audio-band" aria-hidden="true">
        <span className="mini-play">
          <Icon name="play" size={14} className="play-glyph" />
        </span>
        <Waveform seed={object.id} bars={28} height={26} progress={0.4} />
      </span>
    );
  } else if (object.type_id === 'pdf') {
    media = (
      <span className="media media-band pdf-band" aria-hidden="true">
        <span className="pdf-badge">PDF</span>
      </span>
    );
  } else if (object.type_id === 'web') {
    const coverAsset = assetIdOfObject(object);
    media = (
      <span className={`media web-cover${coverAsset !== '' ? '' : ' is-empty'}`}>
        {coverAsset !== '' ? (
          <AssetImage
            assetId={coverAsset}
            alt={title}
            className="card-thumb"
            fallback={<Orb kind="web" size={40} />}
          />
        ) : (
          <>
            <Orb kind="web" size={40} />
            <span className="web-cover-note">{t.views.noCover}</span>
          </>
        )}
      </span>
    );
  } else if (preview !== '') {
    media = (
      <span className="media block-peek" aria-hidden="true">
        {preview}
      </span>
    );
  } else {
    media = (
      <span className={`media orb-band orb-band-${kind}`} aria-hidden="true">
        <Orb kind={kind} size={40} />
      </span>
    );
  }

  return (
    <button type="button" className={`card obj-card obj-${object.type_id}`} onClick={open}>
      {chip}
      {media}
      {body}
      {foot}
    </button>
  );
}

function BookMeta({ object }: { object: WireObject }) {
  const author = str(object.properties['author']);
  if (author === '') return null;
  return (
    <span className="card-meta book-meta">
      <span>
        <Icon name="person" size={13} /> {author}
      </span>
    </span>
  );
}

function TaskMeta({ object }: { object: WireObject }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const status = str(object.properties['status']);
  const option = optionOf(ws.typeDef('task'), 'status', status);
  const color = paletteName(option?.color ?? 'gray');
  const label = option ? optionLabel(option, lang) : status === 'done' ? t.tasks.done : t.tasks.open;
  const due = dueLabel(object, t, lang);
  return (
    <span className="card-meta task-meta">
      <span className="pill" style={{ background: `var(--pal-${color})`, color: `var(--pal-${color}-ink)`, borderColor: 'transparent' }}>
        {label}
      </span>
      {due ? <span className={`pill${due.overdue ? ' pill-danger' : ''}`}>{due.label}</span> : null}
    </span>
  );
}

function MediaMeta({ object }: { object: WireObject }) {
  const app = useApp();
  const size = object.properties['size'];
  const duration = object.properties['duration'];
  const name = str(object.properties['file_name']) || app.t.editor.untitled;
  return (
    <span className="card-meta">
      <span className="mono">{name}</span>
      {typeof size === 'number' ? <span className="mono">{fileSize(size)}</span> : null}
      {typeof duration === 'number' ? <span className="mono">{clock(duration)}</span> : null}
    </span>
  );
}

function MiniTag({ name }: { name: string }) {
  const ws = useWorkspace();
  const color = paletteName(ws.tagIndex().get(name)?.color ?? 'gray');
  return (
    <span
      className="tag-pill mini"
      style={{ background: `var(--pal-${color})`, color: `var(--pal-${color}-ink)` }}
    >
      #{name}
    </span>
  );
}

function ObjectRow({ object }: { object: WireObject }) {
  const app = useApp();
  const { t, lang } = app;
  return (
    <button type="button" className="list-row" onClick={() => app.openObject(object.id)}>
      <TypeChip typeId={object.type_id} size={20} />
      <span className="list-title">{objectTitle(object, lang, t.editor.untitled)}</span>
      <span className="list-snippet">{blockPreview(object)}</span>
      <span className="list-meta mono">{dateLabel(object.updated_at, lang)}</span>
    </button>
  );
}

function ObjectTable({ objects, def }: { objects: WireObject[]; def?: TypeDef }) {
  const app = useApp();
  const { t, lang } = app;
  const columns: PropertyDef[] = (def?.properties ?? [])
    .filter((property) => property.key !== 'blocks' && property.key !== 'tags')
    .slice(0, 4);
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">{t.tags.name}</th>
            {columns.map((property) => (
              <th key={property.key} scope="col">
                {propertyLabel(property, lang)}
              </th>
            ))}
            <th scope="col">{t.nav.tags}</th>
          </tr>
        </thead>
        <tbody>
          {objects.map((object) => (
            <tr key={object.id}>
              <td>
                <button type="button" className="cell-title" onClick={() => app.openObject(object.id)}>
                  <TypeChip typeId={object.type_id} size={18} />
                  {objectTitle(object, lang, t.editor.untitled)}
                </button>
              </td>
              {columns.map((property) => (
                <td key={property.key} className="mono">
                  {valueText(object.properties[property.key], property, lang)}
                </td>
              ))}
              <td>
                <span className="obj-tags">
                  {readTags(object).slice(0, 2).map((name) => (
                    <MiniTag key={name} name={name} />
                  ))}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function readTags(object: WireObject): string[] {
  const value = object.properties['tags'];
  if (Array.isArray(value)) return value.filter((tag): tag is string => typeof tag === 'string');
  return typeof value === 'string' && value !== '' ? [value] : [];
}

function str(value: Json | undefined): string {
  return typeof value === 'string' ? value : '';
}

function runsText(block: JsonObject): string {
  const runs = Array.isArray(block['runs']) ? block['runs'] : [];
  return runs
    .map((run) => (isObject(run) && typeof run['text'] === 'string' ? run['text'] : ''))
    .join('');
}

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function blockPreview(object: WireObject): string {
  const blocks = Array.isArray(object.properties['blocks']) ? object.properties['blocks'] : [];
  for (const block of blocks) {
    if (!isObject(block)) continue;
    const text = (typeof block['text'] === 'string' && block['text'] !== '' ? block['text'] : runsText(block)).trim();
    if (text !== '') return text.slice(0, 220);
  }
  return '';
}

function domainOf(object: WireObject): string {
  const url = str(object.properties['url']);
  if (url === '') return '';
  try {
    const parsed = new URL(url.startsWith('http') ? url : `https://${url}`);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function dateLabel(iso: string, lang: 'es' | 'en'): string {
  const day = iso.slice(0, 10);
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)) return '';
  return formatDay(day, lang, { weekday: undefined, year: undefined });
}

function optionOf(def: TypeDef | undefined, key: string, value: string): PropertyOption | undefined {
  const property = def?.properties.find((item) => item.key === key);
  return property?.options?.find((option) => option.id === value);
}

function optionLabel(option: PropertyOption, lang: 'es' | 'en'): string {
  return option.labels[lang] ?? option.labels['en'] ?? option.id;
}

function valueText(value: Json | undefined, property: PropertyDef, lang: 'es' | 'en'): string {
  if (value === undefined || value === null || value === '') return '';
  if (property.kind === 'select' && typeof value === 'string') {
    const option = property.options?.find((item) => item.id === value);
    return option ? optionLabel(option, lang) : value;
  }
  if (property.kind === 'checkbox') return value === true ? '✓' : '';
  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string'
          ? property.options?.find((option) => option.id === item)
            ? optionLabel(property.options.find((option) => option.id === item)!, lang)
            : item
          : '',
      )
      .filter((item) => item !== '')
      .join(', ');
  }
  if (isObject(value)) {
    const start = str(value['start']);
    const end = str(value['end']);
    return start && end && end !== start ? `${start} → ${end}` : start;
  }
  return String(value);
}

function dueLabel(
  object: WireObject,
  t: ReturnType<typeof useApp>['t'],
  lang: 'es' | 'en',
): { label: string; overdue: boolean } | null {
  const raw = object.properties['due_date'];
  const day = typeof raw === 'string' ? raw.slice(0, 10) : isObject(raw) ? str(raw['start']) : '';
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)) return null;
  const today = todayString();
  const done = object.properties['status'] === 'done';
  const overdue = !done && day < today;
  if (overdue) return { label: `${t.tasks.overdue} · ${dateLabel(day, lang)}`, overdue };
  if (day === today) return { label: t.tasks.today, overdue: false };
  return { label: dateLabel(day, lang), overdue: false };
}

function todayString(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function clock(seconds: number): string {
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = String(total % 60).padStart(2, '0');
  return `${minutes}:${rest}`;
}
