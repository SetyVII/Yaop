// Block operations of the web editor (`docs/web-plan.md` Fase 3): split, merge, indent, convert,
// Markdown prefixes, list numbering, toggle visibility and run marks.
//
// The operations are pure functions over the flat block list of `spec/text.md`, so they are the
// part of the editor that can be tested without a DOM. Every block goes through `normalizeBlocks`,
// exactly like a save does, so a test asserts the same canonical shape that reaches the wire.

import { describe, expect, it } from 'vitest';
import type { Block } from '../src/core/model/doc';
import { normalizeBlocks } from '../src/core/model/doc';
import type { Run } from '../src/core/model/spans';
import {
  MAX_LEVEL,
  alphabetic,
  appendAudioBlock,
  applyMarkdown,
  childIndices,
  duplicateBlock,
  editFields,
  indentBlock,
  insertAfter,
  isCollapsedToggle,
  levelOf,
  listMarker,
  markdownPrefix,
  mergeBackward,
  moveBlock,
  moveSubtree,
  hiddenChildCount,
  removeBlock,
  renumber,
  roman,
  splitBlock,
  splitBlockWith,
  textOf,
  visibleIndices,
} from '../src/editor/blockops';
import { applyMark, displayTextOf, rangeHasMark } from '../src/editor/runs';

let counter = 0;

function nextId(): string {
  counter += 1;
  return `b${counter}`;
}

interface BlockOptions {
  id?: string;
  text?: string;
  runs?: Run[];
  indent?: number;
  checked?: boolean;
  expanded?: boolean;
  level?: number;
  extra?: Record<string, unknown>;
}

/** A canonical block, built through the same codec a save uses. */
function block(type: string, options: BlockOptions = {}): Block {
  const raw: Record<string, unknown> = {
    id: options.id ?? nextId(),
    type,
    runs: options.runs ?? (options.text ? [{ text: options.text }] : []),
  };
  if (options.indent !== undefined) raw['indent'] = options.indent + 1;
  if (options.checked !== undefined) raw['checked'] = options.checked;
  if (options.expanded !== undefined) raw['expanded'] = options.expanded;
  if (options.level !== undefined) raw['level'] = options.level;
  Object.assign(raw, options.extra ?? {});
  const out = normalizeBlocks([raw as never]);
  const first = out[0];
  if (!first) throw new Error('empty normalization');
  return first;
}

function texts(blocks: readonly Block[]): string[] {
  return blocks.map((item) => String(item['text'] ?? ''));
}

