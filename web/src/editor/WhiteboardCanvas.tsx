// Whiteboard surface (spec/whiteboard.md): every element is one `wb:<id>` entry, in a whiteboard
// object's properties or in a Drawing block's `canvas_data`. The canvas edits elements one by one,
// so a save rewrites only what changed and two devices merge per element.

import { useCallback, useMemo, useRef, useState } from 'react';
import type { Block } from '../core/model/doc';
import type { Json, JsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { BOARD_PREFIX, boardElementIds, boardFromLegacy, round1 } from '../core/model/board';
import { useApp, useWorkspace } from '../state/app';
import { Icon, TypeChip } from '../components/Icon';
import { useEditor } from './context';

type El = Record<string, unknown>;
type Elements = Record<string, El>;
/** null removes the element. */
type Write = (changes: Record<string, El | null>) => void;

const NOTE_COLORS = ['yellow', 'blue', 'green', 'purple', 'pink', 'gray'] as const;
const isObj = (v: unknown): v is El => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (e: El, k: string, d = 0): number => (typeof e[k] === 'number' ? (e[k] as number) : d);
const str = (e: El, k: string): string => (typeof e[k] === 'string' ? (e[k] as string) : '');
const plain = (runs: unknown): string =>
  Array.isArray(runs) ? runs.map((r) => (isObj(r) ? str(r, 'text') : '')).join('') : '';
const uid = (): string => Math.random().toString(36).slice(2, 10);

/** Where the line from `from` to the centre of box `e` crosses the box's border (arrow tip). */
function toBorder(from: [number, number], to: [number, number], e: El): [number, number] {
  const hw = num(e, 'w', 0) / 2 + 4;
  const hh = num(e, 'h', 0) / 2 + 4;
  const dx = from[0] - to[0];
  const dy = from[1] - to[1];
  if (dx === 0 && dy === 0) return to;
  const t = Math.min(dx !== 0 ? hw / Math.abs(dx) : Infinity, dy !== 0 ? hh / Math.abs(dy) : Infinity, 1);
  return [to[0] + dx * t, to[1] + dy * t];
}

/** The elements of a property bag (object properties or canvas_data), old shapes converted. */
export function elementsOf(bag: El): Elements {
  const hasKeys = Object.keys(bag).some((k) => k.startsWith(BOARD_PREFIX));
  const source = hasKeys ? bag : boardFromLegacy(bag);
  const out: Elements = {};
  for (const id of boardElementIds(source)) out[id] = source[BOARD_PREFIX + id] as El;
  return out;
}

function BoardCanvas({ elements, write, readOnly, markerId }: { elements: Elements; write: Write; readOnly: boolean; markerId: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const isEs = app.lang === 'es';
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [scale, setScale] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [connectFrom, setConnectFrom] = useState<string | null | 'pick'>(null);
  const [tool, setTool] = useState<'move' | 'draw' | 'erase'>('move');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [ink, setInk] = useState<number[] | null>(null);
  const [moving, setMoving] = useState<{ id: string; x: number; y: number } | null>(null);
  const drag = useRef<
    | { mode: 'pan'; sx: number; sy: number; px: number; py: number }
    | { mode: 'node'; id: string; sx: number; sy: number; nx: number; ny: number }
    | { mode: 'ink'; points: number[] }
    | { mode: 'erase' }
    | null
  >(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const ids = Object.keys(elements);
  const nextZ = useMemo(() => Math.max(-1, ...ids.map((id) => num(elements[id] as El, 'z', 0))) + 1, [elements, ids]);
  const pos = (id: string): El => {
    const e = elements[id] as El;
    return moving?.id === id ? { ...e, x: moving.x, y: moving.y } : e;
  };
  const toBoard = (clientX: number, clientY: number): [number, number] => {
    const r = stageRef.current?.getBoundingClientRect();
    return [(clientX - (r?.left ?? 0) - pan.x) / scale, (clientY - (r?.top ?? 0) - pan.y) / scale];
  };

  const add = (el: El) => {
    const id = uid();
    write({ [id]: { ...el, z: nextZ } });
    setSelected(id);
  };
  const placeAt = (): [number, number] => {
    const offset = (ids.length % 6) * 24;
    return [round1((-pan.x + 60 + offset) / scale), round1((-pan.y + 40 + offset) / scale)];
  };
  const remove = (id: string) => {
    const changes: Record<string, El | null> = { [id]: null };
    // Arrows that pointed at it go with it.
    for (const other of ids) {
      const e = elements[other] as El;
      if (e['kind'] === 'edge' && (e['from'] === id || e['to'] === id)) changes[other] = null;
    }
    write(changes);
    setSelected(null);
  };
  const patch = (id: string, fields: El) => write({ [id]: { ...(elements[id] as El), ...fields } });

  const eraseAt = (bx: number, by: number) => {
    const r = 10 / scale;
    const hits: Record<string, null> = {};
    for (const id of ids) {
      const e = elements[id] as El;
      if (e['kind'] !== 'ink' || !Array.isArray(e['points'])) continue;
      const p = e['points'] as number[];
      for (let i = 0; i + 1 < p.length; i += 3) {
        if (Math.hypot(num(e, 'x') + (p[i] ?? 0) - bx, num(e, 'y') + (p[i + 1] ?? 0) - by) < r) {
          hits[id] = null;
          break;
        }
      }
    }
    if (Object.keys(hits).length > 0) write(hits);
  };

  const onDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget && !(event.target as Element).closest('.wb-edges')) return;
    setSelected(null);
    setPickerOpen(false);
    const [bx, by] = toBoard(event.clientX, event.clientY);
    const eraser = (event.buttons & 32) !== 0 || tool === 'erase';
    const pen = event.pointerType === 'pen' || tool === 'draw';
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* a pointer the browser no longer tracks: drawing still works without capture */
    }
    if (!readOnly && eraser) {
      drag.current = { mode: 'erase' };
      eraseAt(bx, by);
    } else if (!readOnly && pen) {
      const points = [bx, by, event.pressure || 0.5];
      drag.current = { mode: 'ink', points };
      setInk(points);
    } else {
      drag.current = { mode: 'pan', sx: event.clientX, sy: event.clientY, px: pan.x, py: pan.y };
    }
  };
  const onMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (d.mode === 'pan') setPan({ x: d.px + event.clientX - d.sx, y: d.py + event.clientY - d.sy });
    else if (d.mode === 'node') setMoving({ id: d.id, x: round1(d.nx + (event.clientX - d.sx) / scale), y: round1(d.ny + (event.clientY - d.sy) / scale) });
    else if (d.mode === 'erase') eraseAt(...toBoard(event.clientX, event.clientY));
    else if (d.mode === 'ink') {
      const events = typeof event.nativeEvent.getCoalescedEvents === 'function' ? event.nativeEvent.getCoalescedEvents() : [event.nativeEvent];
      for (const e of events.length > 0 ? events : [event.nativeEvent]) {
        const [x, y] = toBoard(e.clientX, e.clientY);
        d.points.push(x, y, e.pressure || 0.5);
      }
      setInk([...d.points]);
    }
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.mode === 'node' && moving) {
      patch(moving.id, { x: moving.x, y: moving.y });
      setMoving(null);
    } else if (d?.mode === 'ink') {
      setInk(null);
      if (d.points.length >= 6) {
        let x0 = Infinity;
        let y0 = Infinity;
        for (let i = 0; i < d.points.length; i += 3) {
          x0 = Math.min(x0, d.points[i] ?? 0);
          y0 = Math.min(y0, d.points[i + 1] ?? 0);
        }
        const points: number[] = [];
        for (let i = 0; i < d.points.length; i += 3) {
          points.push(round1((d.points[i] ?? 0) - x0), round1((d.points[i + 1] ?? 0) - y0), round1(d.points[i + 2] ?? 1));
        }
        write({ [uid()]: { kind: 'ink', x: round1(x0), y: round1(y0), z: nextZ, tool: 'pen', color: 'gray', width: 2.5, points } });
      }
    }
  };

  const clickNode = (id: string) => {
    if (connectFrom === 'pick') return setConnectFrom(id);
    if (connectFrom !== null) {
      if (connectFrom !== id) {
        write({ [uid()]: { kind: 'edge', from: connectFrom, to: id, label: '', style: 'solid', directed: true, color: 'gray' } });
      }
      return setConnectFrom(null);
    }
    setSelected(id);
  };

  const pickerResults = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return ws
      .all()
      .filter((o) => o.trashed_at === '' && o.properties['is_template'] !== true)
      .filter((o) => q === '' || o.title.toLowerCase().includes(q))
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
      .slice(0, 8);
  }, [ws, pickerQuery, app.version]);

  const inkPath = (points: number[], ox: number, oy: number, width: number, color: string, key: string) => {
    const segs = [];
    for (let i = 3; i + 2 < points.length; i += 3) {
      const p = (((points[i - 1] ?? 1) + (points[i + 2] ?? 1)) / 2);
      segs.push(
        <line key={`${key}-${i}`} x1={ox + (points[i - 3] ?? 0)} y1={oy + (points[i - 2] ?? 0)} x2={ox + (points[i] ?? 0)} y2={oy + (points[i + 1] ?? 0)}
          stroke={`var(--pal-${color === 'ice' ? 'cyan' : color}-ink, currentColor)`} strokeWidth={width * (0.45 + 0.65 * p)} strokeLinecap="round" />,
      );
    }
    return segs;
  };

  const nodes = ids.filter((id) => ['object', 'note', 'text', 'frame'].includes(str(elements[id] as El, 'kind')));
  const center = (id: string): [number, number] | null => {
    if (!(id in elements)) return null;
    const e = pos(id);
    return [num(e, 'x') + num(e, 'w', 0) / 2, num(e, 'y') + num(e, 'h', 0) / 2];
  };

  const body = (
    <div className={`wb-shell${expanded ? ' is-expanded' : ''}`} contentEditable={false}>
      <div className="wb-toolbar">
        <span className="wb-brand"><Icon name="canvas" size={15} />{isEs ? 'Pizarra' : 'Whiteboard'}</span>
        {!readOnly ? (
          <>
            <button type="button" className="wb-tool" onClick={() => { const [x, y] = placeAt(); add({ kind: 'note', x, y, w: 190, h: 120, runs: [], color: 'yellow' }); }}>
              <Icon name="plus" size={13} />{isEs ? 'Nota' : 'Note'}
            </button>
            <button type="button" className={`wb-tool${pickerOpen ? ' is-active' : ''}`} onClick={() => { setPickerOpen((o) => !o); setPickerQuery(''); }}>
              <Icon name="link" size={13} />{isEs ? 'Objeto' : 'Object'}
            </button>
            <button type="button" className="wb-tool" onClick={() => { const [x, y] = placeAt(); add({ kind: 'frame', x, y, w: 420, h: 280, title: isEs ? 'Marco' : 'Frame', color: 'gray' }); }}>
              <Icon name="library" size={13} />{isEs ? 'Marco' : 'Frame'}
            </button>
            <button type="button" className={`wb-tool${connectFrom !== null ? ' is-active' : ''}`} onClick={() => setConnectFrom((c) => (c === null ? 'pick' : null))}>
              <Icon name="arrowRight" size={13} />
              {connectFrom === null ? (isEs ? 'Relacionar' : 'Relate') : connectFrom === 'pick' ? (isEs ? 'Elige origen…' : 'Pick source…') : isEs ? 'Elige destino…' : 'Pick target…'}
            </button>
            <button type="button" className={`wb-tool${tool === 'draw' ? ' is-active' : ''}`} onClick={() => setTool((t) => (t === 'draw' ? 'move' : 'draw'))}
              title={isEs ? 'El lápiz siempre dibuja; esto deja dibujar con el ratón o el dedo' : 'A pen always draws; this lets the mouse or finger draw'}>
              <Icon name="edit" size={13} />{isEs ? 'Dibujar' : 'Draw'}
            </button>
            <button type="button" className={`wb-tool${tool === 'erase' ? ' is-active' : ''}`} onClick={() => setTool((t) => (t === 'erase' ? 'move' : 'erase'))}>
              <Icon name="close" size={13} />{isEs ? 'Borrar trazos' : 'Erase ink'}
            </button>
          </>
        ) : null}
        <span className="wb-spacer" />
        <div className="wb-zoom">
          <button type="button" className="wb-icon-btn" onClick={() => setScale((s) => Math.max(0.3, +(s - 0.15).toFixed(2)))} aria-label="-">−</button>
          <button type="button" className="wb-zoom-val" onClick={() => { setScale(1); setPan({ x: 0, y: 0 }); }}>{Math.round(scale * 100)}%</button>
          <button type="button" className="wb-icon-btn" onClick={() => setScale((s) => Math.min(3, +(s + 0.15).toFixed(2)))} aria-label="+">+</button>
        </div>
        <button type="button" className="wb-tool" onClick={() => setExpanded((e) => !e)}>
          {expanded ? (isEs ? 'Cerrar' : 'Close') : isEs ? 'Expandir' : 'Expand'}
        </button>
      </div>

      {pickerOpen ? (
        <div className="wb-picker">
          <input type="search" className="wb-picker-input" value={pickerQuery} onChange={(e) => setPickerQuery(e.target.value)}
            placeholder={isEs ? 'Buscar objeto para la pizarra…' : 'Search an object for the board…'} autoFocus />
          <div className="wb-picker-list">
            {pickerResults.map((obj) => (
              <button key={obj.id} type="button" className="wb-picker-row"
                onClick={() => { const [x, y] = placeAt(); add({ kind: 'object', x, y, w: 240, h: 96, object_id: obj.id, view: 'card' }); setPickerOpen(false); }}>
                <TypeChip typeId={obj.type_id} size={16} />
                <span className="wb-picker-title">{obj.title || app.t.editor.untitled}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div ref={stageRef} className={`wb-stage is-tool-${tool}`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        style={{ touchAction: 'none' }}
        onWheel={(e) => {
          if (!e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          setScale((s) => Math.min(3, Math.max(0.3, +(s * (e.deltaY < 0 ? 1.08 : 0.92)).toFixed(2))));
        }}>
        <div className="wb-viewport" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}>
          {nodes.map((id) => {
            const e = pos(id);
            const kind = str(e, 'kind');
            const isSel = selected === id || connectFrom === id;
            const live = kind === 'object' ? ws.get(str(e, 'object_id')) : undefined;
            return (
              <div key={id} className={`wb-node is-${kind === 'text' ? 'note' : kind} is-color-${str(e, 'color') || 'default'}${isSel ? ' is-selected' : ''}`}
                style={{ left: num(e, 'x'), top: num(e, 'y'), width: num(e, 'w', 200), minHeight: num(e, 'h', 100), zIndex: num(e, 'z') + 1 }}
                onPointerDown={(ev) => {
                  if ((ev.target as HTMLElement).closest('textarea, input, button')) return;
                  ev.stopPropagation();
                  clickNode(id);
                  if (readOnly || connectFrom !== null) return;
                  drag.current = { mode: 'node', id, sx: ev.clientX, sy: ev.clientY, nx: num(e, 'x'), ny: num(e, 'y') };
                  stageRef.current?.setPointerCapture(ev.pointerId);
                }}>
                <div className="wb-node-head">
                  {live ? <TypeChip typeId={live.type_id} size={16} /> : <span className="wb-node-kind">{kind === 'frame' ? (isEs ? 'Marco' : 'Frame') : isEs ? 'Nota' : 'Note'}</span>}
                  <span className="wb-spacer" />
                  {live ? (
                    <button type="button" className="wb-node-btn" title={isEs ? 'Abrir objeto' : 'Open object'}
                      onClick={(ev) => { ev.stopPropagation(); setExpanded(false); app.openObject(live.id, ev.shiftKey); }}>↗</button>
                  ) : null}
                  {!readOnly && isSel ? (
                    <>
                      {kind === 'note' || kind === 'frame' ? (
                        <div className="wb-swatches">
                          {NOTE_COLORS.map((c) => (
                            <button key={c} type="button" className={`wb-swatch is-color-${c}${str(e, 'color') === c ? ' is-active' : ''}`}
                              onClick={(ev) => { ev.stopPropagation(); patch(id, { color: c }); }} aria-label={c} />
                          ))}
                        </div>
                      ) : null}
                      <button type="button" className="wb-node-btn is-danger" onClick={(ev) => { ev.stopPropagation(); remove(id); }} aria-label="Delete">×</button>
                    </>
                  ) : null}
                </div>
                {kind === 'object' ? (
                  <div className="wb-obj-body"><div className="wb-obj-title">{live?.title || app.t.editor.untitled}</div></div>
                ) : kind === 'frame' ? (
                  <input className="wb-node-text" value={str(e, 'title')} readOnly={readOnly} onChange={(ev) => patch(id, { title: ev.target.value })} />
                ) : (
                  <textarea className="wb-node-text" value={plain(e['runs'])} readOnly={readOnly} rows={3}
                    placeholder={isEs ? 'Escribe una idea…' : 'Write an idea…'}
                    onChange={(ev) => patch(id, { runs: ev.target.value === '' ? [] : [{ text: ev.target.value }] })} />
                )}
              </div>
            );
          })}
          <svg className="wb-edges" width="4000" height="4000" viewBox="-2000 -2000 4000 4000" style={{ zIndex: 0 }}>
            <defs>
              <marker id={`wb-arrow-${markerId}`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
              </marker>
            </defs>
            {ids.map((id) => {
              const e = elements[id] as El;
              if (e['kind'] !== 'edge') return null;
              const a = center(str(e, 'from'));
              const c = center(str(e, 'to'));
              if (!a || !c) return null;
              const b = toBorder(a, c, pos(str(e, 'to')));
              const label = str(e, 'label');
              return (
                <g key={id} className={`wb-edge${selected === id ? ' is-selected' : ''}`} onPointerDown={(ev) => { ev.stopPropagation(); setSelected(id); }} onMouseDown={(ev) => ev.preventDefault()}>
                  <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth="2" strokeDasharray={str(e, 'style') === 'dashed' ? '6 5' : undefined}
                    markerEnd={e['directed'] === false ? undefined : `url(#wb-arrow-${markerId})`} />
                  <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth="14" stroke="transparent" />
                  {label !== '' ? <text x={(a[0] + b[0]) / 2} y={(a[1] + b[1]) / 2 - 6} textAnchor="middle" className="wb-edge-label">{label}</text> : null}
                </g>
              );
            })}
          </svg>
          {/* Ink on top of cards: a sketch over the board. */}
          <svg className="wb-edges wb-ink" width="4000" height="4000" viewBox="-2000 -2000 4000 4000" style={{ zIndex: nextZ + 1, pointerEvents: 'none' }}>
            {ids.map((id) => {
              const e = elements[id] as El;
              if (e['kind'] !== 'ink' || !Array.isArray(e['points'])) return null;
              return <g key={id}>{inkPath(e['points'] as number[], num(e, 'x'), num(e, 'y'), num(e, 'width', 2.5), str(e, 'color') || 'gray', id)}</g>;
            })}
            {ink ? <g>{inkPath(ink, 0, 0, 2.5, 'gray', 'live')}</g> : null}
          </svg>
        </div>
        {selected && (elements[selected] as El | undefined)?.['kind'] === 'edge' && !readOnly ? (
          <div className="wb-edge-editor">
            <input value={str(elements[selected] as El, 'label')} placeholder={isEs ? 'Relación (p. ej. «se fusiona en»)' : 'Relation (e.g. "fuses into")'}
              onChange={(ev) => patch(selected, { label: ev.target.value })} autoFocus />
            <button type="button" className="wb-node-btn is-danger" onClick={() => remove(selected)}>×</button>
          </div>
        ) : null}
        {ids.length === 0 ? (
          <div className="wb-empty">
            {isEs ? 'Pizarra vacía · Añade notas u objetos, relaciónalos o dibuja con el lápiz' : 'Empty board · Add notes or objects, relate them or draw with a pen'}
          </div>
        ) : null}
      </div>
    </div>
  );
  return expanded ? <div className="wb-backdrop" onClick={(e) => e.target === e.currentTarget && setExpanded(false)}>{body}</div> : body;
}

/** A whiteboard object: elements are its `wb:` properties; an old canvas block migrates once. */
export function BoardView({ object, readOnly }: { object: WireObject; readOnly: boolean }) {
  const ws = useWorkspace();
  const props = object.properties as El;
  const legacy = useMemo(() => {
    const blocks = Array.isArray(props['blocks']) ? (props['blocks'] as El[]) : [];
    return blocks.find((b) => b['type'] === 'canvas' && isObj(b['canvas_data']));
  }, [props]);
  const hasKeys = Object.keys(props).some((k) => k.startsWith(BOARD_PREFIX));
  const elements = useMemo(() => elementsOf(hasKeys || !legacy ? props : (legacy['canvas_data'] as El)), [props, hasKeys, legacy]);

  const write = useCallback<Write>(
    (changes) => {
      void ws.patch(object.id, (draft) => {
        const next: JsonObject = { ...draft.properties };
        if (!hasKeys && legacy) {
          // First edit of an old board: its elements move to wb: keys and the canvas block goes.
          for (const [id, el] of Object.entries(elements)) next[BOARD_PREFIX + id] = el as unknown as Json;
          next['blocks'] = (Array.isArray(next['blocks']) ? (next['blocks'] as El[]) : []).filter((b) => b['type'] !== 'canvas') as unknown as Json;
        }
        for (const [id, el] of Object.entries(changes)) {
          if (el === null) delete next[BOARD_PREFIX + id];
          else next[BOARD_PREFIX + id] = el as unknown as Json;
        }
        draft.properties = next;
      });
    },
    [ws, object.id, hasKeys, legacy, elements],
  );
  return <BoardCanvas elements={elements} write={write} readOnly={readOnly} markerId={object.id} />;
}

/** A Drawing block inside a note: the same elements in its `canvas_data`. */
export function WhiteboardCanvas({ block }: { block: Block }) {
  const api = useEditor();
  const blockId = typeof block.id === 'string' ? block.id : '';
  const data = isObj(block['canvas_data']) ? (block['canvas_data'] as El) : {};
  const elements = useMemo(() => elementsOf(data), [data]);
  const write = useCallback<Write>(
    (changes) => {
      if (api.readOnly || !blockId) return;
      const next: El = {};
      for (const [id, el] of Object.entries(elements)) next[BOARD_PREFIX + id] = el;
      for (const [id, el] of Object.entries(changes)) {
        if (el === null) delete next[BOARD_PREFIX + id];
        else next[BOARD_PREFIX + id] = el;
      }
      api.editFields(blockId, { canvas_data: next as unknown as Json });
    },
    [api, blockId, elements],
  );
  return <BoardCanvas elements={elements} write={write} readOnly={api.readOnly} markerId={blockId} />;
}
