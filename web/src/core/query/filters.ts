// Filters and operators of spec/query.md §Operators.
//
// A condition is true only when the object's value has the shape the operator needs; otherwise
// it is false (and its negation true). Conditions are checked against the value's shape, never
// against a type's property definitions.

import { isJsonObject, jsonEqual, lowerSimple, type Json, type JsonObject } from '../model/wire';
import { dateInterval, resolveDate } from './dates';
import type { QueryErrorCode } from './errors';
import { asList, fieldValue, isEmpty, strOr } from './values';

/** The 19 operators of yaop-query/1. */
const KNOWN_OPS: ReadonlySet<string> = new Set([
  'eq',
  'neq',
  'contains',
  'not_contains',
  'starts_with',
  'gt',
  'gte',
  'lt',
  'lte',
  'empty',
  'not_empty',
  'is_true',
  'is_false',
  'has_any',
  'has_all',
  'has_none',
  'before',
  'after',
  'on',
  'between',
]);

function asObject(v: Json | undefined): JsonObject {
  return isJsonObject(v) ? v : {};
}

/** A filter with a `filters` list is a nested `{match, filters}` group, not a condition. */
function nestedFilters(m: JsonObject): Json[] | null {
  const filters = m['filters'];
  return Array.isArray(filters) ? filters : null;
}

/** Checks every operator, match and nested group before anything is evaluated. */
export function validateGroup(match: string, filters: readonly Json[]): QueryErrorCode | null {
  if (match !== 'all' && match !== 'any') return 'unknown_match';
  for (const filter of filters) {
    const m = asObject(filter);
    const nested = nestedFilters(m);
    if (nested !== null) {
      const error = validateGroup(strOr(m['match'], 'all'), nested);
      if (error !== null) return error;
      continue;
    }
    if (!KNOWN_OPS.has(strOr(m['op'], ''))) return 'unknown_op';
  }
  return null;
}

/** `all` of nothing and `any` of nothing are both true (spec §Shape). */
export function evalGroup(
  match: string,
  filters: readonly Json[],
  object: JsonObject,
  today: string,
): boolean {
  if (filters.length === 0) return true;
  for (const filter of filters) {
    const m = asObject(filter);
    const nested = nestedFilters(m);
    const ok =
      nested !== null
        ? evalGroup(strOr(m['match'], 'all'), nested, object, today)
        : evalCond(m, object, today);
    if (match === 'any' && ok) return true;
    if (match === 'all' && !ok) return false;
  }
  return match === 'all';
}

/** `eq`: a list contains the value; a missing value is never equal, not even to `null`. */
function eqValue(v: Json | undefined, want: Json | undefined): boolean {
  if (Array.isArray(v)) return v.some((x) => jsonEqual(x, want));
  return v !== undefined && v !== null && jsonEqual(v, want);
}

/** `contains` / `not_contains` / `starts_with`: both sides lowercased, accents kept. */
function containsValue(v: Json | undefined, want: Json | undefined, prefixOnly: boolean): boolean {
  if (typeof v !== 'string') return false;
  const haystack = lowerSimple(v);
  const needle = lowerSimple(typeof want === 'string' ? want : '');
  return prefixOnly ? haystack.startsWith(needle) : haystack.includes(needle);
}

/** `has_any` / `has_all` / `has_none`: exact string membership over the list view. */
function hasElements(v: Json | undefined, want: Json | undefined, op: string): boolean {
  const have = new Set<string>();
  for (const x of asList(v)) if (typeof x === 'string') have.add(x);
  const wants = Array.isArray(want) ? want : [];
  let count = 0;
  for (const w of wants) if (typeof w === 'string' && have.has(w)) count++;
  if (op === 'has_any') return count > 0;
  if (op === 'has_all') return wants.length > 0 && count === wants.length;
  return count === 0;
}

/** One condition of a filter, `{prop, op, value}`. */
export function evalCond(cond: JsonObject, object: JsonObject, today: string): boolean {
  const v = fieldValue(object, strOr(cond['prop'], ''));
  const want = cond['value'];
  const op = strOr(cond['op'], '');
  switch (op) {
    case 'eq':
      return eqValue(v, want);
    case 'neq':
      return !eqValue(v, want);
    case 'contains':
      return containsValue(v, want, false);
    case 'not_contains':
      return !containsValue(v, want, false);
    case 'starts_with':
      return containsValue(v, want, true);
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (typeof v !== 'number' || typeof want !== 'number') return false;
      if (op === 'gt') return v > want;
      if (op === 'gte') return v >= want;
      if (op === 'lt') return v < want;
      return v <= want;
    }
    case 'empty':
      return isEmpty(v);
    case 'not_empty':
      return !isEmpty(v);
    case 'is_true':
      return v === true;
    case 'is_false':
      return v !== true;
    case 'has_any':
    case 'has_all':
    case 'has_none':
      return hasElements(v, want, op);
    case 'before':
    case 'after':
    case 'on': {
      const interval = dateInterval(v);
      const day = resolveDate(want, today);
      if (interval === null || day === null) return false;
      if (op === 'before') return interval.end < day;
      if (op === 'after') return interval.start > day;
      return interval.start <= day && day <= interval.end;
    }
    case 'between': {
      const interval = dateInterval(v);
      const pair = Array.isArray(want) ? want : [];
      if (interval === null || pair.length !== 2) return false;
      const from = resolveDate(pair[0], today);
      const to = resolveDate(pair[1], today);
      return from !== null && to !== null && interval.start <= to && interval.end >= from;
    }
    default:
      // Unreachable: validateGroup rejects unknown operators before evaluation.
      return false;
  }
}
