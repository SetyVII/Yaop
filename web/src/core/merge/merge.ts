// Merge of two wire versions of one object (`spec/merge.md` §Merge, yaop-sync/1).
//
// Pure and symmetric in its arguments, idempotent and associative: every field is decided by a
// per-key maximum (HLC, then canonical JSON) over a closed set of values, and the block order is
// rendered from the merged `block_anchor` map, never inferred from the grouping of the calls.
// Nothing here reads the clock or local state, so every device converges to the same bytes.

import { canonicalJson, compareCodePoints, Json, JsonObject, normalizeJson } from '../model/wire';
import { BlockAnchor, WireObject } from '../model/wireobject';
import { blockId, blockIds, deriveLinks, filterPresent, wireBlocks } from './blocks';
import { compareHlc, maxHlc } from './hlc';

const PROP_PREFIX = 'p:';
const PROP_BLOCKS = 'blocks';
const FIELD_TITLE = 'title';
const FIELD_TYPE = 'type_id';
const FIELD_ORDER = 'order';
const FIELD_TRASHED = 'trashed_at';

/** Merges two wire versions of the same object (`spec/merge.md`). */
export function merge(a: WireObject, b: WireObject): WireObject {
  // 1. title (with title_runs as one field) and type_id.
  const aWinsTitle = pick(
    stampOf(a.field_hlc, FIELD_TITLE, a.hlc),
    stampOf(b.field_hlc, FIELD_TITLE, b.hlc),
    [a.title, a.title_runs],
    [b.title, b.title_runs],
  );
  const aWinsType = pick(
    stampOf(a.field_hlc, FIELD_TYPE, a.hlc),
    stampOf(b.field_hlc, FIELD_TYPE, b.hlc),
    a.type_id,
    b.type_id,
  );

  // 2. properties. Every key on either side or in its stamps takes part; the greater stamp wins
  //    and, when that side no longer holds the key, the key disappears.
  const props: JsonObject = {};
  const keys = new Set<string>([...Object.keys(a.properties), ...Object.keys(b.properties)]);
  for (const m of [a.field_hlc, b.field_hlc]) {
    for (const k of Object.keys(m)) {
      if (k.startsWith(PROP_PREFIX) && k.length > PROP_PREFIX.length) {
        keys.add(k.slice(PROP_PREFIX.length));
      }
    }
  }
  keys.delete(PROP_BLOCKS);
  for (const k of keys) {
    const inA = hasOwn(a.properties, k);
    const inB = hasOwn(b.properties, k);
    const stampA = stampEntry(a.field_hlc, PROP_PREFIX + k);
    const stampB = stampEntry(b.field_hlc, PROP_PREFIX + k);
    const knowsA = inA || stampA.present;
    const knowsB = inB || stampB.present;
    if (!knowsA && !knowsB) continue;
    const takeA =
      knowsA === knowsB
        ? pick(
            stampA.present ? stampA.value : a.hlc,
            stampB.present ? stampB.value : b.hlc,
            presence(inA, a.properties[k]),
            presence(inB, b.properties[k]),
          )
        : knowsA;
    const has = takeA ? inA : inB;
    const value = takeA ? a.properties[k] : b.properties[k];
    // Copies, so the result is a value: editing it never touches either input.
    if (has && value !== undefined) props[k] = normalizeJson(value);
  }

  // 2b. trashed_at, the object's tombstone: same rule with `field_hlc.trashed_at`, so a restore
  //     beats an earlier trash and an edit by a device that never saw the trash does not
  //     resurrect the object.
  const trashed = mergeTrashed(a, b);

  // 3. blocks: per id, the candidate of the side with the greater block_hlc; a tombstone at or
  //    after the candidate kills it, so an edit after a delete revives it.
  const blocksA = wireBlocks(a.properties);
  const blocksB = wireBlocks(b.properties);
  const byA = new Map<string, JsonObject>();
  for (const blk of blocksA) byA.set(blockId(blk), blk);
  const byB = new Map<string, JsonObject>();
  for (const blk of blocksB) byB.set(blockId(blk), blk);
  const tomb = new Map<string, string>();
  for (const m of [a.deleted_blocks, b.deleted_blocks]) {
    for (const [id, h] of Object.entries(m)) tomb.set(id, maxHlc(tomb.get(id) ?? '', h));
  }
  const kept = new Map<string, JsonObject>();
  const keptHlc = new Map<string, string>();
  for (const id of unionIds(blockIds(blocksA), blockIds(blocksB))) {
    const inA = byA.has(id);
    const inB = byB.has(id);
    let candidate: JsonObject;
    let stamp: string;
    if (inA && !inB) {
      candidate = byA.get(id)!;
      stamp = stampOf(a.block_hlc, id, a.hlc);
    } else if (inB && !inA) {
      candidate = byB.get(id)!;
      stamp = stampOf(b.block_hlc, id, b.hlc);
    } else {
      const ha = stampOf(a.block_hlc, id, a.hlc);
      const hb = stampOf(b.block_hlc, id, b.hlc);
      const takeA = pick(ha, hb, byA.get(id)!, byB.get(id)!);
      candidate = (takeA ? byA.get(id) : byB.get(id))!;
      stamp = takeA ? ha : hb;
    }
    const dead = tomb.get(id);
    if (dead !== undefined && compareHlc(dead, stamp) >= 0) continue;
    kept.set(id, candidate);
    keptHlc.set(id, stamp);
  }

  // 4. order: with anchors the merged order is an RGA forest of the merged anchor map, which is
  //    what makes the merge associative. Legacy data without anchors falls back to the
  //    whole-sequence rule (the only non-associative case; clients always write anchors).
  const orderStampA = stampOf(a.field_hlc, FIELD_ORDER, a.hlc);
  const orderStampB = stampOf(b.field_hlc, FIELD_ORDER, b.hlc);
  let primary = blockIds(blocksA);
  let secondary = blockIds(blocksB);
  const primaryIsA = pick(orderStampA, orderStampB, primary, secondary);
  if (!primaryIsA) {
    primary = blockIds(blocksB);
    secondary = blockIds(blocksA);
  }
  const anchors = mergeBlockAnchors(a.block_anchor, b.block_anchor);
  const order = anchorComplete(anchors, kept)
    ? renderAnchorOrder(anchors, kept.keys())
    : orderLegacy(primary, secondary, kept, keptHlc);
  const blocks: Json[] = order.map((id) => normalizeJson(kept.get(id)!));
  if (
    blocksA.length > 0 ||
    blocksB.length > 0 ||
    hasOwn(a.properties, PROP_BLOCKS) ||
    hasOwn(b.properties, PROP_BLOCKS)
  ) {
    props[PROP_BLOCKS] = blocks;
  }

  // 5. resulting metadata: per-key maxima, the chosen candidate's stamp, tombstones of the blocks
  //    that did not survive and the merged anchors.
  const blockHlc: Record<string, string> = {};
  for (const [id, h] of keptHlc) blockHlc[id] = h;
  const deleted: Record<string, string> = {};
  for (const [id, h] of tomb) {
    if (!kept.has(id)) deleted[id] = h;
  }

  // 6. the rest: clocks and creation by max/min, local presentation metadata from the primary
  //    side, references derived from the merged content.
  const out: WireObject = {
    id: a.id !== '' ? a.id : b.id,
    type_id: aWinsType ? a.type_id : b.type_id,
    title: aWinsTitle ? a.title : b.title,
    title_runs: copyRuns(aWinsTitle ? a.title_runs : b.title_runs),
    content: primaryIsA ? a.content : b.content,
    properties: props,
    links: [],
    property_links: [],
    created_at: minNonEmpty(a.created_at, b.created_at),
    updated_at: primaryIsA ? a.updated_at : b.updated_at,
    hlc: maxHlc(a.hlc, b.hlc),
    trashed_at: trashed,
    schema_version: Math.max(a.schema_version, b.schema_version),
    field_hlc: maxMerge(a.field_hlc, b.field_hlc),
    block_hlc: blockHlc,
    deleted_blocks: deleted,
    block_anchor: anchors,
  };
  out.links = deriveLinks(out);
  out.property_links = filterPresent(
    unionSorted(a.property_links, b.property_links),
    out.properties,
  );
  return out;
}