describe('split', () => {
  it('splits a paragraph at the caret and focuses the new block', () => {
    const blocks = [block('paragraph', { text: 'hola mundo' })];
    const result = splitBlock(blocks, 0, 4);
    expect(texts(result.blocks)).toEqual(['hola', ' mundo']);
    expect(result.blocks).toHaveLength(2);
    expect(result.focus?.id).toBe(result.blocks[1]?.['id']);
    expect(result.focus?.start).toBe(0);
    // The current block keeps its id; only the new one has a fresh id.
    expect(result.blocks[0]?.['id']).toBe(blocks[0]?.['id']);
  });

  it('keeps the heading type and level on both halves', () => {
    const blocks = [block('heading', { text: 'uno dos', level: 3 })];
    const result = splitBlock(blocks, 0, 3);
    expect(result.blocks.map((b) => b['type'])).toEqual(['heading', 'heading']);
    expect(result.blocks.map((b) => b['level'])).toEqual([3, 3]);
    expect(texts(result.blocks)).toEqual(['uno', ' dos']);
  });

  it('splits a marked run without losing the mark in either half', () => {
    const blocks = [
      block('paragraph', {
        runs: [
          { text: 'normal ' },
          { text: 'negrita', bold: true },
        ],
      }),
    ];
    const result = splitBlock(blocks, 0, 10);
    expect(result.blocks[0]?.['runs']).toEqual([{ text: 'normal ' }, { text: 'neg', bold: true }]);
    expect(result.blocks[1]?.['runs']).toEqual([{ text: 'rita', bold: true }]);
  });

  it('keeps the list numbering continuous after a split', () => {
    const blocks = [
      block('numbered_list', { text: 'uno' }),
      block('numbered_list', { text: 'dos' }),
      block('numbered_list', { text: 'tres' }),
    ];
    const result = splitBlock(blocks, 1, 1);
    expect(texts(result.blocks)).toEqual(['uno', 'd', 'os', 'tres']);
    expect(result.blocks.map((b) => b['number'])).toEqual([1, 2, 3, 4]);
  });

  it('keeps the type of a todo but starts the new one unchecked', () => {
    const blocks = [block('todo', { text: 'comprar pan', checked: true })];
    const result = splitBlock(blocks, 0, 8);
    expect(result.blocks.map((b) => b['type'])).toEqual(['todo', 'todo']);
    expect(result.blocks[0]?.['checked']).toBe(true);
    expect(result.blocks[1]?.['checked']).toBe(false);
  });

  it('at offset 0 the content moves to the new block', () => {
    const blocks = [block('paragraph', { text: 'mudo' })];
    const result = splitBlock(blocks, 0, 0);
    expect(texts(result.blocks)).toEqual(['', 'mudo']);
    expect(result.focus?.id).toBe(result.blocks[1]?.['id']);
  });

  it('Enter at the end of a heading starts a paragraph', () => {
    const blocks = [block('heading', { text: 'Título', level: 2 })];
    const result = splitBlock(blocks, 0, 6);
    expect(result.blocks.map((b) => b['type'])).toEqual(['heading', 'paragraph']);
  });

  it('an empty list item leaves the list, an indented one moves out first', () => {
    const flat = [block('bullet_list', { text: 'uno' }), block('bullet_list', { text: '' })];
    const out = splitBlock(flat, 1, 0);
    expect(out.blocks.map((b) => b['type'])).toEqual(['bullet_list', 'paragraph']);
    expect(out.focus?.id).toBe(flat[1]?.['id']);

    const nested = [block('todo', { text: 'uno' }), block('todo', { text: '', indent: 1 })];
    const up = splitBlock(nested, 1, 0);
    expect(up.blocks).toHaveLength(2);
    expect(up.blocks.map((b) => b['type'])).toEqual(['todo', 'todo']);
    expect(up.blocks[1]?.['indent']).toBeUndefined();
  });

  it('Enter in an open toggle starts its first child', () => {
    const blocks = [block('toggle', { text: 'Más', expanded: true })];
    const result = splitBlock(blocks, 0, 3);
    expect(result.blocks.map((b) => b['type'])).toEqual(['toggle', 'paragraph']);
    expect(result.blocks[1]?.['indent']).toBe(2); // wire indent = level + 1
  });

  it('uses the halves read from the DOM when they are given', () => {
    const blocks = [block('paragraph', { text: 'viejo' })];
    const result = splitBlockWith(blocks, 0, [{ text: 'nue' }], [{ text: 'vo' }]);
    expect(texts(result.blocks)).toEqual(['nue', 'vo']);
  });
});

