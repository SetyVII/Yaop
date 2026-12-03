// Whiteboard contract (spec/whiteboard.md): each element is a property `wb:<id>`, so the per-key
// merge keeps two devices' edits apart. Pure functions; the canvas UI builds on them.

import { tagColorName } from './tagcolor';

export const BOARD_PREFIX = 'wb:';
type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (m: Obj, k: string, d: number): number => (typeof m[k] === 'number' ? (m[k] as number) : d);
const str = (m: Obj, k: string, d = ''): string => (typeof m[k] === 'string' ? (m[k] as string) : d);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

/** Round to 0.1, half up, the same in every client. */
export function round1(v: number): number {
  return Math.floor(v * 10 + 0.5) / 10;
}

const colorOr = (v: unknown, fallback: string): string => tagColorName(v) || fallback;
const textRuns = (t: string): Obj[] => (t === '' ? [] : [{ text: t }]);

/** Element ids in screen order: by z then id, edges last. */
export function boardElementIds(props: Obj): string[] {
  const els: Array<{ id: string; edge: boolean; z: number }> = [];
  for (const [k, v] of Object.entries(props)) {
    if (!k.startsWith(BOARD_PREFIX) || !isObj(v) || typeof v['kind'] !== 'string') continue;
    els.push({ id: k.slice(BOARD_PREFIX.length), edge: v['kind'] === 'edge', z: num(v, 'z', 0) });
  }
  els.sort((a, b) => {
    if (a.edge !== b.edge) return a.edge ? 1 : -1;
    if (!a.edge && a.z !== b.z) return a.z - b.z;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return els.map((e) => e.id);
}

const WEB_COLORS: Record<string, string> = { amber: 'yellow', blue: 'blue', green: 'green', purple: 'purple', rose: 'pink' };

function hasAndroidKeys(d: Obj): boolean {
  return ['sections', 'strokes', 'connectors'].some((k) => k in d) || list(d['nodes']).some((n) => 'content' in n);
}

/** An old `canvas_data` (Android or web shape) as `wb:` properties. */
export function boardFromLegacy(d: Obj): Obj {
  const out: Obj = {};
  let z = 0;
  const box = (m: Obj, x: string, y: string, w: string, h: string, dw: number, dh: number, dx: number, dy: number): Obj => ({
    x: round1(num(m, x, dx)), y: round1(num(m, y, dy)), w: round1(num(m, w, dw)), h: round1(num(m, h, dh)),
  });
  if ('edges' in d || !hasAndroidKeys(d)) {
    for (const n of list(d['nodes'])) {
      const e: Obj = { ...box(n, 'x', 'y', 'w', 'h', 200, 110, 40, 40), z };
      if (n['kind'] === 'object') Object.assign(e, { kind: 'object', object_id: str(n, 'objectId'), view: 'card' });
      else if (n['kind'] === 'frame') Object.assign(e, { kind: 'frame', title: str(n, 'text'), color: WEB_COLORS[str(n, 'color')] ?? 'gray' });
      else Object.assign(e, { kind: 'note', runs: textRuns(str(n, 'text')), color: WEB_COLORS[str(n, 'color')] ?? 'yellow' });
      out[BOARD_PREFIX + str(n, 'id')] = e;
      z += 1;
    }
    for (const ed of list(d['edges'])) {
      out[BOARD_PREFIX + str(ed, 'id')] = { kind: 'edge', from: str(ed, 'from'), to: str(ed, 'to'), label: '', style: 'solid', directed: true, color: 'gray' };
    }
    return out;
  }
  for (const s of list(d['sections'])) {
    out[BOARD_PREFIX + str(s, 'id')] = { kind: 'frame', ...box(s, 'x', 'y', 'width', 'height', 420, 320, 0, 0), z, title: str(s, 'title'), color: colorOr(s['colorHex'], 'gray') };
    z += 1;
  }
  for (const n of list(d['nodes'])) {
    const c = isObj(n['content']) ? n['content'] : {};
    const e: Obj = { ...box(n, 'x', 'y', 'width', 'height', 240, 150, 0, 0), z };
    const type = str(c, 'type');
    if (type === 'object_card') Object.assign(e, { kind: 'object', object_id: str(c, 'objectId'), view: str(c, 'viewMode') === 'COMPACT' ? 'compact' : 'card' });
    else if (type === 'sticky') Object.assign(e, { kind: 'note', runs: textRuns(str(c, 'text')), color: colorOr(c['colorHex'], 'yellow') });
    else Object.assign(e, { kind: 'text', runs: textRuns(str(c, 'text')), size: num(c, 'fontSize', 18), color: colorOr(c['colorHex'], 'gray') });
    out[BOARD_PREFIX + str(n, 'id')] = e;
    z += 1;
  }
  for (const s of list(d['strokes'])) {
    const pts = list(s['points']);
    if (pts.length === 0) continue;
    const x0 = Math.min(...pts.map((p) => num(p, 'x', 0)));
    const y0 = Math.min(...pts.map((p) => num(p, 'y', 0)));
    const points = pts.flatMap((p) => [round1(num(p, 'x', 0) - x0), round1(num(p, 'y', 0) - y0), round1(num(p, 'pressure', 1))]);
    out[BOARD_PREFIX + str(s, 'id')] = {
      kind: 'ink', x: round1(x0), y: round1(y0), z, tool: s['isHighlighter'] === true ? 'highlighter' : 'pen',
      color: colorOr(s['colorHex'], 'gray'), width: round1(num(s, 'strokeWidth', 3.5)), points,
    };
    z += 1;
  }
  for (const c of list(d['connectors'])) {
    out[BOARD_PREFIX + str(c, 'id')] = {
      kind: 'edge', from: str(c, 'fromNodeId'), to: str(c, 'toNodeId'), label: str(c, 'label'),
      style: str(c, 'style') === 'DASHED' ? 'dashed' : 'solid', directed: typeof c['directed'] === 'boolean' ? c['directed'] : true,
      color: colorOr(c['colorHex'], 'gray'),
    };
  }
  return out;
}
