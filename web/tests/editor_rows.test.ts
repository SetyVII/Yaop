import { describe, expect, it } from 'vitest';
import type { Block } from '../src/core/model/doc';
import { blockToMarkdown } from '../src/editor/markdown';
import { buildRows, readBlocks, sameRow } from '../src/editor/rows';

const p = (id: string, extra: Record<string, unknown> = {}): Block =>
  ({ id, type: 'paragraph', runs: [{ text: id }], ...extra }) as Block;

describe('buildRows', () => {
  it('marks the position of each block inside its group run', () => {
    const rows = buildRows([p('a', { group_id: 'g' }), p('b', { group_id: 'g' }), p('c', { group_id: 'g' }), p('d')]);
    expect(rows.map((row) => row.group)).toEqual(['start', 'middle', 'end', 'none']);
    expect(rows.map((row) => row.first)).toEqual([true, false, false, false]);
  });

  it('a lone grouped block is single', () => {
    expect(buildRows([p('a', { group_id: 'g' }), p('b')])[0]?.group).toBe('single');
  });

  it('rows of the same block compare equal', () => {
    const [a] = buildRows([p('a')]);
    const [b] = buildRows([p('a')]);
    expect(a && b && sameRow(a, b)).toBe(true);
  });

  it('reads no blocks from a missing object', () => {
    expect(readBlocks(undefined)).toEqual([]);
  });
});

describe('blockToMarkdown', () => {
  it('writes marks, headings, lists and todos', () => {
    expect(blockToMarkdown({ id: 'h', type: 'heading', level: 2 } as Block, [{ text: 'T', bold: true }])).toBe('## **T**');
    expect(blockToMarkdown({ id: 'l', type: 'bullet_list', indent: 2 } as Block, [{ text: 'x' }])).toBe('  - x');
    expect(blockToMarkdown({ id: 't', type: 'todo', checked: true } as Block, [{ text: 'done' }])).toBe('- [x] done');
    expect(blockToMarkdown({ id: 'q', type: 'paragraph' } as Block, [{ text: 'site', href: 'https://a.b' }])).toBe('[site](https://a.b)');
  });
});
