// Block operations of the editor: split, merge, indent, convert and the Markdown prefixes.
//
// Pure functions on the flat block list of `spec/text.md`: no DOM, no React, no storage. The page
// reads the live blocks, hands them to one of these operations and writes the result back through
// `ws.patch`, so the same code path serves typing, the `/` menu and the block handles.
//
// Invariants kept here (and covered by `tests/editor_ops.test.ts`):
// - `indent` on the wire is `level + 1` and is omitted at level 0; levels clamp to 0..6 because
//   `core/model/doc.ts#indentLevelOf` clamps there (`spec/text.md` allows 1..8);
// - a block's children are the following blocks with a deeper level, so indenting moves the whole
//   subtree and the list numbering is rebuilt after every structural change;
// - a split keeps the type of heading, list, todo, toggle, quote and callout blocks, and drops to
//   paragraph for everything else; Enter at the end of a heading, quote or callout starts a
//   paragraph, and in an open toggle it starts its first child;
// - an empty list item, todo, toggle, quote or callout that is split leaves it: it moves out a
//   level, or becomes a paragraph at the margin.

import { blockTextFromRuns, emptyBlock, normalizeBlocks, type Block } from '../core/model/doc';
import { MATH_GLYPH, type Run } from '../core/model/spans';
import { asNumber, asString, isJsonObject, type Json, type JsonObject } from '../core/model/wire';
import { displayTextOf, runsOf, sliceRuns, splitRunsAt } from './runs';

/** Deepest indentation the editor allows (`core/model/doc.ts` clamps to the same level). */
export const MAX_LEVEL = 6;

/** Types that are edited as inline runs. */
export const TEXT_TYPES = new Set([
  'paragraph',
  'heading',
  'bullet_list',
  'numbered_list',
  'alphabetic_list',
  'roman_list',
  'todo',
  'toggle',
  'quote',
  'callout',
]);

/** Types whose `indent` the contract drops. */
export const INDENTLESS_TYPES = new Set([
  'code',
  'math',
  'divider',
  'table',
  'embed',
  'image',
  'audio',
  'pdf',
  'bookmark',
]);

/** List types, in the order the slash menu shows them. */
export const LIST_TYPES = ['bullet_list', 'numbered_list', 'alphabetic_list', 'roman_list'] as const;

/** List types that carry a `number`. */
export const ORDERED_TYPES = new Set(['numbered_list', 'alphabetic_list', 'roman_list']);

/** Types a split keeps; everything else becomes a paragraph. */
const SPLIT_KEEP = new Set([...TEXT_TYPES]);

/** Types that Enter on an empty block leaves (it becomes a paragraph or moves out a level). */
const EXIT_TYPES = new Set([...LIST_TYPES, 'todo', 'toggle', 'quote', 'callout']);

/** Types whose next line, after Enter at the end, is a paragraph. */
const END_TO_PARAGRAPH = new Set(['heading', 'quote', 'callout']);

/** Block types of a callout (`spec/text.md`). */
export const CALLOUT_TYPES = ['NOTE', 'INFO', 'IDEA', 'WARNING'] as const;

/** Default emoji of a callout, as the codec emits it. */
export const DEFAULT_EMOJI = '\u{1F4A1}';

/** Where the caret goes after an operation. */
export interface Focus {
  id: string;
  start: number;
  end?: number;
}

/** Result of a structural change: the new list plus where to put the caret. */
export interface BlocksResult {
  blocks: Block[];
  focus?: Focus;
}

/** One matched Markdown prefix of a block start. */
export interface MarkdownPoint {
  type: string;
  /** Display characters the prefix occupies (they are removed from the runs). */
  length: number;
  level?: number;
  checked?: boolean;
  number?: number;
  language?: string;
}

/** A block ready to render, with its position in the document. */
export interface BlockRowInfo {
  block: Block;
  index: number;
  level: number;
}

export function typeOf(block: Block): string {
  return asString(block['type']) || 'paragraph';
}

export function idOf(block: Block): string {
  return asString(block['id']);
}