function copyRuns(runs: Json[] | null): Json[] | null {
  return runs === null ? null : (normalizeJson(runs) as Json[]);
}

function mergeTrashed(a: WireObject, b: WireObject): string {
  const inA = a.trashed_at !== '';
  const inB = b.trashed_at !== '';
  const stampA = stampEntry(a.field_hlc, FIELD_TRASHED);
  const stampB = stampEntry(b.field_hlc, FIELD_TRASHED);
  const knowsA = inA || stampA.present;
  const knowsB = inB || stampB.present;
  if (!knowsA && !knowsB) return '';
  if (knowsA !== knowsB) return knowsA ? a.trashed_at : b.trashed_at;
  const takeA = pick(
    stampA.present ? stampA.value : a.hlc,
    stampB.present ? stampB.value : b.hlc,
    presence(inA, a.trashed_at),
    presence(inB, b.trashed_at),
  );
  return takeA ? a.trashed_at : b.trashed_at;
}

// ---------------------------------------------------------------------------
// Ordering (`spec/merge.md` §Merge 4)
// ---------------------------------------------------------------------------

/**
 * Renders the merged order as an RGA forest: a block's parent is the block it was last anchored
 * after (unknown or `""` → root); siblings and roots are ordered by anchoring event, newest
 * first (tie: canonically greater id); tombstones are not shown but keep their slot, so the
 * children of a dead block appear where it was.
 */
