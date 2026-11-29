// Block mode operations (`src/editor/blockselect.ts`): range, group, duplicate, delete and the
// move to another object, with the semantics of `pkmcore/editor` (blockops, objectops).

import { describe, expect, it } from 'vitest';
import type { Block } from '../src/core/model/doc';
import { idOf, levelOf } from '../src/editor/blockops';
import {
  appendMoved,
  groupRun,
  moveRun,
  duplicateSelected,
  rangeIds,
  removeSelected,
  stepRow,
  takeBlocks,
  toggleGroupSelected,
} from '../src/editor/blockselect';

function p(id: string, text = id, level = 0, extra: Record<string, unknown> = {}): Block {
  const block: Block = { id, type: 'paragraph', text, runs: [{ text }], ...extra } as Block;
  if (level > 0) block['indent'] = level + 1;
  return block;
}

const ids = (blocks: readonly Block[]) => blocks.map(idOf);

describe('rangeIds', () => {
  it('spans visible rows in both directions', () => {
    const doc = [p('a'), p('b'), p('c'), p('d')];
    expect(rangeIds(doc, 'b', 'd')).toEqual(['b', 'c', 'd']);
    expect(rangeIds(doc, 'c', 'a')).toEqual(['a', 'b', 'c']);
  });

  it('brings the hidden children of a collapsed toggle', () => {
    const doc = [p('a'), { id: 't', type: 'toggle', text: 't', runs: [{ text: 't' }], expanded: false } as Block, p('c1', 'c1', 1), p('d')];
    expect(rangeIds(doc, 't', 'd')).toEqual(['t', 'c1', 'd']);
  });

  it('steps through visible rows and clamps at the ends', () => {
    const doc = [p('a'), p('b')];
    expect(stepRow(doc, 'a', -1)).toBe('a');
    expect(stepRow(doc, 'a', 1)).toBe('b');
    expect(stepRow(doc, 'b', 5)).toBe('b');
  });
});

describe('group, duplicate, delete', () => {
  it('groups under one id, and a second toggle dissolves the group', () => {
    const doc = [p('a'), p('b'), p('c')];
    const grouped = toggleGroupSelected(doc, new Set(['a', 'b'])).blocks;
    expect(grouped[0]!['group_id']).toBeTruthy();
    expect(grouped[1]!['group_id']).toBe(grouped[0]!['group_id']);
    expect(grouped[2]!['group_id']).toBeUndefined();
    const ungrouped = toggleGroupSelected(grouped, new Set(['a', 'b'])).blocks;
    expect(ungrouped[0]!['group_id']).toBe('');
  });

  it('duplicates the selection after its last block with fresh ids', () => {
    const doc = [p('a'), p('b'), p('c')];
    const out = duplicateSelected(doc, new Set(['a', 'b'])).blocks;
    expect(out.map((b) => b['text'])).toEqual(['a', 'b', 'a', 'b', 'c']);
    expect(new Set(ids(out)).size).toBe(5);
  });

  it('deletes and focuses the block above; never leaves an empty document', () => {
    const doc = [p('a'), p('b'), p('c')];
    const out = removeSelected(doc, new Set(['b', 'c']));
    expect(ids(out.blocks)).toEqual(['a']);
    expect(out.focus?.id).toBe('a');
    const all = removeSelected(doc, new Set(['a', 'b', 'c']));
    expect(all.blocks).toHaveLength(1);
    expect(all.blocks[0]!['type']).toBe('paragraph');
  });
});

describe('takeBlocks (move to another object)', () => {
  it('takes each block with its subtree and shifts indents to level 0', () => {
    const doc = [p('a'), p('b', 'b', 1), p('b1', 'b1', 2), p('c', 'c', 1), p('d')];
    const out = takeBlocks(doc, new Set(['b']));
    expect(ids(out.moved)).toEqual(['b', 'b1']);
    expect(out.moved.map(levelOf)).toEqual([0, 1]);
    expect(ids(out.kept)).toEqual(['a', 'c', 'd']);
    expect(out.at).toBe(1);
  });

  it('keeps document order for a scattered selection', () => {
    const doc = [p('a'), p('b'), p('c'), p('d')];
    const out = takeBlocks(doc, new Set(['d', 'b']));
    expect(ids(out.moved)).toEqual(['b', 'd']);
    expect(ids(out.kept)).toEqual(['a', 'c']);
  });

  it('appends to the target, replacing a lone empty paragraph', () => {
    const moved = [p('x')];
    expect(ids(appendMoved([p('e', '')], moved))).toEqual(['x']);
    expect(ids(appendMoved([p('e', 'hola')], moved))).toEqual(['e', 'x']);
  });
});

describe('groups move as one block', () => {
  const g = (id: string, level = 0) => p(id, id, level, { group_id: 'G' });

  it('finds the group run with the children of its last member', () => {
    const doc = [p('a'), g('g1'), g('g2'), p('c', 'c', 1), p('d')];
    expect(groupRun(doc, 2)).toEqual({ start: 1, end: 4 });
    expect(groupRun(doc, 0)).toBeNull();
  });

  it('moves the whole run and keeps relative depth', () => {
    const doc = [p('a'), g('g1'), g('g2', 1), p('d')];
    const down = moveRun(doc, 1, 3, 4, 0).blocks;
    expect(ids(down)).toEqual(['a', 'd', 'g1', 'g2']);
    expect(down.map(levelOf)).toEqual([0, 0, 0, 1]);
    const nested = moveRun(doc, 1, 3, 0, 3).blocks;
    expect(ids(nested)).toEqual(['g1', 'g2', 'a', 'd']);
    expect(nested[0] && levelOf(nested[0])).toBe(0);
  });

  it('dropping inside itself changes nothing', () => {
    const doc = [g('g1'), g('g2'), p('d')];
    expect(ids(moveRun(doc, 0, 2, 1, 0).blocks)).toEqual(['g1', 'g2', 'd']);
  });
});
