// Query engine of spec/query.md (`yaop-query/1`), port of the Go reference
// `server/internal/simclient/query.go`.
//
// Pure: it evaluates over the objects' wire JSON (so it never needs the type definitions) and
// takes `today` — the device's local day, `YYYY-MM-DD` — as a parameter instead of reading a
// clock. A query either yields ids or groups, or fails with one explicit contract error; it
// never falls back to an approximate result.

import { isJsonObject, type Json, type JsonObject } from '../model/wire';
import type { QueryError, QueryErrorCode } from './errors';
import { evalGroup, validateGroup } from './filters';
import { groupHits, type QueryGroup } from './group';
import { randomOrder, sortHits, type SortCriterion } from './sort';
import { strOr } from './values';

export type { QueryError } from './errors';
export type { QueryGroup } from './group';

export type QueryIds = { ids: string[] };
export type QueryGroups = { groups: QueryGroup[] };
/** Without `group`: `{ids}`. With `group`: `{groups}` (spec §Result). */
export type QueryResult = QueryIds | QueryGroups;
/** A result, or the `{error}` value of spec/fixtures/query/errors.json. */
export type QueryOutcome = QueryResult | QueryError;

/** Default order: `@updated_at` descending, then `@id` ascending. */
const DEFAULT_SORT: readonly SortCriterion[] = [{ prop: '@updated_at', desc: true }];

function asJsonList(v: Json | undefined): readonly Json[] {
  return Array.isArray(v) ? v : [];
}

function sortCriteria(v: Json | undefined): readonly SortCriterion[] {
  if (!Array.isArray(v)) return DEFAULT_SORT;
  const criteria: SortCriterion[] = [];
  for (const entry of v) {
    const m: JsonObject = isJsonObject(entry) ? entry : {};
    criteria.push({ prop: strOr(m['prop'], ''), desc: strOr(m['dir'], 'asc') === 'desc' });
  }
  return criteria.length > 0 ? criteria : DEFAULT_SORT;
}

function validateDirs(v: Json | undefined): QueryErrorCode | null {
  for (const entry of asJsonList(v)) {
    const m: JsonObject = isJsonObject(entry) ? entry : {};
    const dir = strOr(m['dir'], 'asc');
    if (dir !== 'asc' && dir !== 'desc') return 'unknown_dir';
  }
  return null;
}

function validateOrder(order: string): QueryErrorCode | null {
  return order === 'sorted' || order === 'random' ? null : 'unknown_order';
}

function typeSet(v: Json | undefined): ReadonlySet<string> {
  const types = new Set<string>();
  if (Array.isArray(v)) for (const t of v) if (typeof t === 'string') types.add(t);
  return types;
}

/** Drops trashed objects and templates, then applies `types` (spec §Universe). */
function inUniverse(object: JsonObject, types: ReadonlySet<string>): boolean {
  const trashed = object['trashed_at'];
  if (typeof trashed === 'string' && trashed !== '') return false;
  const properties = object['properties'];
  if (isJsonObject(properties) && properties['is_template'] === true) return false;
  if (types.size > 0 && !types.has(strOr(object['type_id'], ''))) return false;
  return true;
}

/** `limit` applies to the sorted result, before grouping; missing or 0 means no limit. */
function limitHits(hits: readonly JsonObject[], v: Json | undefined): readonly JsonObject[] {
  if (typeof v !== 'number' || !(v > 0)) return hits;
  const limit = Math.trunc(v);
  return limit < hits.length ? hits.slice(0, limit) : hits;
}

/** Evaluates `query` over `objects`; `today` is the device's local day, `YYYY-MM-DD`. */
export function evaluate(
  query: JsonObject,
  objects: readonly JsonObject[],
  today: string,
): QueryOutcome {
  if (query['version'] !== 1) return { error: 'unsupported_version' };

  const match = strOr(query['match'], 'all');
  const filters = asJsonList(query['filters']);
  const order = strOr(query['order'], 'sorted');
  const invalid =
    validateGroup(match, filters) ?? validateDirs(query['sort']) ?? validateOrder(order);
  if (invalid !== null) return { error: invalid };

  const types = typeSet(query['types']);
  const hits = objects.filter((o) => inUniverse(o, types) && evalGroup(match, filters, o, today));
  const ordered =
    order === 'random'
      ? randomOrder(hits, strOr(query['random_seed'], ''))
      : sortHits(hits, sortCriteria(query['sort']));
  const limited = limitHits(ordered, query['limit']);

  const group = query['group'];
  if (!isJsonObject(group)) return { ids: limited.map((o) => strOr(o['id'], '')) };
  return { groups: groupHits(limited, group) };
}
