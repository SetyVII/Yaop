// Interactive Whiteboard (canvas block, Capacities Release 72 parity).
// Stores nodes (sticky notes, live YAOP object cards, frames) and directed edges inside
// `block.canvas_data`, which syncs E2EE across devices via the existing `spec/text.md` contract.

import { useCallback, useMemo, useRef, useState } from 'react';
import type { Block } from '../core/model/doc';
import type { JsonObject } from '../core/model/wire';
import { Icon, TypeChip } from '../components/Icon';
import { useApp, useWorkspace } from '../state/app';
import { useEditor } from './context';

type NodeKind = 'note' | 'object' | 'frame';
type NodeColor = 'default' | 'amber' | 'blue' | 'green' | 'purple' | 'rose';

interface WbNode {
  id: string;
  kind: NodeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  objectId?: string;
  color?: NodeColor;
}

interface WbEdge {
  id: string;
  from: string;
  to: string;
}

interface WbData {
  id: string;
  nodes: WbNode[];
  edges: WbEdge[];
}

const COLORS: NodeColor[] = ['default', 'amber', 'blue', 'green', 'purple', 'rose'];

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function parseCanvasData(block: Block): WbData {
  const raw = block['canvas_data'];
  const fallbackId = typeof block.id === 'string' ? block.id : uid('wb');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { id: fallbackId, nodes: [], edges: [] };
  }
  const obj = raw as Record<string, unknown>;
  const nodes: WbNode[] = Array.isArray(obj['nodes'])
    ? obj['nodes']
        .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === 'object'))
        .map((n) => ({
          id: typeof n['id'] === 'string' ? n['id'] : uid('n'),
          kind: n['kind'] === 'object' || n['kind'] === 'frame' ? n['kind'] : 'note',
          x: typeof n['x'] === 'number' ? n['x'] : 40,
          y: typeof n['y'] === 'number' ? n['y'] : 40,
          w: typeof n['w'] === 'number' ? n['w'] : 200,
          h: typeof n['h'] === 'number' ? n['h'] : 110,
          text: typeof n['text'] === 'string' ? n['text'] : undefined,
          objectId: typeof n['objectId'] === 'string' ? n['objectId'] : undefined,
          color: COLORS.includes(n['color'] as NodeColor) ? (n['color'] as NodeColor) : 'default',
        }))
    : [];
  const edges: WbEdge[] = Array.isArray(obj['edges'])
    ? obj['edges']
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
        .map((e) => ({
          id: typeof e['id'] === 'string' ? e['id'] : uid('e'),
          from: typeof e['from'] === 'string' ? e['from'] : '',
          to: typeof e['to'] === 'string' ? e['to'] : '',
        }))
        .filter((e) => e.from !== '' && e.to !== '')
    : [];
  return {
    id: typeof obj['id'] === 'string' ? obj['id'] : fallbackId,
    nodes,
    edges,
  };
}

function toJson(data: WbData): JsonObject {
  return {
    id: data.id,
    nodes: data.nodes.map((n) => {
      const out: JsonObject = {
        id: n.id,
        kind: n.kind,
        x: Math.round(n.x),
        y: Math.round(n.y),
        w: Math.round(n.w),
        h: Math.round(n.h),
      };
      if (n.text !== undefined) out['text'] = n.text;
      if (n.objectId !== undefined) out['objectId'] = n.objectId;
      if (n.color && n.color !== 'default') out['color'] = n.color;
      return out;
    }),
    edges: data.edges.map((e) => ({ id: e.id, from: e.from, to: e.to })),
  };
}

