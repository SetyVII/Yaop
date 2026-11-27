// Stamp: every value a save changed gets an HLC (`spec/merge.md` §Stamp, yaop-sync/1).
//
// Pure: takes the previous wire state (or `null` for a new object), the next one and the previous
// metadata, and returns the metadata to store. Nothing changed means the metadata comes back
// untouched, so an idle save does not move the clocks nor the anchors.

import { canonicalJson, jsonEqual, JsonObject } from '../model/wire';
import { BlockAnchor, ObjectMeta, WireObject } from '../model/wireobject';
import { blockId, blockIds, wireBlocks } from './blocks';

const FIELD_TITLE = 'title';
const FIELD_TYPE = 'type_id';
const FIELD_ORDER = 'order';
const FIELD_TRASHED = 'trashed_at';
const PROP_PREFIX = 'p:';
const PROP_BLOCKS = 'blocks';

/**
 * Marks what changed between `prev` and `next` with `now`.
 *
 * `prevMeta` is the metadata of `prev` as stored (a client may keep it outside the object); it is
 * returned as-is when the save changes nothing.
 */
export function stamp(
  prev: WireObject | null,
  next: WireObject,
  prevMeta: ObjectMeta,
  now: string,
): ObjectMeta {
  const field: Record<string, string> = { ...prevMeta.field_hlc };
  const blockH: Record<string, string> = { ...prevMeta.block_hlc };
  const deleted: Record<string, string> = { ...prevMeta.deleted_blocks };
  // Tombstones keep their anchor: a deleted block still holds the gap of its followers.
  const anchor: Record<string, BlockAnchor> = { ...prevMeta.block_anchor };
  let changed = false;
  const mark = (m: Record<string, string>, key: string): void => {
    m[key] = now;
    changed = true;
  };

  const prevBlocks = prev === null ? [] : wireBlocks(prev.properties);
  const nextBlocks = wireBlocks(next.properties);
  const prevProps: JsonObject = prev === null ? {} : prev.properties;

  // 1. title (with title_runs as one field) and type_id.
  if (
    prev === null ||
    canonicalJson([prev.title, prev.title_runs]) !== canonicalJson([next.title, next.title_runs])
  ) {
    mark(field, FIELD_TITLE);
  }
  if (prev === null || prev.type_id !== next.type_id) {
    mark(field, FIELD_TYPE);
  }

  // 2. trashed_at: its presence or value changed (a trash or a restore). A new object is
  //    stamped only if it already has the field.
  if ((prev === null ? '' : prev.trashed_at) !== next.trashed_at) mark(field, FIELD_TRASHED);

  // 3. every property key except blocks, present on either side (appearing/disappearing included).
  const keys = new Set<string>([...Object.keys(prevProps), ...Object.keys(next.properties)]);
  keys.delete(PROP_BLOCKS);
  for (const k of keys) {
    const inPrev = hasOwn(prevProps, k);
    const inNext = hasOwn(next.properties, k);
    if (inPrev !== inNext || !jsonEqual(prevProps[k], next.properties[k])) {
      mark(field, PROP_PREFIX + k);
    }
  }

  // 4. a new or edited block gets the save's stamp and stops being a tombstone.
  const prevById = new Map<string, JsonObject>();
  for (const b of prevBlocks) prevById.set(blockId(b), b);
  const nextIds = new Set<string>();
  for (const b of nextBlocks) {
    const id = blockId(b);
    nextIds.add(id);
    const old = prevById.get(id);
    if (old === undefined || !jsonEqual(old, b)) {
      mark(blockH, id);
      delete deleted[id];
    }
  }

  // 5. anchoring: every block whose predecessor changed (new ones included) is re-anchored to
  //    the block it now follows, with the save's stamp. The rest keep their anchoring event.
  const prevPredecessor = new Map<string, string>();
  prevBlocks.forEach((b, i) => {
    prevPredecessor.set(blockId(b), i === 0 ? '' : blockId(prevBlocks[i - 1]!));
  });
  nextBlocks.forEach((b, i) => {
    const id = blockId(b);
    const pred = i === 0 ? '' : blockId(nextBlocks[i - 1]!);
    if (prevPredecessor.get(id) !== pred) anchor[id] = { after: pred, hlc: now };
  });

  // 6. a block gone from next leaves a tombstone and loses its live stamp.
  for (const b of prevBlocks) {
    const id = blockId(b);
    if (!nextIds.has(id)) {
      mark(deleted, id);
      delete blockH[id];
    }
  }

  // 7. the id sequence changed.
  if (
    canonicalJson(blockIds(prevBlocks)) !== canonicalJson(blockIds(nextBlocks)) &&
    (prev !== null || nextBlocks.length > 0)
  ) {
    mark(field, FIELD_ORDER);
  }

  // 8. the object's own stamp moves only when something changed.
  if (!changed) return prevMeta;
  return {
    hlc: now,
    field_hlc: field,
    block_hlc: blockH,
    deleted_blocks: deleted,
    block_anchor: anchor,
  };
}

function hasOwn(o: JsonObject, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, key);
}