describe('merge (backspace at the start)', () => {
  it('joins the runs and keeps their marks, merging the equal neighbours', () => {
    const blocks = [
      block('paragraph', { runs: [{ text: 'hola', bold: true }] }),
      block('paragraph', { runs: [{ text: ' mundo', bold: true }, { text: '!', italic: true }] }),
    ];
    const result = mergeBackward(blocks, 1);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]?.['runs']).toEqual([
      { text: 'hola mundo', bold: true },
      { text: '!', italic: true },
    ]);
    expect(result.focus?.id).toBe(result.blocks[0]?.['id']);
    expect(result.focus?.start).toBe(4);
  });

  it('does nothing at the start of the first block', () => {
    const blocks = [block('paragraph', { text: 'primero' })];
    const result = mergeBackward(blocks, 0);
    expect(result.blocks).toHaveLength(1);
    expect(result.focus).toBeUndefined();
    expect(texts(result.blocks)).toEqual(['primero']);
  });

  it('leaves the list when the item is empty', () => {
    const blocks = [
      block('bullet_list', { text: 'uno' }),
      block('bullet_list', { text: '', indent: 1 }),
    ];
    const result = mergeBackward(blocks, 1);
    expect(result.blocks).toHaveLength(2);
    expect(result.blocks[1]?.['type']).toBe('paragraph');
    expect(levelOf(result.blocks[1] as Block)).toBe(1);
  });

  it('outdents an indented block instead of merging it', () => {
    const blocks = [
      block('paragraph', { text: 'raiz' }),
      block('bullet_list', { text: 'hijo', indent: 1 }),
    ];
    const result = mergeBackward(blocks, 1);
    expect(result.blocks).toHaveLength(2);
    expect(levelOf(result.blocks[1] as Block)).toBe(0);
    expect(result.blocks[1]?.['type']).toBe('bullet_list');
  });
});

describe('indent', () => {
  it('clamps at the deepest level the codec keeps', () => {
    const blocks = [block('bullet_list', { text: 'fondo', indent: MAX_LEVEL })];
    const result = indentBlock(blocks, 0, 1);
    expect(levelOf(result.blocks[0] as Block)).toBe(MAX_LEVEL);
    expect(result.blocks[0]?.['indent']).toBe(MAX_LEVEL + 1);
  });

  it('does not go below level 0 and omits the wire indent there', () => {
    const blocks = [block('bullet_list', { text: 'arriba' })];
    const result = indentBlock(blocks, 0, -1);
    expect(levelOf(result.blocks[0] as Block)).toBe(0);
    expect(result.blocks[0]?.['indent']).toBeUndefined();
  });

  it('moves the children with their parent', () => {
    const blocks = [
      block('bullet_list', { text: 'padre' }),
      block('bullet_list', { text: 'hijo', indent: 1 }),
      block('bullet_list', { text: 'nieto', indent: 2 }),
    ];
    const result = indentBlock(blocks, 0, 1);
    expect(result.blocks.map((b) => levelOf(b))).toEqual([1, 2, 3]);
  });
});

describe('move up/down (moveBlock)', () => {
  const doc = () => [
    block('paragraph', { text: 'a' }),
    block('paragraph', { text: 'b' }),
    block('paragraph', { text: 'b1', indent: 1 }),
    block('paragraph', { text: 'b2', indent: 1 }),
    block('paragraph', { text: 'c' }),
  ];

  it('swaps with the next sibling, carrying the children', () => {
    expect(texts(moveBlock(doc(), 1, 1).blocks)).toEqual(['a', 'c', 'b', 'b1', 'b2']);
  });

  it('swaps with the previous sibling, jumping over its subtree', () => {
    expect(texts(moveBlock(doc(), 4, -1).blocks)).toEqual(['a', 'c', 'b', 'b1', 'b2']);
  });

  it('swaps two children of the same parent', () => {
    const result = moveBlock(doc(), 3, -1);
    expect(texts(result.blocks)).toEqual(['a', 'b', 'b2', 'b1', 'c']);
    expect(result.blocks.map((b) => levelOf(b))).toEqual([0, 0, 1, 1, 0]);
  });

  it('keeps a first or last child under its parent', () => {
    expect(texts(moveBlock(doc(), 2, -1).blocks)).toEqual(['a', 'b', 'b1', 'b2', 'c']);
    expect(texts(moveBlock(doc(), 3, 1).blocks)).toEqual(['a', 'b', 'b1', 'b2', 'c']);
  });

  it('does nothing at the edges', () => {
    expect(texts(moveBlock(doc(), 0, -1).blocks)).toEqual(['a', 'b', 'b1', 'b2', 'c']);
    expect(texts(moveBlock(doc(), 4, 1).blocks)).toEqual(['a', 'b', 'b1', 'b2', 'c']);
  });
});

