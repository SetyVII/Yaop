// Generative test of the block editor: random documents, long random interaction sequences, and
// the invariants that must hold after every single step whatever the user did.

import { describe, expect, it } from 'vitest';
import type { Block } from '../src/core/model/doc';
import {
  MAX_LEVEL,
  childIndices,
  duplicateBlock,
  hiddenChildCount,
  idOf,
  indentBlock,
  insertAfter,
  isCollapsedToggle,
  isTextBlock,
  levelOf,
  mergeBackward,
  moveBlock,
  moveSubtree,
  removeBlock,
  renumber,
  splitBlock,
  textOf,
  typeOf,
  visibleIndices,
  type BlocksResult,
} from '../src/editor/blockops';
import { normalizeBlocks } from '../src/core/model/doc';
import { seeded, type Rng } from './support/random';

const TYPES = [
  'paragraph', 'heading', 'bullet_list', 'numbered_list', 'alphabetic_list', 'roman_list',
  'todo', 'toggle', 'quote', 'callout', 'code', 'divider',
];

function randomDoc(rng: Rng, size: number): Block[] {
  const raw = Array.from({ length: size }, (_, at) => {
    const type = rng.pick(TYPES);
    const text = rng.chance(0.25) ? '' : `w${at} ${rng.pick(['uno', 'dos tres', 'ñ é 🚀'])}`;
    const level = rng.int(4);
    return {
      id: `b${at}`,
      type,
      ...(type === 'divider' ? {} : { text, runs: text === '' ? [] : [{ text }] }),
      ...(level > 0 && type !== 'code' && type !== 'divider' ? { indent: level + 1 } : {}),
      ...(type === 'heading' ? { level: 1 + rng.int(4) } : {}),
      ...(type === 'toggle' ? { expanded: rng.chance(0.5) } : {}),
      ...(type === 'todo' ? { checked: rng.chance(0.5) } : {}),
      ...(rng.chance(0.15) ? { group_id: `g${rng.int(3)}` } : {}),
    };
  });
  return renumber(normalizeBlocks(raw, raw));
}

/** Every character of the document, order aside: an edit may move text, never lose it. */
function letters(blocks: readonly Block[]): string {
  return [...blocks.map(textOf).join('')].sort().join('');
}

/** A random offset that does not cut a surrogate pair (a caret never sits inside one). */
function caret(rng: Rng, text: string): number {
  return [...text].slice(0, rng.int([...text].length + 1)).join('').length;
}

/** Which blocks each collapsed toggle hides. */
function hiddenBy(blocks: readonly Block[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  blocks.forEach((block, index) => {
    if (hiddenChildCount(blocks, index) > 0) {
      out.set(idOf(block), childIndices(blocks, index).map((at) => idOf(blocks[at] as Block)));
    }
  });
  return out;
}

function checkDocument(blocks: readonly Block[], where: string): void {
  const ids = blocks.map(idOf);
  expect(new Set(ids).size, `${where}: unique ids`).toBe(ids.length);
  expect(blocks.length, `${where}: never empty`).toBeGreaterThan(0);
  for (const block of blocks) {
    expect(levelOf(block), `${where}: level`).toBeLessThanOrEqual(MAX_LEVEL);
    expect(levelOf(block), `${where}: level`).toBeGreaterThanOrEqual(0);
  }
  expect(normalizeBlocks([...blocks], [...blocks]), `${where}: already canonical`).toEqual(blocks);
  expect(renumber(blocks), `${where}: numbering is settled`).toEqual(blocks);
}

function checkFocusVisible(result: BlocksResult, where: string): void {
  if (!result.focus) return;
  const focus = result.focus.id;
  const visible = visibleIndices(result.blocks).map((at) => idOf(result.blocks[at] as Block));
  expect(visible, `${where}: the caret lands on a visible block`).toContain(focus);
}

describe('editor: random interactions', () => {
  for (let seed = 1; seed <= 120; seed += 1) {
    it(`seed ${seed}`, () => {
      const rng = seeded(seed);
      let blocks = randomDoc(rng, 4 + rng.int(20));
      checkDocument(blocks, `seed ${seed} start`);
      for (let step = 0; step < 120; step += 1) {
        const visible = visibleIndices(blocks);
        const index = rng.pick(visible);
        const block = blocks[index] as Block;
        const op = rng.pick(['split', 'split', 'merge', 'merge', 'indent', 'move', 'drag', 'duplicate', 'insert', 'remove', 'fold'] as const);
        const where = `seed ${seed} step ${step} ${op} ${typeOf(block)}@${index}`;
        const before = blocks;
        const text = letters(before);
        let result: BlocksResult = { blocks };
        switch (op) {
          case 'split':
            if (!isTextBlock(block)) continue;
            result = splitBlock(blocks, index, caret(rng, textOf(block)));
            break;
          case 'merge':
            if (!isTextBlock(block)) continue;
            result = mergeBackward(blocks, index);
            break;
          case 'indent':
            result = indentBlock(blocks, index, rng.chance(0.5) ? 1 : -1);
            break;
          case 'move':
            result = moveBlock(blocks, index, rng.chance(0.5) ? 1 : -1);
            break;
          case 'drag':
            result = moveSubtree(blocks, index, rng.int(blocks.length + 1), rng.int(MAX_LEVEL + 1));
            break;
          case 'duplicate':
            if (blocks.length > 40) continue;
            result = duplicateBlock(blocks, index);
            break;
          case 'insert':
            if (blocks.length > 40) continue;
            result = insertAfter(blocks, index);
            break;
          case 'remove':
            result = removeBlock(blocks, index);
            break;
          case 'fold':
            if (typeOf(block) !== 'toggle') continue;
            result = { blocks: renumber(blocks.map((item, at) => (at === index ? { ...item, expanded: isCollapsedToggle(item) } : item))) };
            break;
        }
        blocks = result.blocks;
        checkDocument(blocks, where);
        if (op !== 'duplicate' && op !== 'remove') {
          expect(letters(blocks), `${where}: no text lost or invented`).toBe(text);
        }
        if (op === 'split' || op === 'merge' || op === 'indent') {
          checkFocusVisible(result, where);
          // What a closed toggle hides stays its own, untouched, while other text is edited.
          const now = hiddenBy(blocks);
          for (const [toggle, children] of hiddenBy(before)) {
            const still = blocks.find((item) => idOf(item) === toggle);
            if (toggle === idOf(block)) continue;
            if (still && isCollapsedToggle(still)) expect(now.get(toggle) ?? [], `${where}: children of ${toggle}`).toEqual(children);
          }
        }
      }
    });
  }
});