/** Indentation level (0-based) of a block, clamped to what the codec keeps. */
export function levelOf(block: Block): number {
  if (INDENTLESS_TYPES.has(typeOf(block))) return 0;
  const declared = asNumber(block['indent']);
  if (declared === null) return 0;
  return clamp(Math.trunc(declared) - 1, 0, MAX_LEVEL);
}

/** The same block at another level, with `indent` omitted at 0 (`spec/text.md` §Block). */
export function withLevel(block: Block, level: number): Block {
  const next: JsonObject = { ...block };
  const clamped = clamp(level, 0, MAX_LEVEL);
  if (clamped <= 0 || INDENTLESS_TYPES.has(typeOf(block))) delete next['indent'];
  else next['indent'] = clamped + 1;
  return next;
}

/** Display text of a block (its runs, never the `text` shadow). */
export function textOf(block: Block): string {
  return displayTextOf(runsOf(block));
}

export function isTextBlock(block: Block): boolean {
  return TEXT_TYPES.has(typeOf(block));
}

export function isOrderedList(block: Block): boolean {
  return ORDERED_TYPES.has(typeOf(block));
}

/** A toggle is collapsed only when the contract says `expanded: false`. */
export function isCollapsedToggle(block: Block): boolean {
  return typeOf(block) === 'toggle' && block['expanded'] === false;
}

/** Ids of a block's children (the following blocks with a deeper level). */
export function childIndices(blocks: readonly Block[], index: number): number[] {
  const block = blocks[index];
  if (!block) return [];
  const level = levelOf(block);
  const out: number[] = [];
  for (let at = index + 1; at < blocks.length; at += 1) {
    const next = blocks[at];
    if (!next || levelOf(next) <= level) break;
    out.push(at);
  }
  return out;
}

/** Indices of the blocks that are on screen (children of a collapsed toggle are not). */
export function visibleIndices(blocks: readonly Block[]): number[] {
  const out: number[] = [];
  let hiddenAbove: number | null = null;
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index];
    if (!block) continue;
    const level = levelOf(block);
    if (hiddenAbove !== null && level <= hiddenAbove) hiddenAbove = null;
    if (hiddenAbove !== null) continue;
    out.push(index);
    if (isCollapsedToggle(block)) hiddenAbove = level;
  }
  return out;
}

/** Number of hidden children under a collapsed toggle (0 when expanded or not a toggle). */
export function hiddenChildCount(blocks: readonly Block[], index: number): number {
  const block = blocks[index];
  if (!block || !isCollapsedToggle(block)) return 0;
  return childIndices(blocks, index).length;
}

/** Opens the closed toggles of `after` that would hide a block that was on screen in `before`. */
function keepVisible(before: readonly Block[], after: Block[]): Block[] {
  if (!after.some(isCollapsedToggle)) return after;
  const seen = new Set(visibleIndices(before).map((at) => idOf(before[at] as Block)));
  return after.map((block, index) =>
    isCollapsedToggle(block) && childIndices(after, index).some((at) => seen.has(idOf(after[at] as Block)))
      ? { ...block, expanded: true }
      : block,
  );
}

/** Visible rows with their level, for the renderer. */
export function visibleRows(blocks: readonly Block[]): BlockRowInfo[] {
  return visibleIndices(blocks).map((index) => {
    const block = blocks[index] as Block;
    return { block, index, level: levelOf(block) };
  });
}

