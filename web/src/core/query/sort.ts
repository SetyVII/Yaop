// Order of spec/query.md §Order.
//
// Empty values always go last (in `asc` and in `desc`); a non-empty list uses its first
// element; between kinds boolean < number < string; strings are lowercased by the simple
// mapping and compared by code point; `@id` ascending is the final tie-break.

import {
  canonicalJson,
  compareCodePoints,
  isJsonObject,
  lowerSimple,
  type Json,
  type JsonObject,
} from '../model/wire';
import { sha256Hex } from './sha256';
import { fieldValue, isEmpty, strOr } from './values';

/** A sort key: its kind is its rank, and `empty` never compares — it is always last. */
export type SortKey =
  | { kind: 'empty' }
  | { kind: 'bool'; value: boolean }
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string };

export type SortCriterion = { prop: string; desc: boolean };

const EMPTY: SortKey = { kind: 'empty' };
const RANK: Record<SortKey['kind'], number> = { empty: -1, bool: 0, number: 1, string: 2 };

/** The sort key of a value (spec §Order, steps 1–4). */
export function sortKey(v: Json | undefined): SortKey {
  if (isEmpty(v)) return EMPTY;
  if (Array.isArray(v)) return sortKey(v[0]);
  if (isJsonObject(v)) {
    // A date object sorts by its start; any other object by its canonical JSON.
    const start = v['start'];
    const text = typeof start === 'string' ? start : canonicalJson(v);
    return { kind: 'string', value: lowerSimple(text) };
  }
  if (typeof v === 'boolean') return { kind: 'bool', value: v };
  if (typeof v === 'number') return { kind: 'number', value: v };
  if (typeof v === 'string') return { kind: 'string', value: lowerSimple(v) };
  return { kind: 'string', value: lowerSimple(canonicalJson(v)) };
}

/** Total order of two keys by kind, then by value (independent of `dir`). */
export function compareKeys(a: SortKey, b: SortKey): number {
  if (a.kind === 'empty' || b.kind === 'empty') {
    if (a.kind === b.kind) return 0;
    return a.kind === 'empty' ? -1 : 1;
  }
  if (RANK[a.kind] !== RANK[b.kind]) return RANK[a.kind] < RANK[b.kind] ? -1 : 1;
  if (a.kind === 'bool' && b.kind === 'bool') {
    if (a.value === b.value) return 0;
    return a.value ? 1 : -1;
  }
  if (a.kind === 'number' && b.kind === 'number') {
    if (a.value === b.value) return 0;
    return a.value < b.value ? -1 : 1;
  }
  if (a.kind === 'string' && b.kind === 'string') return compareCodePoints(a.value, b.value);
  return 0;
}

/** One criterion: empties last, `desc` reverses only the non-empty values. */
function compareSorted(a: SortKey, b: SortKey, desc: boolean): number {
  if (a.kind === 'empty' || b.kind === 'empty') {
    if (a.kind === b.kind) return 0;
    return a.kind === 'empty' ? 1 : -1;
  }
  const c = compareKeys(a, b);
  return desc ? -c : c;
}

/** Sorts by the criteria in priority order, then by `@id` ascending. Stable. */
export function sortHits(
  hits: readonly JsonObject[],
  criteria: readonly SortCriterion[],
): readonly JsonObject[] {
  const rows = hits.map((object) => ({
    object,
    id: strOr(object['id'], ''),
    keys: criteria.map((criterion) => sortKey(fieldValue(object, criterion.prop))),
  }));
  rows.sort((a, b) => {
    for (let i = 0; i < criteria.length; i++) {
      const desc = criteria[i]?.desc ?? false;
      const c = compareSorted(a.keys[i] ?? EMPTY, b.keys[i] ?? EMPTY, desc);
      if (c !== 0) return c;
    }
    return compareCodePoints(a.id, b.id);
  });
  return rows.map((row) => row.object);
}

/** `order: "random"`: key = lowercase hex of SHA-256(`seed + ":" + id`), ascending. */
export function randomOrder(hits: readonly JsonObject[], seed: string): readonly JsonObject[] {
  return hits
    .map((object) => ({ object, key: sha256Hex(`${seed}:${strOr(object['id'], '')}`) }))
    .sort((a, b) => compareCodePoints(a.key, b.key))
    .map((row) => row.object);
}
