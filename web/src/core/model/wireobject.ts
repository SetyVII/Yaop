// One object's wire JSON as the merge contract sees it (`spec/object.md`, `spec/merge.md`).
//
// The network carries JSON, so the contract functions work on the decoded wire object, not on
// the app's model. The interface keeps every value **total** (`""`, `{}`, `[]` instead of
// absent, `title_runs: null` for a plain title) so the merge and stamp have no branch for
// "missing"; `wireObjectJson` restores the compact wire form (omitted empties) on save.

import { asNumber, asString, isJsonObject, Json, JsonObject } from './wire';

/** Where a top-level block sat relative to its predecessor (`spec/merge.md`). */
export interface BlockAnchor {
  /** Id of the block it follows; `""` = start of the document. */
  after: string;
  /** Stamp of the anchoring event (creation, or any save that changed its predecessor). */
  hlc: string;
}

/** The per-object merge metadata of `spec/merge.md` §Per-object metadata. */
export interface ObjectMeta {
  hlc: string;
  field_hlc: Record<string, string>;
  block_hlc: Record<string, string>;
  deleted_blocks: Record<string, string>;
  /** Tombstones keep their entry: a dead anchor still pins its followers. */
  block_anchor: Record<string, BlockAnchor>;
}

export interface WireObject extends ObjectMeta {
  id: string;
  type_id: string;
  title: string;
  /** Rich title runs; `null` = plain title. Merged together with `title` (`field_hlc.title`). */
  title_runs: Json[] | null;
  /** Retired from the contract: passthrough only (`spec/text.md`). */
  content: string;
  properties: JsonObject;
  /** Derived from the content; never edited by hand nor unioned (`spec/object.md`). */
  links: string[];
  /** Targets of the properties that are still present. */
  property_links: string[];
  created_at: string;
  updated_at: string;
  /** ISO-8601 UTC time the object went to the trash; `""` = alive. */
  trashed_at: string;
  /** `1` = the current contract; absent/`0` = pre-E2EE data. Merges by max. */
  schema_version: number;
}

export function emptyMeta(): ObjectMeta {
  return { hlc: '', field_hlc: {}, block_hlc: {}, deleted_blocks: {}, block_anchor: {} };
}

/** Copies the metadata out of an object (what `stamp` takes as `prevMeta`). */
export function metaOf(o: WireObject): ObjectMeta {
  return {
    hlc: o.hlc,
    field_hlc: { ...o.field_hlc },
    block_hlc: { ...o.block_hlc },
    deleted_blocks: { ...o.deleted_blocks },
    block_anchor: { ...o.block_anchor },
  };
}

const TASK_STATUS_ALIASES: Record<string, string> = {
  opt_done: 'done',
  done: 'done',
  hecho: 'done',
  completada: 'done',
  completed: 'done',
  opt_in_progress: 'in_progress',
  in_progress: 'in_progress',
  doing: 'in_progress',
  en_progreso: 'in_progress',
  opt_todo: 'todo',
  todo: 'todo',
};

/** Legacy task status aliases → canonical id (`spec/types.md`); unknown values stay untouched. */
export function normalizeTaskStatus(raw: string): string {
  const mapped = TASK_STATUS_ALIASES[raw.trim().toLowerCase()];
  return mapped !== undefined ? mapped : raw;
}

/** Decodes wire JSON into the total shape the contract uses; unknown fields are ignored. */
export function readWireObject(v: Json | undefined): WireObject {
  const o: JsonObject = isJsonObject(v) ? v : {};
  const runs = o['title_runs'];
  const typeId = asString(o['type_id']);
  let properties: JsonObject = isJsonObject(o['properties']) ? o['properties'] : {};
  if (typeId.trim().toLowerCase() === 'task' && typeof properties['status'] === 'string') {
    const norm = normalizeTaskStatus(properties['status']);
    if (norm !== properties['status']) properties = { ...properties, status: norm };
  }
  return {
    id: asString(o['id']),
    type_id: typeId,
    title: asString(o['title']),
    title_runs: Array.isArray(runs) ? runs : null,
    content: asString(o['content']),
    properties,
    links: readStringList(o['links']),
    property_links: readStringList(o['property_links']),
    created_at: asString(o['created_at']),
    updated_at: asString(o['updated_at']),
    hlc: asString(o['hlc']),
    trashed_at: asString(o['trashed_at']),
    schema_version: readSchemaVersion(o['schema_version']),
    field_hlc: readStampMap(o['field_hlc']),
    block_hlc: readStampMap(o['block_hlc']),
    deleted_blocks: readStampMap(o['deleted_blocks']),
    block_anchor: readAnchorMap(o['block_anchor']),
  };
}

/** The wire form: empty strings, maps and lists are omitted, like Go's `omitempty` tags. */
export function wireObjectJson(o: WireObject): JsonObject {
  const out: JsonObject = {
    id: o.id,
    type_id: o.type_id,
    title: o.title,
    properties: o.properties,
    created_at: o.created_at,
    updated_at: o.updated_at,
  };
  // `links` always travels, as an array (spec/fixtures/object has `"links": []`).
  out['links'] = o.links;
  if (o.title_runs !== null) out['title_runs'] = o.title_runs;
  if (o.content !== '') out['content'] = o.content;
  if (o.property_links.length > 0) out['property_links'] = o.property_links;
  if (o.hlc !== '') out['hlc'] = o.hlc;
  if (o.trashed_at !== '') out['trashed_at'] = o.trashed_at;
  if (o.schema_version !== 0) out['schema_version'] = o.schema_version;
  if (hasEntries(o.field_hlc)) out['field_hlc'] = o.field_hlc;
  if (hasEntries(o.block_hlc)) out['block_hlc'] = o.block_hlc;
  if (hasEntries(o.deleted_blocks)) out['deleted_blocks'] = o.deleted_blocks;
  if (hasEntries(o.block_anchor)) out['block_anchor'] = anchorJson(o.block_anchor);
  return out;
}

function hasEntries(m: Record<string, unknown>): boolean {
  return Object.keys(m).length > 0;
}

function anchorJson(m: Record<string, BlockAnchor>): JsonObject {
  const out: JsonObject = {};
  for (const [id, a] of Object.entries(m)) out[id] = { after: a.after, hlc: a.hlc };
  return out;
}

function readStampMap(v: Json | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isJsonObject(v)) return out;
  for (const [key, value] of Object.entries(v)) {
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

function readAnchorMap(v: Json | undefined): Record<string, BlockAnchor> {
  const out: Record<string, BlockAnchor> = {};
  if (!isJsonObject(v)) return out;
  for (const [id, value] of Object.entries(v)) {
    if (!isJsonObject(value)) continue;
    out[id] = { after: asString(value['after']), hlc: asString(value['hlc']) };
  }
  return out;
}

function readStringList(v: Json | undefined): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === 'string');
}

function readSchemaVersion(v: Json | undefined): number {
  const n = asNumber(v);
  return n === null ? 0 : Math.trunc(n);
}