describe('hiddenChildCount', () => {
  it('counts the children of a collapsed toggle only', () => {
    const blocks = [
      block('toggle', { text: 't', expanded: false }),
      block('paragraph', { text: 'x', indent: 1 }),
      block('paragraph', { text: 'y', indent: 2 }),
      block('toggle', { text: 'u' }),
      block('paragraph', { text: 'z', indent: 1 }),
    ];
    expect(hiddenChildCount(blocks, 0)).toBe(2);
    expect(hiddenChildCount(blocks, 3)).toBe(0);
  });
});

describe('drag and drop (moveSubtree)', () => {
  const doc = () => [
    block('paragraph', { text: 'a' }),
    block('paragraph', { text: 'b' }),
    block('paragraph', { text: 'b1', indent: 1 }),
    block('paragraph', { text: 'c' }),
  ];

  it('moves a block down with its children', () => {
    const result = moveSubtree(doc(), 1, 4, 0);
    expect(texts(result.blocks)).toEqual(['a', 'c', 'b', 'b1']);
    expect(result.blocks.map((b) => levelOf(b))).toEqual([0, 0, 0, 1]);
  });

  it('moves a block up', () => {
    const result = moveSubtree(doc(), 3, 0, 0);
    expect(texts(result.blocks)).toEqual(['c', 'a', 'b', 'b1']);
  });

  it('nests the dropped block under the one above, never deeper than one level', () => {
    const result = moveSubtree(doc(), 3, 1, 5);
    expect(texts(result.blocks)).toEqual(['a', 'c', 'b', 'b1']);
    expect(levelOf(result.blocks[1] as Block)).toBe(1);
  });

  it('shifts the children by the same depth as their parent', () => {
    const result = moveSubtree(doc(), 1, 1, 1);
    expect(result.blocks.map((b) => levelOf(b))).toEqual([0, 1, 2, 0]);
  });

  it('ignores a drop inside its own subtree', () => {
    const result = moveSubtree(doc(), 1, 2, 0);
    expect(texts(result.blocks)).toEqual(['a', 'b', 'b1', 'c']);
  });

  it('keeps the first block at level 0', () => {
    const result = moveSubtree(doc(), 3, 0, 3);
    expect(levelOf(result.blocks[0] as Block)).toBe(0);
  });

  it('renumbers ordered lists after the move', () => {
    const blocks = [
      block('numbered_list', { text: 'uno' }),
      block('numbered_list', { text: 'dos' }),
      block('paragraph', { text: 'x' }),
    ];
    const result = moveSubtree(blocks, 2, 0, 0);
    expect(texts(result.blocks)).toEqual(['x', 'uno', 'dos']);
    expect(listMarker(result.blocks[1] as Block)).toBe(listMarker(blocks[0] as Block));
  });
});