/** Numbering of the ordered lists, rebuilt after every structural change. */
export function renumber(blocks: readonly Block[]): Block[] {
  const counters = new Map<number, { type: string; number: number }>();
  const out: Block[] = [];
  for (const block of blocks) {
    const level = levelOf(block);
    const type = typeOf(block);
    // Anything that is not an ordered list at this level closes the counters below it.
    for (const key of [...counters.keys()]) {
      if (key >= level && (!ORDERED_TYPES.has(type) || key > level)) counters.delete(key);
    }
    if (!ORDERED_TYPES.has(type)) {
      out.push(block);
      continue;
    }
    let number = 1;
    const found = counters.get(level);
    if (found !== undefined && found.type === type) number = found.number + 1;
    counters.set(level, { type, number });
    out.push({ ...block, number });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Structural operations
// ---------------------------------------------------------------------------

/**
 * Splits a block at a display offset. The current block keeps its id and the left half; the new
 * block (the right half) is what the caller has to focus.
 */
export function splitBlock(blocks: readonly Block[], index: number, offset: number): BlocksResult {
  const block = blocks[index];
  if (!block) return { blocks: [...blocks] };
  const [left, right] = splitRunsAt(runsOf(block), offset);
  return splitBlockWith(blocks, index, left, right);
}

/**
 * Splits with the halves already computed: this is what the editor uses, because the content of a
 * block is its DOM while it is focused, not the last saved runs.
 */
export function splitBlockWith(
  blocks: readonly Block[],
  index: number,
  leftRuns: readonly Run[],
  rightRuns: readonly Run[],
): BlocksResult {
  const block = blocks[index];
  if (!block) return { blocks: [...blocks] };
  const type = typeOf(block);
  const level = levelOf(block);
  const leftEmpty = displayTextOf(leftRuns) === '';
  const rightEmpty = displayTextOf(rightRuns) === '';
  // Enter on an empty list item, todo, toggle, quote or callout leaves it: an indented one moves
  // out a level, one at the margin becomes a paragraph (pkmcore `splitOnEnterAtOffset`).
  if (leftEmpty && rightEmpty && EXIT_TYPES.has(type)) {
    if (level > 0) {
      const out = indentBlock(blocks, index, -1);
      return { ...out, focus: { id: idOf(block), start: 0 } };
    }
    const out = convertBlock(blocks, index, 'paragraph');
    return { ...out, focus: { id: idOf(block), start: 0 } };
  }
  // At the end of a heading, quote or callout the next line is body text; an open toggle gets
  // its first child.
  const endsBlock = rightEmpty && !leftEmpty && END_TO_PARAGRAPH.has(type);
  const toggleChild = type === 'toggle' && !leftEmpty && block['expanded'] !== false;
  const headType = SPLIT_KEEP.has(type) ? type : 'paragraph';
  const keep = endsBlock || toggleChild ? 'paragraph' : headType;
  const head = canonical(withRuns(block, headType, leftRuns), blocks);
  const tailRaw: JsonObject = withRuns({ id: freshId(), type: keep }, keep, rightRuns);
  if (keep === 'heading') tailRaw['level'] = asNumber(block['level']) ?? 1;
  if (ORDERED_TYPES.has(keep)) tailRaw['number'] = asNumber(block['number']) ?? 1;
  if (keep === 'todo') tailRaw['checked'] = false;
  if (keep === 'toggle') tailRaw['expanded'] = true;
  if (keep === 'callout') {
    tailRaw['callout_type'] = asString(block['callout_type']) || 'NOTE';
    tailRaw['emoji'] = asString(block['emoji']) || DEFAULT_EMOJI;
  }
  if (asString(block['block_color']) !== '') tailRaw['block_color'] = block['block_color'] as Json;
  if (asString(block['group_id']) !== '') tailRaw['group_id'] = block['group_id'] as Json;
  const tailLevel = toggleChild ? Math.min(level + 1, MAX_LEVEL) : level;
  const tail = canonical(withLevel(tailRaw, tailLevel), blocks);
  // Below a closed toggle the new block goes after its hidden children: they are still its own.
  const at = index + 1 + hiddenChildCount(blocks, index);
  const next = [...blocks.slice(0, index), head, ...blocks.slice(index + 1, at), tail, ...blocks.slice(at)];
  return { blocks: renumber(next), focus: { id: idOf(tail), start: 0 } };
}

/**
 * Backspace at the start of a block:
 * 1. the first block of the document does nothing;
 * 2. an empty list / todo / toggle / heading leaves its type (becomes a paragraph);
 * 3. an indented block moves out one level;
 * 4. otherwise it merges into the previous block on screen (a closed toggle, not a child it hides),
 *    joining the runs (marks survive and adjacent runs with the same marks merge,
 *    `spec/text.md` §Normalization 4).
 */
export function mergeBackward(blocks: readonly Block[], index: number): BlocksResult {
  if (index <= 0) return { blocks: [...blocks] };
  const block = blocks[index];
  const previousIndex = visibleIndices(blocks).filter((at) => at < index).pop() ?? 0;
  const previous = blocks[previousIndex];
  if (!block || !previous) return { blocks: [...blocks] };

  const level = levelOf(block);
  if (textOf(block).trim() === '' && typeOf(block) !== 'paragraph' && isTextBlock(block)) {
    return convertBlock(blocks, index, 'paragraph');
  }
  if (level > 0) return indentBlock(blocks, index, -1);
  if (!isTextBlock(previous)) return convertBlock(blocks, index, 'paragraph');

  const previousRuns = runsOf(previous);
  const mergedRuns: Run[] = [];
  for (const run of previousRuns) mergedRuns.push({ ...run });
  for (const run of runsOf(block)) mergedRuns.push({ ...run });
  const caret = displayTextOf(previousRuns).length;
  const merged = canonical(withRuns(previous, typeOf(previous), mergedRuns), blocks);
  const next = blocks.filter((_, at) => at !== index);
  next[previousIndex] = merged;
  return { blocks: renumber(keepVisible(blocks, next)), focus: { id: idOf(merged), start: caret } };
}

/** Tab / Shift+Tab: moves the block and its subtree, clamped to 0..MAX_LEVEL. */
export function indentBlock(blocks: readonly Block[], index: number, delta: number): BlocksResult {
  const block = blocks[index];
  if (!block) return { blocks: [...blocks] };
  const before = levelOf(block);
  const after = clamp(before + delta, 0, MAX_LEVEL);
  if (after === before || INDENTLESS_TYPES.has(typeOf(block))) return { blocks: [...blocks] };
  const next = [...blocks];
  next[index] = withLevel(block, after);
  for (const child of childIndices(blocks, index)) {
    const childBlock = blocks[child];
    if (!childBlock) continue;
    next[child] = withLevel(childBlock, clamp(levelOf(childBlock) + (after - before), 0, MAX_LEVEL));
  }
  return {
    blocks: renumber(keepVisible(blocks, next)),
    focus: { id: idOf(block), start: displayTextOf(runsOf(block)).length },
  };
}

/** Options of a conversion (the slash menu and the block menu pass what they know). */
export interface ConvertOptions {
  level?: number;
  checked?: boolean;
  number?: number;
  language?: string;
}

/** Turns a block into another type, keeping its text when the target holds runs. */
export function convertBlock(
  blocks: readonly Block[],
  index: number,
  type: string,
  options: ConvertOptions = {},
): BlocksResult {
  const block = blocks[index];
  if (!block) return { blocks: [...blocks] };
  const level = levelOf(block);
  const runs = runsOf(block);
  const raw: JsonObject = { id: idOf(block), type };
  if (level > 0) raw['indent'] = level + 1;
  if (asString(block['block_color']) !== '') raw['block_color'] = block['block_color'] as Json;
  if (asString(block['group_id']) !== '') raw['group_id'] = block['group_id'] as Json;
  if (TEXT_TYPES.has(type)) {
    raw['runs'] = runs;
    raw['text'] = blockTextFromRuns(type, runs);
    if (type === 'heading') raw['level'] = options.level ?? asNumber(block['level']) ?? 1;
    if (ORDERED_TYPES.has(type)) raw['number'] = options.number ?? 1;
    if (type === 'todo') raw['checked'] = options.checked ?? false;
    if (type === 'toggle') raw['expanded'] = true;
    if (type === 'callout') {
      raw['callout_type'] = 'NOTE';
      raw['emoji'] = DEFAULT_EMOJI;
    }
  } else if (type === 'code') {
    raw['language'] = options.language ?? 'kotlin';
    raw['text'] = displayTextOf(runs);
  } else if (type === 'math') {
    raw['runs'] = [{ text: MATH_GLYPH, type: 'math', latex: '', display: true }];
  } else if (type === 'bookmark') {
    raw['url'] = '';
    raw['title'] = '';
    raw['description'] = '';
    raw['domain'] = '';
  } else if (type === 'embed') {
    raw['object_id'] = '';
    raw['view_mode'] = 'card';
  } else if (type === 'canvas') {
    raw['canvas_data'] = { id: idOf(block) };
  }
  const converted = canonical(raw, blocks);
  const next = [...blocks];
  next[index] = converted;
  return { blocks: renumber(next), focus: { id: idOf(converted), start: displayTextOf(runs).length } };
}

/**
 * Applies plain field changes to one block through the codec. When the fields carry `runs`, the
 * `text` shadow is derived here too: the codec falls back to the old shadow for an empty run list,
 * so `runs` and `text` always travel together.
 */
export function editFields(blocks: readonly Block[], index: number, fields: JsonObject): BlocksResult {
  const block = blocks[index];
  if (!block) return { blocks: [...blocks] };
  const raw: JsonObject = { ...block, ...fields };
  const runsField = fields['runs'];
  const type = typeOf(block);
  if (Array.isArray(runsField)) {
    const runs = runsField.filter((value): value is JsonObject => isJsonObject(value));
    if (TEXT_TYPES.has(type)) raw['text'] = blockTextFromRuns(type, runs);
    else if (type === 'code') raw['text'] = displayTextOf(runs);
  }
  const next = [...blocks];
  next[index] = canonical(raw, blocks);
  return { blocks: renumber(next) };
}

/** Deletes a block; a document is never empty, so the last one leaves an empty paragraph. */
export function removeBlock(blocks: readonly Block[], index: number): BlocksResult {
  const block = blocks[index];
  if (!block) return { blocks: [...blocks] };
  const remaining = blocks.filter((_, at) => at !== index);
  if (remaining.length === 0) {
    const empty = makeBlock('paragraph');
    return { blocks: [empty], focus: { id: idOf(empty), start: 0 } };
  }
  const target = remaining[Math.max(0, index - 1)] as Block;
  return {
    blocks: renumber(remaining),
    focus: { id: idOf(target), start: displayTextOf(runsOf(target)).length },
  };
}

/**
 * Drag and drop: moves the block at `from` with its children so it lands before the block that
 * is now at `to` (`blocks.length` = the end), at `level`. Children keep their depth relative to
 * the moved block. The level is clamped to one deeper than the block it lands under, so a drop
 * never creates an orphan child. Dropping inside its own subtree changes nothing.
 */
export function moveSubtree(blocks: readonly Block[], from: number, to: number, level: number): BlocksResult {
  const block = blocks[from];
  if (!block) return { blocks: [...blocks] };
  const children = childIndices(blocks, from);
  const end = (children[children.length - 1] ?? from) + 1;
  const target = clamp(to, 0, blocks.length);
  if (target > from && target < end) return { blocks: [...blocks] };
  const moved = blocks.slice(from, end);
  const rest = [...blocks.slice(0, from), ...blocks.slice(end)];
  const at = target >= end ? target - moved.length : target;
  const above = rest[at - 1];
  const maxLevel = above ? levelOf(above) + 1 : 0;
  const before = levelOf(block);
  const after = INDENTLESS_TYPES.has(typeOf(block)) ? 0 : clamp(level, 0, Math.min(maxLevel, MAX_LEVEL));
  const shifted = moved.map((item) => withLevel(item, levelOf(item) + (after - before)));
  if (at === from && after === before) return { blocks: [...blocks] };
  const next = [...rest.slice(0, at), ...shifted, ...rest.slice(at)];
  return { blocks: renumber(next), focus: { id: idOf(block), start: 0 } };
}

/**
 * Ctrl+Shift+↑/↓: swaps a block (with its subtree) with its previous or next sibling. A first
 * or last child stays under its parent, so the outline never changes shape.
 */
export function moveBlock(blocks: readonly Block[], index: number, delta: -1 | 1): BlocksResult {
  const block = blocks[index];
  if (!block) return { blocks: [...blocks] };
  const level = levelOf(block);
  const children = childIndices(blocks, index);
  const end = (children[children.length - 1] ?? index) + 1;
  if (delta === -1) {
    let target = index - 1;
    while (target >= 0 && levelOf(blocks[target] as Block) > level) target -= 1;
    if (target < 0 || levelOf(blocks[target] as Block) < level) return { blocks: [...blocks] };
    return moveSubtree(blocks, index, target, level);
  }
  const next = blocks[end];
  if (!next || levelOf(next) < level) return { blocks: [...blocks] };
  const nextChildren = childIndices(blocks, end);
  const afterNext = (nextChildren[nextChildren.length - 1] ?? end) + 1;
  return moveSubtree(blocks, index, afterNext, level);
}

/** Duplicates a block right below itself (children are not copied). */
export function duplicateBlock(blocks: readonly Block[], index: number): BlocksResult {
  const block = blocks[index];
  if (!block) return { blocks: [...blocks] };
  const copy = canonical({ ...block, id: freshId() }, blocks);
  const next = [...blocks.slice(0, index + 1), copy, ...blocks.slice(index + 1)];
  return { blocks: renumber(next), focus: { id: idOf(copy), start: 0 } };
}

/** Inserts an empty block of `type` after the block and all of its children. */
export function insertAfter(
  blocks: readonly Block[],
  index: number,
  type = 'paragraph',
  level?: number,
): BlocksResult {
  const block = blocks[index];
  if (!block) return { blocks: [...blocks] };
  const children = childIndices(blocks, index);
  const at = (children[children.length - 1] ?? index) + 1;
  const created = withLevel(makeBlock(type), level ?? levelOf(block));
  const next = [...blocks.slice(0, at), created, ...blocks.slice(at)];
  return { blocks: renumber(next), focus: { id: idOf(created), start: 0 } };
}

/** Appends a paragraph at the end of the document. */
export function appendBlock(blocks: readonly Block[], type = 'paragraph'): BlocksResult {
  const created = makeBlock(type);
  return { blocks: [...blocks, created], focus: { id: idOf(created), start: 0 } };
}

/**
 * A voice note at the end of the page (desktop: `insertAudioBlockAfter(last)`). A trailing empty
 * paragraph stays last, so there is still a line to write on below the recording.
 */
export function appendAudioBlock(blocks: readonly Block[], assetId: string, seconds: number): BlocksResult {
  const audio = { ...makeBlock('audio'), asset_id: assetId, duration_seconds: Math.max(0, Math.round(seconds)) } as Block;
  const last = blocks[blocks.length - 1];
  const emptyTail = last !== undefined && typeOf(last) === 'paragraph' && textOf(last).trim() === '';
  const next = emptyTail ? [...blocks.slice(0, -1), audio, last] : [...blocks, audio];
  return { blocks: renumber(next) };
}

// ---------------------------------------------------------------------------
// Markdown prefixes
// ---------------------------------------------------------------------------

/**
 * The Markdown prefix a block start may carry (`docs/keyboard.md` §4.3): headings, the four lists,
 * todos, quote, a code fence, a divider and `$`/`$$` for a formula. `null` when there is none.
 */
export function markdownPrefix(text: string): MarkdownPoint | null {
  const fence = /^```([\w+#.-]*)$/.exec(text);
  if (fence) {
    const language = fence[1] ?? '';
    const point: MarkdownPoint = { type: 'code', length: text.length };
    if (language !== '') point.language = language;
    return point;
  }
  if (text === '---') return { type: 'divider', length: text.length };
  const todo = /^\[( |x|X)?\]\s/.exec(text);
  if (todo) return { type: 'todo', length: todo[0].length, checked: (todo[1] ?? '').toLowerCase() === 'x' };
  const numbered = /^(\d{1,3})\.\s/.exec(text);
  if (numbered) return { type: 'numbered_list', length: numbered[0].length, number: Number(numbered[1]) };
  const bullet = /^[-*]\s/.exec(text);
  if (bullet) return { type: 'bullet_list', length: bullet[0].length };
  const heading = /^(#{1,4})\s/.exec(text);
  if (heading) return { type: 'heading', length: heading[0].length, level: (heading[1] ?? '#').length };
  const quote = /^>\s/.exec(text);
  if (quote) return { type: 'quote', length: quote[0].length };
  if (text === '$' || text === '$$') return { type: 'math', length: text.length };
  return null;
}

/** Applies the Markdown prefix of the block start, if any. */
export function applyMarkdown(blocks: readonly Block[], index: number): BlocksResult | null {
  const block = blocks[index];
  if (!block) return null;
  const runs = runsOf(block);
  const point = markdownPrefix(displayTextOf(runs));
  if (!point) return null;
  return applyMarkdownWith(blocks, index, point, runs);
}

/** Applies an already matched prefix to the runs read from the DOM. */
export function applyMarkdownWith(
  blocks: readonly Block[],
  index: number,
  point: MarkdownPoint,
  runs: readonly Run[],
): BlocksResult {
  const block = blocks[index];
  if (!block) return { blocks: [...blocks] };
  const rest = sliceRuns(runs, point.length, displayTextOf(runs).length);
  const options: ConvertOptions = {};
  if (point.level !== undefined) options.level = point.level;
  if (point.checked !== undefined) options.checked = point.checked;
  if (point.number !== undefined) options.number = point.number;
  if (point.language !== undefined) options.language = point.language;
  const converted = convertBlock(blocks, index, point.type, options);
  const next = [...converted.blocks];
  const current = next[index];
  if (current) {
    // The codec derives `text` from the runs, but an empty run list falls back to the old shadow,
    // so the two always travel together here.
    const raw: JsonObject = TEXT_TYPES.has(point.type)
      ? withRuns(current, point.type, rest)
      : point.type === 'code'
        ? withRuns(current, 'code', rest)
        : { ...current };
    next[index] = canonical(raw, converted.blocks);
  }
  if (point.type === 'divider') {
    const nextBlock = next[index + 1];
    if (nextBlock && TEXT_TYPES.has(typeOf(nextBlock))) {
      return {
        blocks: renumber(next),
        focus: { id: idOf(nextBlock), start: 0 },
      };
    }
    const after = emptyBlock('paragraph');
    next.splice(index + 1, 0, after);
    return {
      blocks: renumber(next),
      focus: { id: idOf(after), start: 0 },
    };
  }
  return {
    blocks: renumber(next),
    focus: { id: idOf(block), start: displayTextOf(rest).length },
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** `1 → "1"`, `2 → "a"`, `27 → "aa"` (alphabetic list markers). */
export function alphabetic(number: number): string {
  const value = Math.max(1, Math.trunc(number));
  const letter = String.fromCharCode(97 + ((value - 1) % 26));
  const repeats = Math.floor((value - 1) / 26) + 1;
  return letter.repeat(repeats);
}

const ROMAN: Array<[number, string]> = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
];

/** `1 → "i"`, `4 → "iv"`, `9 → "ix"` (roman list markers). */
export function roman(number: number): string {
  let value = Math.max(1, Math.min(3999, Math.trunc(number)));
  let out = '';
  for (const [amount, glyph] of ROMAN) {
    while (value >= amount) {
      out += glyph;
      value -= amount;
    }
  }
  return out;
}

/** Marker shown before a list item. */
export function listMarker(block: Block): string {
  const number = asNumber(block['number']) ?? 1;
  switch (typeOf(block)) {
    case 'numbered_list':
      return `${number}.`;
    case 'alphabetic_list':
      return `${alphabetic(number)}.`;
    case 'roman_list':
      return `${roman(number)}.`;
    default:
      return '\u2022';
  }
}

/** A block with an explicit run list and the `text` shadow the codec derives from it. */
function withRuns(block: Block | JsonObject, type: string, runs: readonly Run[]): JsonObject {
  const next: JsonObject = { ...block, type, runs: runs.map((run) => ({ ...run })) };
  if (TEXT_TYPES.has(type)) next['text'] = blockTextFromRuns(type, runs);
  else if (type === 'code') next['text'] = displayTextOf(runs);
  return next;
}

function makeBlock(type: string, extra: JsonObject = {}): Block {
  const raw: JsonObject = { id: freshId(), type, ...extra };
  return canonical(raw, [raw]);
}

/**
 * Rebuilds one block through the codec, passing the current document as `received` so the block
 * fields this client does not model survive the edit (`spec/text.md` §Unknown fields).
 */
function canonical(raw: JsonObject, received: readonly Json[]): Block {
  const blocks = normalizeBlocks([raw], received);
  const block = blocks[0];
  if (block) return block;
  return { id: asString(raw['id']) || freshId(), type: 'paragraph', text: '', runs: [] };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** A block id that does not need a secure context (`crypto.randomUUID` is https-only). */
export function freshId(): string {
  const source = globalThis.crypto;
  const bytes = new Uint8Array(12);
  source.getRandomValues(bytes);
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return `b_${hex}`;
}