export function renderAnchorOrder(
  anchors: Record<string, BlockAnchor>,
  aliveIds: Iterable<string>,
): string[] {
  const alive = new Set(aliveIds);
  if (alive.size === 0) return [];
  const nodes = new Set<string>([...Object.keys(anchors), ...alive]);
  const parent = new Map<string, string>();
  const children = new Map<string, string[]>();
  const roots: string[] = [];
  for (const id of nodes) {
    const after = anchors[id]?.after ?? '';
    const p = after !== '' && nodes.has(after) ? after : '';
    parent.set(id, p);
    if (p === '') {
      roots.push(id);
    } else {
      const siblings = children.get(p);
      if (siblings === undefined) children.set(p, [id]);
      else siblings.push(id);
    }
  }
  breakCycles(parent, children, roots, anchors);
  const byEvent = (ids: readonly string[]): string[] =>
    [...ids].sort((x, y) => {
      const c = compareHlc(anchors[x]?.hlc ?? '', anchors[y]?.hlc ?? '');
      if (c !== 0) return -c; // newest anchoring first
      return -compareCodePoints(canonicalJson(x), canonicalJson(y));
    });
  const out: string[] = [];
  const walk = (id: string): void => {
    if (alive.has(id)) out.push(id);
    for (const child of byEvent(children.get(id) ?? [])) walk(child);
  };
  for (const id of byEvent(roots)) walk(id);
  return out;
}

/**
 * Breaks the anchor cycles of concurrent moves by re-rooting, in each cycle, its member with the
 * oldest anchoring event (tie: canonically smallest id). Cycles are disjoint, so each one is
 * resolved on its own, scanning the ids in order to stay deterministic.
 */
