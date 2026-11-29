// Block mode (`docs/keyboard.md` §4.2–4.4): pure operations on a set of selected blocks.
//
// A selection is a run of visible rows between an anchor and a cursor. The children hidden under
// a selected collapsed toggle travel with it, so deleting or moving a toggle never strands them.
// Group and duplicate follow `pkmcore/editor/blockops.cpp`, the move follows
// `pkmcore/editor/objectops.cpp` (`moveBlocksToObject`).

import type { Block } from '../core/model/doc';
import { asString } from '../core/model/wire';
import { displayTextOf, runsOf } from './runs';
import {
  INDENTLESS_TYPES,
  MAX_LEVEL,
  appendBlock,
  childIndices,
  freshId,
  idOf,
  isCollapsedToggle,
  levelOf,
  renumber,
  typeOf,
  visibleIndices,
  withLevel,
  type BlocksResult,
} from './blockops';

/** Ids from `anchorId` to `cursorId` in document order (visible rows + hidden children). */
export function rangeIds(blocks: readonly Block[], anchorId: string, cursorId: string): string[] {
  const visible = visibleIndices(blocks);
  const a = visible.findIndex((index) => idOf(blocks[index] as Block) === anchorId);
  const c = visible.findIndex((index) => idOf(blocks[index] as Block) === cursorId);
  if (a < 0 || c < 0) return [];
  const out: string[] = [];
  for (let at = Math.min(a, c); at <= Math.max(a, c); at += 1) {
    const index = visible[at] as number;
    const block = blocks[index] as Block;
    out.push(idOf(block));
    if (isCollapsedToggle(block)) for (const child of childIndices(blocks, index)) out.push(idOf(blocks[child] as Block));
  }
  return out;
}

/** The visible row `delta` steps from `id` (clamped to the document), for ↑/↓ in block mode. */
export function stepRow(blocks: readonly Block[], id: string, delta: number): string {
  const visible = visibleIndices(blocks);
  const at = visible.findIndex((index) => idOf(blocks[index] as Block) === id);
  if (at < 0) return id;
  const target = visible[Math.max(0, Math.min(visible.length - 1, at + delta))] as number;
  return idOf(blocks[target] as Block);
}

/** Copies of the selected blocks, in order, right after the last selected one. */
export function duplicateSelected(blocks: readonly Block[], ids: ReadonlySet<string>): BlocksResult {
  let last = -1;
  blocks.forEach((block, index) => {
    if (ids.has(idOf(block))) last = index;
  });
  if (last < 0) return { blocks: [...blocks] };
  const copies = blocks.filter((block) => ids.has(idOf(block))).map((block) => ({ ...block, id: freshId() }));
  return { blocks: renumber([...blocks.slice(0, last + 1), ...copies, ...blocks.slice(last + 1)]) };
}

/** One shared `group_id`; if they already share one, the group is dissolved (Ctrl+G). */
export function toggleGroupSelected(blocks: readonly Block[], ids: ReadonlySet<string>): BlocksResult {
  const groups = new Set(blocks.filter((block) => ids.has(idOf(block))).map((block) => asString(block['group_id'])));
  if (groups.size === 0) return { blocks: [...blocks] };
  const [only] = [...groups];
  const target = groups.size === 1 && only !== '' ? '' : freshId();
  return { blocks: blocks.map((block) => (ids.has(idOf(block)) ? { ...block, group_id: target } : block)) };
}

/**
 * Deletes the selected blocks. Focus goes to the block above the first one deleted; a document
 * is never empty, so deleting everything leaves one paragraph.
 */
export function removeSelected(blocks: readonly Block[], ids: ReadonlySet<string>): BlocksResult {
  const first = blocks.findIndex((block) => ids.has(idOf(block)));
  if (first < 0) return { blocks: [...blocks] };
  const kept = blocks.filter((block) => !ids.has(idOf(block)));
  if (kept.length === 0) {
    const empty = appendBlock([]);
    return { blocks: empty.blocks, focus: empty.focus };
  }
  const target = kept[Math.max(0, first - 1)] as Block;
  return { blocks: renumber(kept), focus: { id: idOf(target), start: -1 } };
}

