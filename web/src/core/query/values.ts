// Fields and values of spec/query.md §Fields and §Values.
//
// Everything works on wire JSON: a query knows nothing about type definitions, so a value is
// judged by its shape (missing, null, string, number, boolean, array, object).

import { compareCodePoints, isJsonObject, type Json, type JsonObject } from '../model/wire';

/** A non-empty string value, or `def` when it is missing, empty or another kind (Go `strOr`). */
export function strOr(v: Json | undefined, def: string): string {
  return typeof v === 'string' && v !== '' ? v : def;
}

/** Empty = missing, `null`, `""`, `[]` or `{}` (spec §Values). `false` and `0` are not empty. */
export function isEmpty(v: Json | undefined): boolean {
  if (v === undefined || v === null) return true;
  if (typeof v === 'string') return v === '';
  if (Array.isArray(v)) return v.length === 0;
  if (isJsonObject(v)) return Object.keys(v).length === 0;
  return false;
}

/** The value as a list: a non-empty scalar is a one-element list, an empty value is `[]`. */
export function asList(v: Json | undefined): Json[] {
  if (v === undefined || v === null) return [];
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') return v === '' ? [] : [v];
  if (isJsonObject(v)) return Object.keys(v).length === 0 ? [] : [v];
  return [v];
}

/** Everything the object references: sorted union of `links` and `property_links`. */
function refs(o: JsonObject): Json[] {
  const seen = new Set<string>();
  for (const key of ['links', 'property_links']) {
    const list = o[key];
    if (!Array.isArray(list)) continue;
    for (const v of list) if (typeof v === 'string') seen.add(v);
  }
  return [...seen].sort(compareCodePoints);
}

/**
 * Value of `prop` on object `o`: a key of `properties`, one of the `@` pseudo-fields, or
 * `undefined` when it is absent. `blocks` cannot be queried (spec §Fields).
 */
export function fieldValue(o: JsonObject, prop: string): Json | undefined {
  const properties = o['properties'];
  const props: JsonObject = isJsonObject(properties) ? properties : {};
  switch (prop) {
    case '@id':
      return o['id'];
    case '@type':
      return o['type_id'];
    case '@title':
      return o['title'];
    case '@created_at':
      return o['created_at'];
    case '@updated_at':
      return o['updated_at'];
    case '@pinned':
      // A missing box is an unchecked box: `@pinned` is always a boolean.
      return props['pinned'] === true;
    case '@refs':
      return refs(o);
    case 'blocks':
      return undefined;
    default:
      return props[prop];
  }
}