function breakCycles(
  parent: Map<string, string>,
  children: Map<string, string[]>,
  roots: string[],
  anchors: Record<string, BlockAnchor>,
): void {
  for (;;) {
    const keys = [...parent.keys()].sort(compareCodePoints);
    let broke = false;
    for (const start of keys) {
      if ((parent.get(start) ?? '') === '') continue;
      const path: string[] = [];
      const seen = new Map<string, number>();
      let cur = start;
      let cycle: string[] = [];
      while ((parent.get(cur) ?? '') !== '') {
        const at = seen.get(cur);
        if (at !== undefined) {
          cycle = path.slice(at);
          break;
        }
        seen.set(cur, path.length);
        path.push(cur);
        cur = parent.get(cur) ?? '';
      }
      if (cycle.length === 0) continue;
      let worst = cycle[0]!;
      for (const id of cycle.slice(1)) {
        if (anchorEventLess(id, worst, anchors)) worst = id;
      }
      const from = parent.get(worst) ?? '';
      children.set(
        from,
        (children.get(from) ?? []).filter((id) => id !== worst),
      );
      parent.set(worst, '');
      roots.push(worst);
      broke = true;
      break;
    }
    if (!broke) return;
  }
}

/** Oldest anchoring event first (tie: canonically smaller id). */
function anchorEventLess(a: string, b: string, anchors: Record<string, BlockAnchor>): boolean {
  const c = compareHlc(anchors[a]?.hlc ?? '', anchors[b]?.hlc ?? '');
  if (c !== 0) return c < 0;
  return compareCodePoints(canonicalJson(a), canonicalJson(b)) < 0;
}

/**
 * Whole-sequence fallback of `spec/merge.md` §Merge 4 for data without anchors: the primary side
 * gives the base sequence, blocks only the other side knows are inserted after their nearest
 * placed predecessor and, at the same anchor, the most recent stays closest. Not associative
 * across three states when an anchor has to be inferred; kept for `yaop-sync/1` data only.
 */
function orderLegacy(
  primary: readonly string[],
  secondary: readonly string[],
  kept: Map<string, JsonObject>,
  keptHlc: Map<string, string>,
): string[] {
  const order: string[] = [];
  const placed = new Set<string>();
  for (const id of primary) {
    if (kept.has(id) && !placed.has(id)) {
      order.push(id);
      placed.add(id);
    }
  }
  const inSecondary = new Set(secondary);
  for (let i = 0; i < secondary.length; i++) {
    const id = secondary[i]!;
    if (!kept.has(id) || placed.has(id)) continue;
    let pos = 0;
    for (let j = i - 1; j >= 0; j--) {
      const at = order.indexOf(secondary[j]!);
      if (at >= 0) {
        pos = at + 1;
        break;
      }
    }
    const mine = keptHlc.get(id) ?? '';
    while (
      pos < order.length &&
      !inSecondary.has(order[pos]!) &&
      compareHlc(keptHlc.get(order[pos]!) ?? '', mine) > 0
    ) {
      pos++;
    }
    order.splice(pos, 0, id);
    placed.add(id);
  }
  return order;
}

/**
 * Unions two anchor maps: per block id the anchoring event with the greater HLC wins (tie: the
 * canonically greater `after`). The inputs are a closed per-key set, so successive merges reduce
 * to the per-key maximum and never depend on the grouping.
 */
function mergeBlockAnchors(
  a: Record<string, BlockAnchor>,
  b: Record<string, BlockAnchor>,
): Record<string, BlockAnchor> {
  const copy = (x: BlockAnchor): BlockAnchor => ({ after: x.after, hlc: x.hlc });
  const out: Record<string, BlockAnchor> = {};
  for (const [id, x] of Object.entries(a)) out[id] = copy(x);
  for (const [id, y] of Object.entries(b)) {
    const x = out[id];
    if (x === undefined || anchorLess(x, y)) out[id] = copy(y);
  }
  return out;
}