describe('markdown prefixes', () => {
  it('turns "# " into a heading and strips the prefix', () => {
    const blocks = [block('paragraph', { text: '# ' })];
    expect(markdownPrefix('# ')).toEqual({ type: 'heading', length: 2, level: 1 });
    const result = applyMarkdown(blocks, 0);
    expect(result?.blocks[0]?.['type']).toBe('heading');
    expect(result?.blocks[0]?.['level']).toBe(1);
    expect(textOfBlock(result?.blocks[0])).toBe('');
  });

  it('maps ## and ### to their levels, and needs the space', () => {
    expect(markdownPrefix('## ')).toEqual({ type: 'heading', length: 3, level: 2 });
    expect(markdownPrefix('### ')).toEqual({ type: 'heading', length: 4, level: 3 });
    expect(markdownPrefix('##')).toBeNull();
    expect(markdownPrefix('#hashtag')).toBeNull();
  });

  it('turns "- " into a bullet list and "1. " into a numbered one', () => {
    expect(markdownPrefix('- ')).toEqual({ type: 'bullet_list', length: 2 });
    expect(markdownPrefix('* ')).toEqual({ type: 'bullet_list', length: 2 });
    const numbered = applyMarkdown([block('paragraph', { text: '3. ' })], 0);
    expect(numbered?.blocks[0]?.['type']).toBe('numbered_list');
    expect(numbered?.blocks[0]?.['number']).toBe(1);
    expect(markdownPrefix('3. ')).toEqual({ type: 'numbered_list', length: 3, number: 3 });
  });

  it('turns "[] " and "[x] " into todos with their check state', () => {
    expect(markdownPrefix('[] ')).toEqual({ type: 'todo', length: 3, checked: false });
    expect(markdownPrefix('[x] ')).toEqual({ type: 'todo', length: 4, checked: true });
    const done = applyMarkdown([block('paragraph', { text: '[x] ' })], 0);
    expect(done?.blocks[0]?.['type']).toBe('todo');
    expect(done?.blocks[0]?.['checked']).toBe(true);
  });

  it('turns "> " into a quote', () => {
    expect(markdownPrefix('> ')).toEqual({ type: 'quote', length: 2 });
    const result = applyMarkdown([block('paragraph', { text: '> cita' })], 0);
    expect(result?.blocks[0]?.['type']).toBe('quote');
    expect(textOfBlock(result?.blocks[0])).toBe('cita');
  });

  it('turns a code fence into a code block with its language', () => {
    expect(markdownPrefix('```')).toEqual({ type: 'code', length: 3 });
    expect(markdownPrefix('```ts')).toEqual({ type: 'code', length: 5, language: 'ts' });
    const result = applyMarkdown([block('paragraph', { text: '```js' })], 0);
    expect(result?.blocks[0]?.['type']).toBe('code');
    expect(result?.blocks[0]?.['language']).toBe('js');
    expect(result?.blocks[0]?.['text']).toBe('');
  });

  it('turns "---" into a divider and "$" into a formula', () => {
    expect(markdownPrefix('---')).toEqual({ type: 'divider', length: 3 });
    const divider = applyMarkdown([block('paragraph', { text: '---' })], 0);
    expect(divider?.blocks[0]?.['type']).toBe('divider');

    expect(markdownPrefix('$')).toEqual({ type: 'math', length: 1 });
    const math = applyMarkdown([block('paragraph', { text: '$' })], 0);
    expect(math?.blocks[0]?.['type']).toBe('math');
    expect(math?.blocks[0]?.['runs']).toEqual([
      { text: '\uFFFC', type: 'math', latex: '', display: true },
    ]);
  });

  it('leaves plain text alone', () => {
    expect(markdownPrefix('hola')).toBeNull();
    expect(markdownPrefix('')).toBeNull();
    expect(applyMarkdown([block('paragraph', { text: 'hola # no' })], 0)).toBeNull();
  });

  it('keeps an unknown block field through a conversion', () => {
    const blocks = [block('paragraph', { text: '- ', extra: { custom_field: 'guardado' } })];
    const result = applyMarkdown(blocks, 0);
    expect(result?.blocks[0]?.['custom_field']).toBe('guardado');
  });
});

