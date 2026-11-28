// Graph of knowledge (screen 05): a deterministic force layout drawn on Canvas 2D. Nodes are
// objects, edges are `links ∪ property_links`. Wheel zooms, dragging pans, hovering labels and
// clicking opens the object. Colours come from tokens.css, never from a literal.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty, Orb, Pill } from '../components/Primitives';
import { paletteName } from '../core/model/typedef';
import type { WireObject } from '../core/model/wireobject';
import './views.css';

interface GNode {
  id: string;
  title: string;
  typeId: string;
  x: number;
  y: number;
}

interface GEdge {
  a: number;
  b: number;
}

interface ViewState {
  scale: number;
  tx: number;
  ty: number;
}

const MAX_NODES = 220;

export function GraphView() {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const shell = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<ViewState>({ scale: 1, tx: 0, ty: 0 });
  const [types, setTypes] = useState<Set<string>>(new Set());
  const [hovered, setHovered] = useState<string | null>(null);

  const signature = useMemo(() => {
    const parts: string[] = [];
    for (const object of ws.all()) {
      if (object.trashed_at !== '' || object.properties['is_template'] === true) continue;
      parts.push(`${object.id}:${object.type_id}:${object.links.length}:${object.property_links.length}`);
    }
    parts.sort();
    return parts.join('|');
  }, [ws, app.version]);

  const graph = useMemo(() => buildGraph(ws.all(), MAX_NODES), [ws, signature]);

  const typeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of graph.nodes) counts.set(node.typeId, (counts.get(node.typeId) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [graph]);

  const visible = useMemo(
    () => graph.nodes.map((node) => types.size === 0 || types.has(node.typeId)),
    [graph, types],
  );

  useEffect(() => {
    const element = shell.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setSize({ width: element.clientWidth, height: element.clientHeight });
    });
    observer.observe(element);
    setSize({ width: element.clientWidth, height: element.clientHeight });
    return () => observer.disconnect();
  }, []);

  const screenOf = useCallback(
    (node: GNode) => {
      const base = Math.min(size.width, size.height) * 0.86;
      return {
        x: size.width / 2 + (node.x - 0.5) * base * view.scale + view.tx,
        y: size.height / 2 + (node.y - 0.5) * base * view.scale + view.ty,
      };
    },
    [size, view],
  );

  const nodeAt = useCallback(
    (px: number, py: number): GNode | null => {
      let best: GNode | null = null;
      let bestDistance = 16 * 16;
      graph.nodes.forEach((node, index) => {
        if (!visible[index]) return;
        const point = screenOf(node);
        const dx = point.x - px;
        const dy = point.y - py;
        const distance = dx * dx + dy * dy;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = node;
        }
      });
      return best;
    },
    [graph.nodes, visible, screenOf],
  );

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const ratio = window.devicePixelRatio || 1;
    element.width = Math.max(1, Math.round(size.width * ratio));
    element.height = Math.max(1, Math.round(size.height * ratio));
    const ctx = element.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);
    const styles = getComputedStyle(element);
    const edgeColor = styles.getPropertyValue('--border-strong').trim();
    const inkColor = styles.getPropertyValue('--ink-primary').trim();

    ctx.lineWidth = 1;
    ctx.strokeStyle = edgeColor;
    for (const edge of graph.edges) {
      if (!visible[edge.a] || !visible[edge.b]) continue;
      const a = graph.nodes[edge.a];
      const b = graph.nodes[edge.b];
      if (!a || !b) continue;
      const from = screenOf(a);
      const to = screenOf(b);
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }

    graph.nodes.forEach((node, index) => {
      if (!visible[index]) return;
      const point = screenOf(node);
      const colour = styles.getPropertyValue(`--pal-${paletteName(NODE_PALETTE[node.typeId] ?? 'gray')}-ink`).trim();
      const radius = node.id === hovered ? 9 : 5.5;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.fill();
      if (node.id === hovered) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = inkColor;
        ctx.stroke();
      }
    });

  }, [graph, visible, screenOf, hovered, size, app.theme]);


  // Native wheel listener: React's onWheel is passive and cannot preventDefault.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      setView((current) => {
        const nextScale = Math.min(4, Math.max(0.35, current.scale * Math.exp(-event.deltaY * 0.0015)));
        const factor = nextScale / current.scale;
        return {
          scale: nextScale,
          tx: px - (px - current.tx) * factor,
          ty: py - (py - current.ty) * factor,
        };
      });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    drag.current = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      tx: view.tx,
      ty: view.ty,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const current = drag.current;
    if (current) {
      const dx = px - current.x;
      const dy = py - current.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) current.moved = true;
      setView((state) => ({ ...state, tx: current.tx + dx, ty: current.ty + dy }));
      return;
    }
    const node = nodeAt(px, py);
    const id = node?.id ?? null;
    setHovered((previous) => (previous === id ? previous : id));
  };

  const onPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const current = drag.current;
    drag.current = null;
    if (!current || current.moved) return;
    const node = nodeAt(event.clientX - rect.left, event.clientY - rect.top);
    if (node) app.openObject(node.id);
  };

  const reset = () => {
    setView({ scale: 1, tx: 0, ty: 0 });
    setTypes(new Set());
  };

  const toggleType = (typeId: string) => {
    setTypes((current) => {
      const next = new Set(current);
      if (next.has(typeId)) next.delete(typeId);
      else next.add(typeId);
      return next;
    });
  };

  const shown = visible.filter(Boolean).length;

  return (
    <div className="page graph-page">
      <header className="page-head">
        <span className="type-orb">
          <Orb kind="note" size={40} />
        </span>
        <div className="titles">
          <h1>{t.graph.title}</h1>
          <span className="sub">
            {types.size === 0
              ? t.graph.nodes(graph.nodes.length)
              : `${t.graph.nodes(graph.nodes.length)} · ${shown}`}
          </span>
        </div>
        <div className="tools">
          <button type="button" className="button" data-variant="ghost" onClick={reset}>
            {t.graph.reset}
          </button>
        </div>
      </header>

      <div className="toolbar graph-filters" role="group" aria-label={t.graph.filter}>
        {typeCounts.map(([typeId, count]) => (
          <Pill
            key={typeId}
            as="button"
            active={types.has(typeId)}
            onClick={() => toggleType(typeId)}
            aria-pressed={types.has(typeId)}
          >
            <span
              className="graph-dot"
              style={{ background: `var(--pal-${paletteName(NODE_PALETTE[typeId] ?? 'gray')}-ink)` }}
              aria-hidden="true"
            />
            {ws.typeLabel(typeId, lang)}
            <span className="mono">{count}</span>
          </Pill>
        ))}
      </div>

      <div className="graph-shell" ref={shell}>
        <canvas
          ref={canvas}
          className="graph-canvas"
          style={{ cursor: hovered ? 'pointer' : 'grab' }}
          role="img"
          tabIndex={0}
          aria-label={`${t.graph.title} · ${t.graph.nodes(shown)}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={() => setHovered(null)}
          onPointerCancel={() => {
            drag.current = null;
          }}
        />
        {hovered ? (
          <div className="graph-hint mono">
            {ws.get(hovered)?.title || t.editor.untitled} · {ws.typeLabel(ws.get(hovered)?.type_id ?? 'note', lang)}
          </div>
        ) : null}
        {graph.nodes.length === 0 ? (
          <div className="graph-empty">
            <Empty title={t.views.empty} hint={t.views.emptyHint} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

const NODE_PALETTE: Record<string, string> = {
  journal: 'teal',
  project: 'orange',
  book: 'purple',
  audio: 'pink',
  person: 'orange',
  web: 'cyan',
  note: 'gray',
  task: 'orange',
  habit: 'green',
  image: 'purple',
  pdf: 'red',
  set: 'yellow',
  tag: 'yellow',
  canvas: 'gray',
  collection: 'blue',
  whiteboard: 'gray',
};

function buildGraph(objects: WireObject[], limit: number): { nodes: GNode[]; edges: GEdge[] } {
  const alive = objects
    .filter((object) => object.trashed_at === '' && object.properties['is_template'] !== true)
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .slice(0, limit);

  const index = new Map(alive.map((object, position) => [object.id, position]));
  const nodes: GNode[] = alive.map((object) => {
    const angle = hash01(object.id) * Math.PI * 2;
    const radius = 0.12 + hash01(`${object.id}:r`) * 0.3;
    return {
      id: object.id,
      title: object.title,
      typeId: object.type_id,
      x: 0.5 + Math.cos(angle) * radius,
      y: 0.5 + Math.sin(angle) * radius,
    };
  });

  const edges: GEdge[] = [];
  const seen = new Set<string>();
  alive.forEach((object, position) => {
    const targets = new Set<string>([...object.links, ...object.property_links]);
    for (const target of targets) {
      const b = index.get(target);
      if (b === undefined || b === position) continue;
      const key = position < b ? `${position}:${b}` : `${b}:${position}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ a: position, b });
    }
  });

  const count = nodes.length;
  const iterations = count > 120 ? 50 : 80;
  for (let step = 0; step < iterations; step += 1) {
    for (let i = 0; i < count; i += 1) {
      const a = nodes[i]!;
      for (let j = i + 1; j < count; j += 1) {
        const b = nodes[j]!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let distance = Math.sqrt(dx * dx + dy * dy);
        if (distance < 1e-4) {
          dx = 0.0001 + i * 1e-6;
          dy = 0.0001 + j * 1e-6;
          distance = Math.sqrt(dx * dx + dy * dy);
        }
        const force = 0.00035 / (distance * distance);
        const fx = (dx / distance) * force;
        const fy = (dy / distance) * force;
        a.x -= fx;
        a.y -= fy;
        b.x += fx;
        b.y += fy;
      }
    }
    for (const edge of edges) {
      const a = nodes[edge.a]!;
      const b = nodes[edge.b]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.sqrt(dx * dx + dy * dy) || 1e-4;
      const force = (distance - 0.16) * 0.03;
      const fx = (dx / distance) * force;
      const fy = (dy / distance) * force;
      a.x += fx;
      a.y += fy;
      b.x -= fx;
      b.y -= fy;
    }
    for (const node of nodes) {
      node.x += (0.5 - node.x) * 0.008;
      node.y += (0.5 - node.y) * 0.008;
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    minX = Math.min(minX, node.x);
    maxX = Math.max(maxX, node.x);
    minY = Math.min(minY, node.y);
    maxY = Math.max(maxY, node.y);
  }
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;
  for (const node of nodes) {
    node.x = 0.06 + ((node.x - minX) / spanX) * 0.88;
    node.y = 0.06 + ((node.y - minY) / spanY) * 0.88;
  }
  if (nodes.length === 1) {
    nodes[0]!.x = 0.5;
    nodes[0]!.y = 0.5;
  }

  return { nodes, edges };
}

function hash01(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
}

