// Block-level rules of the contract: the flat sequence with groups (`spec/text.md` §Block), the
// `links` and `property_links` derivations and `tagKey` (`spec/object.md`).
//
// Blocks are JSON objects: the wire keeps fields this client does not model, and the merge must
// compare them verbatim (`spec/text.md` §Unknown fields).

import { asString, compareCodePoints, isJsonObject, Json, JsonObject } from '../model/wire';
import { WireObject } from '../model/wireobject';

/** Id of a wire block; `""` when it has none, like the reference implementation. */
export function blockId(b: JsonObject): string {
  return asString(b['id']);
}

/** The sequence of ids of a flat block list (`field_hlc.order` is this list). */
export function blockIds(blocks: readonly JsonObject[]): string[] {
  return blocks.map(blockId);
}

/** Top-level blocks of an object, flattened, in sequence. */
export function wireBlocks(props: JsonObject | undefined): JsonObject[] {
  const raw = props?.['blocks'];
  if (!Array.isArray(raw)) return [];
  return flattenGroups(raw.filter(isJsonObject));
}

/**
 * Turns nested groups (`{type:"group", children:[…]}`, doc/1) into flat blocks with `group_id`
 * (doc/3) so the merge works block by block, whatever shape each side sent (`spec/text.md`).
 * A group without children becomes a paragraph that keeps its id, as in the reference.
 */
export function flattenGroups(list: readonly JsonObject[]): JsonObject[] {
  if (!list.some((b) => b['type'] === 'group')) return [...list];
  const out: JsonObject[] = [];
  for (const b of list) {
    if (b['type'] !== 'group') {
      out.push(b);
      continue;
    }
    const gid = blockId(b);
    const kids = Array.isArray(b['children']) ? b['children'].filter(isJsonObject) : [];
    if (kids.length === 0) {
      const p: JsonObject = {};
      for (const [k, v] of Object.entries(b)) {
        if (k !== 'children') p[k] = v;
      }
      p['type'] = 'paragraph';
      p['group_id'] = gid;
      out.push(p);
      continue;
    }
    for (const kid of kids) out.push({ ...kid, group_id: gid });
  }
  return out;
}

/**
 * `links` of `spec/object.md`: the ordered set (sorted, deduplicated, own id excluded) of what
 * the content references — mentions, tags, dates in `title_runs` and in every block (group
 * children included), embeds, bookmarks and media assets.
 */
export function deriveLinks(o: WireObject): string[] {
  const ids = new Set<string>();
  const add = (id: string): void => {
    if (id !== '' && id !== o.id) ids.add(id);
  };
  walkRuns(o.title_runs, add);
  walkBlocks(wireBlocks(o.properties), add);
  // A whiteboard references its placed objects and what its notes mention (spec/whiteboard.md).
  for (const [key, value] of Object.entries(o.properties)) {
    if (!key.startsWith('wb:') || !isJsonObject(value)) continue;
    if (value['kind'] === 'object') add(asString(value['object_id']));
    else if (value['kind'] === 'note' || value['kind'] === 'text') {
      const runs = value['runs'];
      walkRuns(Array.isArray(runs) ? runs : null, add);
    }
  }
  return [...ids].sort(compareCodePoints);
}

function walkRuns(runs: readonly Json[] | null, add: (id: string) => void): void {
  if (runs === null) return;
  for (const value of runs) {
    if (!isJsonObject(value)) continue;
    // A mention wins over a tag, a tag over a date: only one reference per run.
    const objectId = asString(value['object_id']);
    if (objectId !== '') {
      add(objectId);
      continue;
    }
    const tagId = asString(value['tag_id']);
    if (tagId !== '') {
      add(tagId);
      continue;
    }
    const tagName = asString(value['tag_name']);
    if (tagName !== '') {
      add(tagKey(tagName));
      continue;
    }
    const date = asString(value['date']);
    if (date.length >= 10) add('daily-' + date.slice(0, 10));
  }
}

function walkBlocks(blocks: readonly JsonObject[], add: (id: string) => void): void {
  for (const b of blocks) {
    const runs = b['runs'];
    walkRuns(Array.isArray(runs) ? runs : null, add);
    const type = b['type'];
    if (type === 'embed' || type === 'bookmark') {
      const id = asString(b['object_id']);
      if (id !== '') add(id);
    } else if (type === 'image' || type === 'audio' || type === 'pdf') {
      const asset = asString(b['asset_id']);
      if (asset !== '') add('media_' + asset);
    }
    const kids = b['children'];
    if (Array.isArray(kids)) walkBlocks(kids.filter(isJsonObject), add);
  }
}

const TAG_KEY_CHAR = /^[\p{L}\p{Nd}_]$/u;

/** `tagKey(name)` of `spec/object.md`: `tag_` + the name lowercased and reduced to word chars. */
export function tagKey(name: string): string {
  let n = name.trim();
  if (n.startsWith('#')) n = n.slice(1);
  n = n.trim().toLowerCase().replace(/ /g, '_');
  let key = '';
  for (const ch of n) {
    if (TAG_KEY_CHAR.test(ch)) key += ch;
  }
  return 'tag_' + key;
}

const LEADING_DATE = /^\d{4}-\d{2}-\d{2}/;
const PROPERTY_LINK_SKIP = new Set(['blocks', 'aliases', 'summary', 'icon', 'cover', 'pinned', 'is_template']);

/**
 * The `property_links` a client writes on save (`spec/object.md` §property_links): from the
 * properties alone, same as Go `DerivePropertyLinks`, Kotlin and C++.
 */
export function derivePropertyLinks(id: string, props: JsonObject): string[] {
  const out = new Set<string>();
  const dateOf = (s: string): string | null => (LEADING_DATE.test(s) ? `daily-${s.slice(0, 10)}` : null);
  for (const [key, value] of Object.entries(props)) {
    if (PROPERTY_LINK_SKIP.has(key)) continue;
    if (typeof value === 'string') {
      const d = dateOf(value);
      if (d !== null) out.add(d);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item !== 'string') continue;
        if (key === 'tags') {
          const name = item.trim();
          if (name.replace(/^#/, '').trim() === '') continue;
          out.add(name.startsWith('tag_') ? name : tagKey(name));
        } else if (item !== '') {
          out.add(dateOf(item) ?? item);
        }
      }
    }
  }
  out.delete(id);
  return [...out].sort(compareCodePoints);
}

/**
 * `property_links` of `spec/object.md`: keeps the ids that still appear as a property value, as
 * `tagKey(value)` or as `daily-<value>` (`spec/merge.md` §Merge 6).
 */
export function filterPresent(ids: readonly string[], props: JsonObject | undefined): string[] {
  if (ids.length === 0) return [];
  const present = new Set<string>();
  const mark = (s: string): void => {
    present.add(s);
    present.add(tagKey(s));
    if (s.length >= 10 && s[4] === '-' && s[7] === '-') present.add('daily-' + s.slice(0, 10));
  };
  for (const [key, value] of Object.entries(props ?? {})) {
    if (key === 'blocks') continue;
    if (typeof value === 'string') {
      mark(value);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string') mark(item);
      }
    }
  }
  const out: string[] = [];
  for (const id of ids) {
    if (present.has(id) || present.has(id.startsWith('tag_') ? id.slice(4) : id)) out.push(id);
  }
  return out.sort(compareCodePoints);
}