describe('numbering', () => {
  it('continues after the nested children of an item', () => {
    const blocks = [
      block('numbered_list', { text: 'uno' }),
      block('bullet_list', { text: 'hijo', indent: 1 }),
      block('numbered_list', { text: 'dos' }),
    ];
    expect(
      renumber(blocks)
        .filter((b) => b['number'] !== undefined)
        .map((b) => b['number']),
    ).toEqual([1, 2]);
  });

  it('restarts after a paragraph of the same level', () => {
    const blocks = [
      block('numbered_list', { text: 'uno' }),
      block('numbered_list', { text: 'dos' }),
      block('paragraph', { text: 'corte' }),
      block('numbered_list', { text: 'tres' }),
    ];
    expect(renumber(blocks).map((b) => b['number'] ?? null)).toEqual([1, 2, null, 1]);
  });

  it('counts alphabetic and roman lists with their own glyphs', () => {
    const blocks = [
      block('alphabetic_list', { text: 'a' }),
      block('alphabetic_list', { text: 'b' }),
      block('roman_list', { text: 'i' }),
    ];
    const numbered = renumber(blocks);
    expect(numbered.map((b) => b['number'])).toEqual([1, 2, 1]);
    expect(alphabetic(1)).toBe('a');
    expect(alphabetic(27)).toBe('aa');
    expect(roman(4)).toBe('iv');
    expect(roman(9)).toBe('ix');
    expect(listMarker(numbered[1] as Block)).toBe('b.');
    expect(listMarker(block('bullet_list', { text: 'x' }))).toBe('\u2022');
  });
});

describe('toggles', () => {
  const blocks = [
    block('toggle', { text: 'detalles', expanded: false }),
    block('paragraph', { text: 'dentro', indent: 1 }),
    block('paragraph', { text: 'tambien dentro', indent: 1 }),
    block('paragraph', { text: 'fuera' }),
  ];

  it('collects the children of a toggle', () => {
    expect(childIndices(blocks, 0)).toEqual([1, 2]);
    expect(isCollapsedToggle(blocks[0] as Block)).toBe(true);
  });

  it('hides the children of a collapsed toggle only', () => {
    expect(visibleIndices(blocks)).toEqual([0, 3]);
    const open = [{ ...blocks[0], expanded: true }, ...blocks.slice(1)];
    expect(visibleIndices(open)).toEqual([0, 1, 2, 3]);
  });

  it('inserts the new block after the children of the toggle', () => {
    const result = insertAfter(blocks, 0, 'paragraph');
    expect(result.blocks).toHaveLength(5);
    expect(result.blocks[3]?.['text']).toBe('');
    expect(result.blocks[4]?.['text']).toBe('fuera');
  });
});

describe('field edits (what typing sends)', () => {
  it('keeps the text shadow in sync when the runs become empty', () => {
    const blocks = [block('paragraph', { text: 'algo' })];
    const result = editFields(blocks, 0, { runs: [] });
    expect(result.blocks[0]?.['text']).toBe('');
    expect(result.blocks[0]?.['runs']).toEqual([]);
  });

  it('derives the text from new runs and keeps the marks', () => {
    const blocks = [block('paragraph', { text: 'algo' })];
    const result = editFields(blocks, 0, { runs: [{ text: 'nuevo', bold: true }] });
    expect(result.blocks[0]?.['text']).toBe('nuevo');
    expect(result.blocks[0]?.['runs']).toEqual([{ text: 'nuevo', bold: true }]);
  });

  it('writes non-run fields (block colour, code language) without touching the content', () => {
    const blocks = [block('paragraph', { text: 'algo' }), block('code', { text: 'x = 1' })];
    const coloured = editFields(blocks, 0, { block_color: 'purple' });
    expect(coloured.blocks[0]?.['block_color']).toBe('purple');
    expect(coloured.blocks[0]?.['text']).toBe('algo');
    const code = editFields(blocks, 1, { language: 'python', text: 'y = 2' });
    expect(code.blocks[1]?.['language']).toBe('python');
    expect(code.blocks[1]?.['text']).toBe('y = 2');
    expect(code.blocks[1]?.['runs']).toEqual([{ text: 'y = 2' }]);
  });

  it('stores table cells as the wire shape', () => {
    const blocks = [block('table')];
    const result = editFields(blocks, 0, { rows: [[{ text: 'A' }], [{ text: 'B' }]] });
    expect(result.blocks[0]?.['rows']).toEqual([[{ text: 'A' }], [{ text: 'B' }]]);
  });
});