/** Greater HLC wins; ties fall back to the canonically greater `after`. */
function anchorLess(x: BlockAnchor, y: BlockAnchor): boolean {
  const c = compareHlc(x.hlc, y.hlc);
  if (c !== 0) return c < 0;
  return compareCodePoints(canonicalJson(x.after), canonicalJson(y.after)) < 0;
}

/** True when every surviving block knows where it sits (the state clients always write). */
function anchorComplete(
  anchors: Record<string, BlockAnchor>,
  kept: Map<string, JsonObject>,
): boolean {
  for (const id of kept.keys()) {
    if (!hasOwn(anchors, id)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Schema changes (`spec/schema.md`)
// ---------------------------------------------------------------------------

const FIXED_TYPES = new Set(['image', 'audio', 'pdf', 'video', 'file', 'journal', 'tag']);

/** Types whose objects never change type nor get duplicated (`pkm::isFixedType`). */
export function isFixedType(typeId: string): boolean {
  return FIXED_TYPES.has(typeId);
}

const SPECIAL_PROPERTY_KEYS = new Set([
  'blocks',
  'icon',
  'cover',
  'aliases',
  'summary',
  'pinned',
  'is_template',
  'tags',
]);

export interface TypeChange {
  /** The type the object should have afterwards (`type_id`, to be stamped like any edit). */
  typeId: string;
  /** Keys of `properties` the target type does not know: shown apart, never removed. */
  loose: string[];
  /** `""` when the change is allowed, `"fixed_type"` when one of the types never changes. */
  error: '' | 'fixed_type';
  /** Unchanged passthrough: a type change never renames, converts nor removes anything. */
  properties: JsonObject;
}

/**
 * `changeType(object, to, toKeys)` of `spec/schema.md`: reports the new type and the loose keys;
 * blocks, title and properties stay exactly as they were.
 */
export function changeType(
  typeId: string,
  properties: JsonObject,
  to: string,
  toKeys: readonly string[],
): TypeChange {
  if (FIXED_TYPES.has(typeId) || FIXED_TYPES.has(to)) {
    return { typeId, loose: [], error: 'fixed_type', properties };
  }
  if (to === typeId) return { typeId: to, loose: [], error: '', properties };
  const target = new Set(toKeys);
  const loose = Object.keys(properties)
    .filter((k) => !SPECIAL_PROPERTY_KEYS.has(k) && !target.has(k))
    .sort(compareCodePoints);
  return { typeId: to, loose, error: '', properties };
}

// ---------------------------------------------------------------------------
// Small shared rules
// ---------------------------------------------------------------------------

function stampOf(m: Record<string, string>, key: string, fallback: string): string {
  const value = m[key];
  return value !== undefined && value !== '' ? value : fallback;
}

function stampEntry(m: Record<string, string>, key: string): { present: boolean; value: string } {
  const value = m[key];
  return { present: value !== undefined, value: value ?? '' };
}

/** True when `a` wins the (stamp, canonical value) total order. */
function pick(ha: string, hb: string, va: Json, vb: Json): boolean {
  const c = compareHlc(ha, hb);
  if (c !== 0) return c > 0;
  return compareCodePoints(canonicalJson(va), canonicalJson(vb)) >= 0;
}

/** Makes "absent" compare lower than any present value in tie-breaks. */
function presence(has: boolean, v: Json | undefined): Json {
  return has ? [v ?? null] : null;
}

function hasOwn(o: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, key);
}

function unionIds(a: readonly string[], b: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of [a, b]) {
    for (const id of list) {
      if (id !== '' && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}

function unionSorted(a: readonly string[], b: readonly string[]): string[] {
  return unionIds(a, b).sort(compareCodePoints);
}

function maxMerge(a: Record<string, string>, b: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = maxHlc(out[k] ?? '', v);
  return out;
}

function minNonEmpty(a: string, b: string): string {
  if (a === '') return b;
  if (b === '') return a;
  return compareCodePoints(a, b) < 0 ? a : b;
}