export function WhiteboardCanvas({ block }: { block: Block }) {
  const api = useEditor();
  const app = useApp();
  const ws = useWorkspace();
  const blockId = typeof block.id === 'string' ? block.id : '';
  const data = useMemo(() => parseCanvasData(block), [block]);

  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [scale, setScale] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [connectMode, setConnectMode] = useState(false);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [expanded, setExpanded] = useState(false);

  const dragRef = useRef<
    | { mode: 'pan'; sx: number; sy: number; px: number; py: number }
    | { mode: 'node'; id: string; sx: number; sy: number; nx: number; ny: number }
    | null
  >(null);

  const commit = useCallback(
    (next: WbData) => {
      if (api.readOnly || !blockId) return;
      api.editFields(blockId, { canvas_data: toJson(next) });
    },
    [api, blockId],
  );

  const addNode = (kind: NodeKind, extra?: Partial<WbNode>) => {
    const offset = (data.nodes.length % 6) * 28;
    const node: WbNode = {
      id: uid('n'),
      kind,
      x: Math.round((-pan.x + 60 + offset) / scale),
      y: Math.round((-pan.y + 40 + offset) / scale),
      w: kind === 'frame' ? 320 : kind === 'object' ? 220 : 200,
      h: kind === 'frame' ? 220 : kind === 'object' ? 96 : 112,
      text: kind === 'frame' ? (app.lang === 'es' ? 'Marco' : 'Frame') : '',
      color: kind === 'note' ? 'amber' : 'default',
      ...extra,
    };
    commit({ ...data, nodes: [...data.nodes, node] });
    setSelectedId(node.id);
  };

  const updateNode = (id: string, patch: Partial<WbNode>) => {
    commit({
      ...data,
      nodes: data.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
    });
  };

  const removeNode = (id: string) => {
    commit({
      ...data,
      nodes: data.nodes.filter((n) => n.id !== id),
      edges: data.edges.filter((e) => e.from !== id && e.to !== id),
    });
    if (selectedId === id) setSelectedId(null);
  };

  const removeEdge = (id: string) => {
    commit({ ...data, edges: data.edges.filter((e) => e.id !== id) });
  };

  const handleNodeClick = (id: string) => {
    if (connectMode) {
      if (!connectFrom) {
        setConnectFrom(id);
      } else if (connectFrom === id) {
        setConnectFrom(null);
      } else {
        const exists = data.edges.some((e) => e.from === connectFrom && e.to === id);
        if (!exists) {
          commit({ ...data, edges: [...data.edges, { id: uid('e'), from: connectFrom, to: id }] });
        }
        setConnectFrom(null);
        setConnectMode(false);
      }
      return;
    }
    setSelectedId(id);
  };

  const onStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    setSelectedId(null);
    setPickerOpen(false);
    dragRef.current = {
      mode: 'pan',
      sx: event.clientX,
      sy: event.clientY,
      px: pan.x,
      py: pan.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onStagePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.mode === 'pan') {
      setPan({ x: drag.px + (event.clientX - drag.sx), y: drag.py + (event.clientY - drag.sy) });
    } else if (drag.mode === 'node') {
      const dx = (event.clientX - drag.sx) / scale;
      const dy = (event.clientY - drag.sy) / scale;
      updateNode(drag.id, { x: drag.nx + dx, y: drag.ny + dy });
    }
  };

  const onStagePointerUp = () => {
    dragRef.current = null;
  };

  const pickerResults = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return ws
      .all()
      .filter((o) => o.trashed_at === '' && o.properties['is_template'] !== true)
      .filter((o) => q === '' || o.title.toLowerCase().includes(q) || o.type_id.toLowerCase().includes(q))
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
      .slice(0, 8);
  }, [ws, pickerQuery, app.version]);

  const nodeMap = useMemo(() => new Map(data.nodes.map((n) => [n.id, n])), [data.nodes]);
  const frames = data.nodes.filter((n) => n.kind === 'frame');
  const cards = data.nodes.filter((n) => n.kind !== 'frame');
  const isEs = app.lang === 'es';

  const body = (
    <div className={`wb-shell${expanded ? ' is-expanded' : ''}`} contentEditable={false}>
      <div className="wb-toolbar">
        <span className="wb-brand">
          <Icon name="canvas" size={15} />
          {isEs ? 'Pizarra' : 'Whiteboard'}
        </span>
        {!api.readOnly ? (
          <>
            <button type="button" className="wb-tool" onClick={() => addNode('note')}>
              <Icon name="plus" size={13} />
              {isEs ? 'Nota' : 'Note'}
            </button>
            <button
              type="button"
              className={`wb-tool${pickerOpen ? ' is-active' : ''}`}
              onClick={() => {
                setPickerOpen((o) => !o);
                setPickerQuery('');
              }}
            >
              <Icon name="link" size={13} />
              {isEs ? 'Objeto' : 'Object'}
            </button>
            <button type="button" className="wb-tool" onClick={() => addNode('frame')}>
              <Icon name="library" size={13} />
              {isEs ? 'Marco' : 'Frame'}
            </button>
            <button
              type="button"
              className={`wb-tool${connectMode ? ' is-active' : ''}`}
              onClick={() => {
                setConnectMode((m) => !m);
                setConnectFrom(null);
              }}
              title={isEs ? 'Haz clic en dos nodos para conectarlos' : 'Click two nodes to connect them'}
            >
              <Icon name="arrowRight" size={13} />
              {connectMode
                ? connectFrom
                  ? isEs
                    ? 'Elige destino…'
                    : 'Pick target…'
                  : isEs
                    ? 'Elige origen…'
                    : 'Pick source…'
                : isEs
                  ? 'Conectar'
                  : 'Connect'}
            </button>
          </>
        ) : null}
        <span className="wb-spacer" />
        <div className="wb-zoom">
          <button type="button" className="wb-icon-btn" onClick={() => setScale((s) => Math.max(0.45, +(s - 0.15).toFixed(2)))} aria-label="-">
            −
          </button>
          <button type="button" className="wb-zoom-val" onClick={() => { setScale(1); setPan({ x: 0, y: 0 }); }}>
            {Math.round(scale * 100)}%
          </button>
          <button type="button" className="wb-icon-btn" onClick={() => setScale((s) => Math.min(2, +(s + 0.15).toFixed(2)))} aria-label="+">
            +
          </button>
        </div>
        <button
          type="button"
          className="wb-tool"
          onClick={() => setExpanded((e) => !e)}
          title={expanded ? (isEs ? 'Salir de pantalla completa' : 'Exit fullscreen') : isEs ? 'Expandir pizarra' : 'Expand whiteboard'}
        >
          {expanded ? (isEs ? 'Cerrar' : 'Close') : isEs ? 'Expandir' : 'Expand'}
        </button>
      </div>

      {pickerOpen ? (
        <div className="wb-picker">
          <input
            type="search"
            className="wb-picker-input"
            value={pickerQuery}
            onChange={(e) => setPickerQuery(e.target.value)}
            placeholder={isEs ? 'Buscar objeto para añadir a la pizarra…' : 'Search object to place on whiteboard…'}
            autoFocus
          />
          <div className="wb-picker-list">
            {pickerResults.map((obj) => (
              <button
                key={obj.id}
                type="button"
                className="wb-picker-row"
                onClick={() => {
                  addNode('object', { objectId: obj.id, text: obj.title });
                  setPickerOpen(false);
                }}
              >
                <TypeChip typeId={obj.type_id} size={16} />
                <span className="wb-picker-title">{obj.title || app.t.editor.untitled}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div
        className="wb-stage"
        onPointerDown={onStagePointerDown}
        onPointerMove={onStagePointerMove}
        onPointerUp={onStagePointerUp}
        onWheel={(e) => {
          if (!e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          setScale((s) => Math.min(2, Math.max(0.45, +(s * (e.deltaY < 0 ? 1.08 : 0.92)).toFixed(2))));
        }}
      >
        <div
          className="wb-viewport"
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}
        >
          {/* Directed edges */}
          <svg className="wb-edges" width="4000" height="4000" viewBox="-2000 -2000 4000 4000">
            <defs>
              <marker id={`wb-arrow-${blockId}`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
              </marker>
            </defs>
            {data.edges.map((edge) => {
              const a = nodeMap.get(edge.from);
              const b = nodeMap.get(edge.to);
              if (!a || !b) return null;
              const x1 = a.x + a.w / 2;
              const y1 = a.y + a.h / 2;
              const x2 = b.x + b.w / 2;
              const y2 = b.y + b.h / 2;
              return (
                <g key={edge.id} className="wb-edge" onClick={() => !api.readOnly && removeEdge(edge.id)}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth="2" markerEnd={`url(#wb-arrow-${blockId})`} />
                  <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth="12" stroke="transparent" />
                </g>
              );
            })}
          </svg>

          {/* Frames rendered behind cards */}
          {[...frames, ...cards].map((node) => {
            const isSelected = selectedId === node.id || connectFrom === node.id;
            const liveObj = node.kind === 'object' && node.objectId ? ws.get(node.objectId) : undefined;
            return (
              <div
                key={node.id}
                className={`wb-node is-${node.kind} is-color-${node.color ?? 'default'}${isSelected ? ' is-selected' : ''}`}
                style={{ left: node.x, top: node.y, width: node.w, minHeight: node.h }}
                onPointerDown={(e) => {
                  const target = e.target as HTMLElement;
                  if (target.closest('textarea, input, button')) return;
                  e.stopPropagation();
                  handleNodeClick(node.id);
                  if (api.readOnly || connectMode) return;
                  dragRef.current = {
                    mode: 'node',
                    id: node.id,
                    sx: e.clientX,
                    sy: e.clientY,
                    nx: node.x,
                    ny: node.y,
                  };
                  (e.currentTarget.closest('.wb-stage') as HTMLElement | null)?.setPointerCapture(e.pointerId);
                }}
              >
                <div className="wb-node-head">
                  {node.kind === 'object' && liveObj ? (
                    <TypeChip typeId={liveObj.type_id} size={16} />
                  ) : (
                    <span className="wb-node-kind">
                      {node.kind === 'frame' ? (isEs ? 'Marco' : 'Frame') : isEs ? 'Nota' : 'Note'}
                    </span>
                  )}
                  <span className="wb-spacer" />
                  {node.kind === 'object' && node.objectId ? (
                    <button
                      type="button"
                      className="wb-node-btn"
                      title={isEs ? 'Abrir objeto' : 'Open object'}
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpanded(false);
                        app.openObject(node.objectId!, e.shiftKey);
                      }}
                    >
                      ↗
                    </button>
                  ) : null}
                  {!api.readOnly && isSelected ? (
                    <>
                      <div className="wb-swatches">
                        {COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            className={`wb-swatch is-color-${c}${node.color === c ? ' is-active' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              updateNode(node.id, { color: c });
                            }}
                            aria-label={c}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        className="wb-node-btn is-danger"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeNode(node.id);
                        }}
                        aria-label="Delete"
                      >
                        ×
                      </button>
                    </>
                  ) : null}
                </div>

                {node.kind === 'object' ? (
                  <div className="wb-obj-body">
                    <div className="wb-obj-title">
                      {liveObj?.title || node.text || app.t.editor.untitled}
                    </div>
                    {liveObj && Array.isArray(liveObj.properties['tags']) && liveObj.properties['tags'].length > 0 ? (
                      <div className="wb-obj-tags">
                        {liveObj.properties['tags']
                          .filter((t): t is string => typeof t === 'string')
                          .slice(0, 3)
                          .map((tag) => (
                            <span key={tag} className="wb-obj-tag">#{tag}</span>
                          ))}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <textarea
                    className="wb-node-text"
                    value={node.text ?? ''}
                    readOnly={api.readOnly}
                    placeholder={node.kind === 'frame' ? (isEs ? 'Título del marco…' : 'Frame label…') : isEs ? 'Escribe una idea…' : 'Write an idea…'}
                    onChange={(e) => updateNode(node.id, { text: e.target.value })}
                    rows={node.kind === 'frame' ? 1 : 3}
                  />
                )}
              </div>
            );
          })}
        </div>

        {data.nodes.length === 0 ? (
          <div className="wb-empty">
            {isEs
              ? 'Pizarra vacía · Usa «+ Nota» o «+ Objeto» para organizar tus ideas visualmente'
              : 'Empty whiteboard · Use "+ Note" or "+ Object" to lay out your ideas visually'}
          </div>
        ) : null}
      </div>
    </div>
  );

  if (expanded) {
    return (
      <div className="wb-backdrop" onClick={(e) => e.target === e.currentTarget && setExpanded(false)}>
        {body}
      </div>
    );
  }
  return body;
}
