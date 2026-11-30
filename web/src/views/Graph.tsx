// Graph of knowledge (screen 05): a deterministic force layout drawn on Canvas 2D. Nodes are
// objects, edges are `links ∪ property_links`. Wheel zooms, dragging pans, hovering labels and
// clicking opens the object. Colours come from tokens.css, never from a literal.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Empty } from '../components/Primitives';
import { Icon, TypeChip, typeIconName } from '../components/Icon';
import { paletteName } from '../core/model/typedef';
import type { WireObject } from '../core/model/wireobject';
import { objectTitle, type Lang } from '../i18n';
import './views.css';

interface GNode {
  id: string;
  title: string;
  typeId: string;
  createdAt: string;
  tags: string[];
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
  const [topicQuery, setTopicQuery] = useState('');
  const [timelinePct, setTimelinePct] = useState(100);
  const [playing, setPlaying] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // Entrance: nodes grow out of the centre once per graph (0 → 1 over 650 ms).
  const [appear, setAppear] = useState(0);

  const signature = useMemo(() => {
    const parts: string[] = [];
    for (const object of ws.all()) {
      if (object.trashed_at !== '' || object.properties['is_template'] === true) continue;
      parts.push(`${object.id}:${object.type_id}:${object.links.length}:${object.property_links.length}`);
    }
    parts.sort();
    return parts.join('|');
  }, [ws, app.version]);

