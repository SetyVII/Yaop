// Groups of spec/query.md §Groups.
//
// A list puts the object in one group per distinct element, a date object groups by its start,
// an empty value goes to the `null` group (always last) and two values giving the same key
// (the number 5 and the string "5") share one group, ordered by the smallest of them.

import {
  canonicalJson,
  compareCodePoints,
  isJsonObject,
  type Json,
  type JsonObject,
} from '../model/wire';
import { dateInterval } from './dates';
import { compareKeys, sortKey, type SortKey } from './sort';
import { asList, fieldValue, strOr } from './values';

/** One group; `key: null` is the group of empty values. */
export type QueryGroup = { key: string | null; ids: string[] };

/** The group key of one value: text as-is, a number in canonical JSON, a date by its start. */
function groupKeyOf(v: Json | undefined): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (isJsonObject(v)) {
    const interval = dateInterval(v);
    if (interval !== null) return interval.start;
  }
  return canonicalJson(v);
}

type Bucket = { key: string; rank: SortKey; ids: string[]; seen: Set<string> };

/** Splits the already sorted and limited result into groups. */
export function groupHits(hits: readonly JsonObject[], group: JsonObject): QueryGroup[] {
  const prop = strOr(group['prop'], '');
  const buckets = new Map<string, Bucket>();
  const nullIds: string[] = [];

  for (const object of hits) {
    const id = strOr(object['id'], '');
    const value = fieldValue(object, prop);
    const elements = asList(value);
    if (elements.length === 0) {
      nullIds.push(id);
      continue;
    }
    // A date interval groups as a whole, by its start.
    const whole = isJsonObject(value) ? value : null;
    for (const element of elements) {
      const item = whole ?? element;
      const key = groupKeyOf(item);
      const rank = sortKey(item);
      let bucket = buckets.get(key);
      if (bucket === undefined) {
        bucket = { key, rank, ids: [], seen: new Set() };
        buckets.set(key, bucket);
      } else if (compareKeys(rank, bucket.rank) < 0) {
        bucket.rank = rank;
      }
      if (!bucket.seen.has(id)) {
        bucket.seen.add(id);
        bucket.ids.push(id);
      }
    }
  }

  const out: QueryGroup[] = [];
  const used = new Set<string>();
  const explicit = group['order'];
  if (Array.isArray(explicit)) {
    for (const key of explicit) {
      if (typeof key !== 'string' || used.has(key)) continue;
      const bucket = buckets.get(key);
      if (bucket === undefined) continue;
      used.add(key);
      out.push({ key, ids: bucket.ids });
    }
  }
  const rest = [...buckets.values()].filter((bucket) => !used.has(bucket.key));
  rest.sort((a, b) => {
    const c = compareKeys(a.rank, b.rank);
    return c !== 0 ? c : compareCodePoints(a.key, b.key);
  });
  for (const bucket of rest) out.push({ key: bucket.key, ids: bucket.ids });
  if (nullIds.length > 0) out.push({ key: null, ids: nullIds });
  return out;
}