describe('marks and deletion', () => {
  it('splits a run when a mark is applied to a range and merges equal neighbours', () => {
    const runs: Run[] = [{ text: 'hola mundo' }];
    const marked = applyMark(runs, 5, 10, 'bold');
    expect(marked).toEqual([{ text: 'hola ' }, { text: 'mundo', bold: true }]);
    expect(rangeHasMark(marked, 5, 10, 'bold')).toBe(true);
    // Applying it again removes it, and the two plain runs merge back into one.
    const unmarked = applyMark(marked, 5, 10, 'bold');
    expect(unmarked).toEqual([{ text: 'hola mundo' }]);
  });

  it('applies the mark to the whole block when the range is empty', () => {
    const marked = applyMark([{ text: 'todo' }], 0, 0, 'italic');
    expect(marked).toEqual([{ text: 'todo', italic: true }]);
    expect(displayTextOf(marked)).toBe('todo');
  });

  it('leaves an empty paragraph when the last block is removed', () => {
    const result = removeBlock([block('paragraph', { text: 'solo' })], 0);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]?.['type']).toBe('paragraph');
    expect(result.focus?.id).toBe(result.blocks[0]?.['id']);
  });

  it('duplicates a block with a new id and the same payload', () => {
    const original = block('todo', { text: 'comprar', checked: true });
    const result = duplicateBlock([original], 0);
    expect(result.blocks).toHaveLength(2);
    expect(result.blocks[1]?.['id']).not.toBe(original['id']);
    expect(result.blocks[1]?.['checked']).toBe(true);
    expect(texts(result.blocks)).toEqual(['comprar', 'comprar']);
  });
});

function textOfBlock(block: Block | undefined): string {
  return block ? displayTextOf(Array.isArray(block['runs']) ? (block['runs'] as Run[]) : []) : '';
}

describe('appendAudioBlock', () => {
  it('adds the recording at the end, keeping an empty last line below it', () => {
    const blocks = [block('paragraph', { text: 'a' }), block('paragraph')];
    const result = appendAudioBlock(blocks, 'abc', 12.4);
    expect(result.blocks.map((b) => String(b['type']))).toEqual(['paragraph', 'audio', 'paragraph']);
    expect(result.blocks[1]!['asset_id']).toBe('abc');
    expect(result.blocks[1]!['duration_seconds']).toBe(12);
  });

  it('appends after a last block with text', () => {
    const result = appendAudioBlock([block('paragraph', { text: 'a' })], 'abc', 3);
    expect(result.blocks.map((b) => String(b['type']))).toEqual(['paragraph', 'audio']);
  });
});

describe('closed toggles keep their hidden children', () => {
  const text = (id: string, type: string, level = 0, extra: object = {}): Block =>
    normalizeBlocks([{ id, type, text: id, runs: [{ text: id }], ...(level > 0 ? { indent: level + 1 } : {}), ...extra }])[0]!;
  const closed = (): Block[] => [
    text('tog', 'toggle', 0, { expanded: false }),
    text('kid', 'paragraph', 1),
    text('next', 'paragraph'),
  ];

  it('Enter on a closed toggle adds the sibling after them', () => {
    const { blocks, focus } = splitBlock(closed(), 0, 3);
    expect(blocks.map((block) => (block['id'] === focus?.id ? 'new' : block['id']))).toEqual(['tog', 'kid', 'new', 'next']);
  });

  it('Backspace below a closed toggle joins the toggle, not a hidden child', () => {
    const { blocks, focus } = mergeBackward(closed(), 2);
    expect(blocks.map((block) => block['id'])).toEqual(['tog', 'kid']);
    expect(textOf(blocks[0]!)).toBe('tognext');
    expect(focus).toEqual({ id: 'tog', start: 3 });
  });

  it('indenting under a closed toggle opens it', () => {
    const { blocks } = indentBlock(closed(), 2, 1);
    expect(blocks[0]!['expanded']).toBe(true);
  });
});