  const graph = useMemo(() => buildGraph(ws.all(), MAX_NODES, app.lang), [ws, signature, app.lang]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setAppear(1);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / 650));
      setAppear(1 - Math.pow(1 - progress, 3));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [graph]);

  const degree = useMemo(() => {
    const counts = new Map<string, number>();
    for (const edge of graph.edges) {
      const a = graph.nodes[edge.a]?.id;
      const b = graph.nodes[edge.b]?.id;
      if (a) counts.set(a, (counts.get(a) ?? 0) + 1);
      if (b) counts.set(b, (counts.get(b) ?? 0) + 1);
    }
    return counts;
  }, [graph]);

  const typeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of graph.nodes) counts.set(node.typeId, (counts.get(node.typeId) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [graph]);

  const sortedDates = useMemo(() => {
    return graph.nodes
      .map((n) => n.createdAt)
      .filter((d) => d !== '')
      .sort();
  }, [graph]);

  const timelineCutoff = useMemo(() => {
    if (timelinePct >= 100 || sortedDates.length === 0) return '';
    const idx = Math.max(0, Math.min(sortedDates.length - 1, Math.floor((timelinePct / 100) * sortedDates.length)));
    return sortedDates[idx] ?? '';
  }, [timelinePct, sortedDates]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setTimelinePct((prev) => {
        if (prev >= 100) {
          setPlaying(false);
          return 100;
        }
        return Math.min(100, prev + 2);
      });
    }, 90);
    return () => window.clearInterval(id);
  }, [playing]);

  const visible = useMemo(() => {
    const q = topicQuery.trim().toLowerCase();
    let topicKeep: Set<number> | null = null;
    if (q !== '') {
      topicKeep = new Set<number>();
      graph.nodes.forEach((node, idx) => {
        const match =
          node.title.toLowerCase().includes(q) ||
          node.typeId.toLowerCase().includes(q) ||
          node.tags.some((tag) => tag.toLowerCase().includes(q));
        if (match) topicKeep!.add(idx);
      });
      // Include 1-hop neighbors so topic clusters show their context (Capacities R72).
      const direct = [...topicKeep];
      for (const edge of graph.edges) {
        if (direct.includes(edge.a)) topicKeep.add(edge.b);
        if (direct.includes(edge.b)) topicKeep.add(edge.a);
      }
    }
    return graph.nodes.map((node, idx) => {
      if (types.size > 0 && !types.has(node.typeId)) return false;
      if (topicKeep && !topicKeep.has(idx)) return false;
      if (timelineCutoff !== '' && node.createdAt > timelineCutoff) return false;
      return true;
    });
  }, [graph, types, topicQuery, timelineCutoff]);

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
      const base = Math.min(size.width, size.height) * 0.86 * appear;
      return {
        x: size.width / 2 + (node.x - 0.5) * base * view.scale + view.tx,
        y: size.height / 2 + (node.y - 0.5) * base * view.scale + view.ty,
      };
    },
    [size, view, appear],
  );

  const nodeAt = useCallback(
    (px: number, py: number): GNode | null => {
      let best: GNode | null = null;
      let bestDistance = 20 * 20;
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
    const token = (name: string) => styles.getPropertyValue(name).trim();
    const edgeColor = token('--border-strong');
    const ringColor = token('--border-subtle');
    const inkColor = token('--ink-primary');
    const labelColor = token('--ink-body');
    const canvasColor = token('--bg-canvas');
    const focus = selected ?? hovered;
    const linked = new Set<string>();
    if (focus) {
      for (const edge of graph.edges) {
        const a = graph.nodes[edge.a]?.id;
        const b = graph.nodes[edge.b]?.id;
        if (a === focus && b) linked.add(b);
        if (b === focus && a) linked.add(a);
      }
    }

    // Concentric guide rings around the centre (flat editorial dashed hairlines).
    const cx = size.width / 2 + view.tx;
    const cy = size.height / 2 + view.ty;
    const unit = Math.min(size.width, size.height) * 0.86 * view.scale * appear;
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = ringColor;
    ctx.setLineDash([2, 5]);
    for (const r of [0.18, 0.34, 0.5]) {
      ctx.beginPath();
      ctx.arc(cx, cy, unit * r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    for (const edge of graph.edges) {
      if (!visible[edge.a] || !visible[edge.b]) continue;
      const a = graph.nodes[edge.a];
      const b = graph.nodes[edge.b];
      if (!a || !b) continue;
      const from = screenOf(a);
      const to = screenOf(b);
      const lit = focus !== null && (a.id === focus || b.id === focus);
      ctx.globalAlpha = focus === null ? 0.65 : lit ? 0.92 : 0.14;
      ctx.lineWidth = lit ? 1.6 : 1;
      ctx.strokeStyle = lit ? inkColor : edgeColor;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    const showAllLabels = graph.nodes.length <= 45 || view.scale > 1.25;
    const zoomScale = Math.max(0.65, Math.min(1.35, view.scale));
    ctx.font = '500 11.5px "Inter Variable", Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    // Draw flat ElevenLabs 2D circles: zero 3D gradients, zero drop shadows.
    graph.nodes.forEach((node, index) => {
      if (!visible[index]) return;
      const point = screenOf(node);
      const pal = paletteName(NODE_PALETTE[node.typeId] ?? 'gray');
      const ink = token(`--pal-${pal}-ink`);
      const tint = token(`--pal-${pal}`);
      const deg = degree.get(node.id) ?? 0;
      const active = node.id === focus;
      const isLinked = linked.has(node.id);
      const dim = focus !== null && !active && !isLinked;
      const baseRadius = deg === 0 ? 5 : 6.2 + Math.min(5.5, deg * 0.85);
      const radius = (active ? baseRadius + 2.5 : baseRadius) * zoomScale;

      ctx.globalAlpha = dim ? 0.22 : 1;

      // Soft flat pastel halo ring for hubs and focused/linked nodes (no blur, pure 2D).
      if (active || isLinked || deg >= 2) {
        ctx.beginPath();
        ctx.arc(point.x, point.y, radius + (active ? 6.5 : 3.5), 0, Math.PI * 2);
        ctx.fillStyle = tint;
        ctx.fill();
      }

      // Main flat circle with a clean canvas hairline separator.
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = deg === 0 && !active && !isLinked ? tint : ink;
      ctx.fill();

      ctx.lineWidth = deg === 0 && !active && !isLinked ? 1.5 : 1.75;
      ctx.strokeStyle = deg === 0 && !active && !isLinked ? ink : canvasColor;
      ctx.stroke();

      // Focused node gets a crisp obsidian outer ring.
      if (active) {
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = inkColor;
        ctx.beginPath();
        ctx.arc(point.x, point.y, radius + 3.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      const showLabel =
        !active &&
        (isLinked || showAllLabels || (deg >= 2 && view.scale >= 0.85 && !dim));
      if (showLabel) {
        ctx.fillStyle = isLinked ? inkColor : labelColor;
        const text = node.title.length > 24 ? `${node.title.slice(0, 23)}…` : node.title;
        ctx.fillText(text, point.x, point.y + radius + (deg >= 2 ? 7 : 5));
      }
      ctx.globalAlpha = 1;
    });

    // The focused node gets a dark pill label (screen 05: «Proyecto Yaop · 7»).
    if (focus) {
      const index = graph.nodes.findIndex((node) => node.id === focus);
      const node = graph.nodes[index];
      if (node && visible[index]) {
        const point = screenOf(node);
        const text = `${node.title || '—'} · ${degree.get(node.id) ?? 0}`;
        ctx.font = '600 12.5px "Inter Variable", Inter, system-ui, sans-serif';
        const width = ctx.measureText(text).width + 28;
        const top = point.y + 22;
        ctx.fillStyle = token('--bg-floating');
        ctx.beginPath();
        ctx.roundRect(point.x - width / 2, top, width, 28, 14);
        ctx.fill();
        ctx.fillStyle = token('--fg-floating');
        ctx.textBaseline = 'middle';
        ctx.fillText(text, point.x, top + 14);
      }
    }
  }, [graph, visible, screenOf, hovered, selected, size, app.theme, degree, appear, view]);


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
    setSelected(node?.id ?? null);
  };

  const reset = () => {
    setView({ scale: 1, tx: 0, ty: 0 });
    setTypes(new Set());
    setTopicQuery('');
    setTimelinePct(100);
    setPlaying(false);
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

  const focusId = selected ?? hovered;
  const focusObject = focusId ? ws.get(focusId) : undefined;
  const connections = focusId
    ? graph.edges
        .map((edge) => {
          const a = graph.nodes[edge.a];
          const b = graph.nodes[edge.b];
          if (a?.id === focusId) return b;
          if (b?.id === focusId) return a;
          return undefined;
        })
        .filter((node): node is GNode => Boolean(node))
    : [];
  const zoomBy = (factor: number) =>
    setView((current) => ({ ...current, scale: Math.min(4, Math.max(0.35, current.scale * factor)) }));

  return (
    <div className="page graph-page">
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
          onDoubleClick={() => {
            if (focusId) app.openObject(focusId);
          }}
          onPointerLeave={() => setHovered(null)}
          onPointerCancel={() => {
            drag.current = null;
          }}
        />

        <div className="graph-float graph-filters" role="group" aria-label={t.graph.filter}>
          <input
            type="search"
            className="graph-topic-input"
            value={topicQuery}
            onChange={(e) => setTopicQuery(e.target.value)}
            placeholder={lang === 'es' ? 'Filtrar tema o #etiqueta…' : 'Filter topic or #tag…'}
            aria-label={lang === 'es' ? 'Filtrar grafo por tema' : 'Filter graph by topic'}
          />
          <button
            type="button"
            className={`filter-chip filter-chip-sm${types.size === 0 ? ' is-active' : ''}`}
            onClick={() => setTypes(new Set())}
          >
            {t.graph.global}
            <span className="filter-chip-count">{shown}</span>
          </button>
          {typeCounts.map(([typeId, count]) => (
            <button
              key={typeId}
              type="button"
              aria-pressed={types.has(typeId)}
              className={`filter-chip filter-chip-sm${types.has(typeId) ? ' is-active' : ''}`}
              onClick={() => toggleType(typeId)}
            >
              <Icon name={typeIconName(typeId)} size={12} />
              {ws.typeLabel(typeId, lang)}
              <span className="filter-chip-count">{count}</span>
            </button>
          ))}
        </div>

        {sortedDates.length > 1 ? (
          <div className="graph-float graph-timeline">
            <button
              type="button"
              className="graph-timeline-play"
              onClick={() => {
                if (!playing && timelinePct >= 100) setTimelinePct(5);
                setPlaying((p) => !p);
              }}
              aria-label={playing ? t.graph.pause : t.graph.play}
              title={t.graph.timelineHint}
            >
              {playing ? '❚❚' : '▶'}
            </button>
            <input
              type="range"
              min={5}
              max={100}
              value={timelinePct}
              onChange={(e) => {
                setPlaying(false);
                setTimelinePct(Number(e.target.value));
              }}
              aria-label={lang === 'es' ? 'Línea temporal del grafo' : 'Graph timeline'}
            />
            <span className="graph-timeline-date">
              {timelineCutoff ? timelineCutoff.slice(0, 10) : lang === 'es' ? 'Todo' : 'All'}
            </span>
          </div>
        ) : null}

        <div className="graph-float graph-zoom">
          <button type="button" aria-label={t.graph.zoomOut} onClick={() => zoomBy(1 / 1.2)}>
            −
          </button>
          <button type="button" className="graph-zoom-value" onClick={reset} title={t.graph.reset}>
            {Math.round(view.scale * 100)}%
          </button>
          <button type="button" aria-label={t.graph.zoomIn} onClick={() => zoomBy(1.2)}>
            +
          </button>
        </div>

        {focusObject ? (
          <aside className="graph-card" key={focusObject.id}>
            <header>
              <TypeChip typeId={focusObject.type_id} size={22} />
              <h3>{focusObject.title || t.editor.untitled}</h3>
              <button type="button" className="button" onClick={() => app.openObject(focusObject.id)}>
                {t.actions.open} <Icon name="open" size={13} />
              </button>
            </header>
            <p className="graph-card-type">{ws.typeLabel(focusObject.type_id, lang)}</p>
            <div className="graph-card-label">{`${t.graph.direct} · ${connections.length}`}</div>
            <ul>
              {connections.slice(0, 3).map((node) => (
                <li key={node.id}>
                  <button type="button" onClick={() => setSelected(node.id)}>
                    <TypeChip typeId={node.typeId} size={16} />
                    <span>{node.title || t.editor.untitled}</span>
                  </button>
                </li>
              ))}
              {connections.length > 3 ? <li className="graph-card-more">{t.graph.more(connections.length - 3)}</li> : null}
            </ul>
          </aside>
        ) : null}

        {graph.nodes.length === 0 ? (
          <div className="graph-empty">
            <Empty title={t.views.empty} hint={t.graph.emptyHint} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

const NODE_PALETTE: Record<string, string> = {
  journal: 'blue',
  project: 'orange',
  book: 'purple',
  audio: 'green',
  person: 'orange',
  web: 'teal',
  note: 'gray',
  task: 'yellow',
  habit: 'cyan',
  image: 'pink',
  pdf: 'gray',
  set: 'purple',
  tag: 'green',
  canvas: 'pink',
  collection: 'blue',
  whiteboard: 'pink',
};

function buildGraph(objects: WireObject[], limit: number, lang: Lang): { nodes: GNode[]; edges: GEdge[] } {
  const alive = objects
    .filter(
      (object) =>
        object.trashed_at === '' &&
        object.properties['is_template'] !== true &&
        object.type_id !== 'tag',
    )
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .slice(0, limit);

  const index = new Map(alive.map((object, position) => [object.id, position]));
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const nodes: GNode[] = alive.map((object, i) => {
    const r = 0.08 + 0.38 * Math.sqrt((i + 1) / Math.max(1, alive.length));
    const angle = i * goldenAngle;
    return {
      id: object.id,
      title: objectTitle(object, lang, ''),
      typeId: object.type_id,
      createdAt: object.created_at,
      tags: Array.isArray(object.properties['tags'])
        ? object.properties['tags'].filter((t): t is string => typeof t === 'string')
        : [],
      x: 0.5 + Math.cos(angle) * r,
      y: 0.5 + Math.sin(angle) * r,
    };
  });

  const skipProp = new Set(['blocks', 'tags', 'cover', 'pinned', 'is_template', 'icon', 'aliases', 'view', 'view_columns', 'query']);
  const edges: GEdge[] = [];
  const seen = new Set<string>();
  alive.forEach((object, position) => {
    const targets = new Set<string>([...object.links, ...object.property_links]);
    for (const [k, v] of Object.entries(object.properties)) {
      if (skipProp.has(k)) continue;
      if (typeof v === 'string' && index.has(v)) targets.add(v);
      else if (Array.isArray(v)) {
        for (const item of v) {
          if (typeof item === 'string' && index.has(item)) targets.add(item);
        }
      }
    }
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
  if (count <= 1) {
    if (count === 1) {
      nodes[0]!.x = 0.5;
      nodes[0]!.y = 0.5;
    }
    return { nodes, edges };
  }

  // Fruchterman-Reingold with temperature cooling and displacement clamp so no node can explode.
  const k = Math.sqrt(0.64 / count);
  const iterations = count > 140 ? 60 : 90;
  const dispX = new Float64Array(count);
  const dispY = new Float64Array(count);

  for (let step = 0; step < iterations; step += 1) {
    dispX.fill(0);
    dispY.fill(0);
    const temp = 0.07 * (1 - step / (iterations + 1));

    for (let i = 0; i < count; i += 1) {
      const a = nodes[i]!;
      for (let j = i + 1; j < count; j += 1) {
        const b = nodes[j]!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 0.015) {
          const a0 = ((i * 7 + j * 13) % 360) * (Math.PI / 180);
          dx = Math.cos(a0) * 0.015;
          dy = Math.sin(a0) * 0.015;
          dist = 0.015;
        }
        const rep = (k * k) / dist;
        const fx = (dx / dist) * rep;
        const fy = (dy / dist) * rep;
        dispX[i]! -= fx;
        dispY[i]! -= fy;
        dispX[j]! += fx;
        dispY[j]! += fy;
      }
    }

    for (const edge of edges) {
      const a = nodes[edge.a]!;
      const b = nodes[edge.b]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.015;
      const attr = (dist * dist) / (k * 1.4);
      const fx = (dx / dist) * attr;
      const fy = (dy / dist) * attr;
      dispX[edge.a]! += fx;
      dispY[edge.a]! += fy;
      dispX[edge.b]! -= fx;
      dispY[edge.b]! -= fy;
    }

    for (let i = 0; i < count; i += 1) {
      const node = nodes[i]!;
      // Gentle gravity toward center keeps disconnected components nicely framed.
      const gx = (0.5 - node.x) * 0.06;
      const gy = (0.5 - node.y) * 0.06;
      const dx = dispX[i]! + gx;
      const dy = dispY[i]! + gy;
      const mag = Math.sqrt(dx * dx + dy * dy) || 1;
      const limited = Math.min(mag, temp);
      node.x += (dx / mag) * limited;
      node.y += (dy / mag) * limited;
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
  const span = Math.max(maxX - minX, maxY - minY, 1e-4);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  for (const node of nodes) {
    node.x = 0.5 + ((node.x - cx) / span) * 0.86;
    node.y = 0.5 + ((node.y - cy) / span) * 0.86;
  }

  return { nodes, edges };
}