/** What `takeBlocks` leaves behind and what it carries away. */
export interface TakenBlocks {
  kept: Block[];
  moved: Block[];
  /** Index in `kept` where the first moved block was (where a link to them can go). */
  at: number;
}

/**
 * Takes the selected blocks, each with its whole indent subtree, out of a document. Indents are
 * shifted so the shallowest moved block lands at level 0; ids are kept, so a move between two
 * objects merges as a delete in one and an insert in the other (`spec/merge.md`).
 */
export function takeBlocks(blocks: readonly Block[], ids: ReadonlySet<string>): TakenBlocks {
  const take = blocks.map(() => false);
  blocks.forEach((block, index) => {
    if (!ids.has(idOf(block)) || take[index]) return;
    take[index] = true;
    for (const child of childIndices(blocks, index)) take[child] = true;
  });
  const first = take.indexOf(true);
  if (first < 0) return { kept: [...blocks], moved: [], at: 0 };
  const min = Math.min(...blocks.filter((_, index) => take[index]).map(levelOf));
  const moved = blocks.filter((_, index) => take[index]).map((block) => withLevel(block, levelOf(block) - min));
  const kept = blocks.filter((_, index) => !take[index]);
  return { kept: renumber(kept), moved: renumber(moved), at: first - take.slice(0, first).filter(Boolean).length };
}

/** Blocks appended to a target document; a target that is one empty paragraph is replaced. */
export function appendMoved(target: readonly Block[], moved: readonly Block[]): Block[] {
  const only = target[0];
  const blank = target.length === 1 && only !== undefined && asString(only['type']) === 'paragraph' && displayTextOf(runsOf(only)).trim() === '';
  return renumber(blank ? [...moved] : [...target, ...moved]);
}

/**
 * The `group_id` run around `index` (`spec/text.md` §Groups) as `[start, end)`, with the children
 * of its last member. `null` when the block is not grouped.
 */
export function groupRun(blocks: readonly Block[], index: number): { start: number; end: number } | null {
  const block = blocks[index];
  const groupId = block ? asString(block['group_id']) : '';
  if (groupId === '') return null;
  const same = (at: number) => asString(blocks[at]?.['group_id']) === groupId;
  let start = index;
  while (start > 0 && same(start - 1)) start -= 1;
  let last = index;
  while (last + 1 < blocks.length && same(last + 1)) last += 1;
  const children = childIndices(blocks, last);
  return { start, end: (children[children.length - 1] ?? last) + 1 };
}

/**
 * Drag and drop of a run of blocks `[from, end)` (a whole group): it lands before the block now at
 * `to` (`blocks.length` = the end) with its first block at `level`; the rest keep their depth
 * relative to it. Same clamping as `moveSubtree`: never deeper than one below the block above.
 */
export function moveRun(blocks: readonly Block[], from: number, end: number, to: number, level: number): BlocksResult {
  const head = blocks[from];
  if (!head || end <= from) return { blocks: [...blocks] };
  const target = Math.max(0, Math.min(blocks.length, to));
  if (target > from && target < end) return { blocks: [...blocks] };
  const moved = blocks.slice(from, end);
  const rest = [...blocks.slice(0, from), ...blocks.slice(end)];
  const at = target >= end ? target - moved.length : target;
  const above = rest[at - 1];
  const maxLevel = above ? levelOf(above) + 1 : 0;
  const before = levelOf(head);
  const after = INDENTLESS_TYPES.has(typeOf(head)) ? 0 : Math.max(0, Math.min(level, maxLevel, MAX_LEVEL));
  if (at === from && after === before) return { blocks: [...blocks] };
  const shifted = moved.map((item) => withLevel(item, levelOf(item) + (after - before)));
  return { blocks: renumber([...rest.slice(0, at), ...shifted, ...rest.slice(at)]), focus: { id: idOf(head), start: 0 } };
}
