// Inline runs of the editor (`spec/text.md` §Spans).
//
// Everything here is pure: it works on the wire runs (`Run` is a JSON object of the contract) and
// never touches the DOM. The DOM half lives in `richText.tsx`, which renders exactly the strings
// `displayOf` returns so caret offsets and run offsets mean the same thing.
//
// Two positions matter in the editor:
// - a **display offset** is a caret position in the text the user sees (`displayTextOf`);
// - a **run range** is the pair of display offsets that a mark applies to.
// `splitRunsAt`, `sliceRuns` and `applyMark` convert between them, so the block operations of
// `blockops.ts` never have to look inside a run.

import { MATH_GLYPH, normalizeRuns, tagKey, type Run } from '../core/model/spans';
import { asString, type Json, type JsonObject } from '../core/model/wire';

/** Marks that live in a run and can be toggled (`spec/text.md` §Spans). */
export type Mark = 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'highlight';

/** Inline styles that are not toggles: they carry a value (`""` removes them). */
export interface RunStyle {
  text_color?: string;
  bg_color?: string;
  href?: string;
}

/** Runs of a canonical block: the stored `runs`, or the `text` shadow as one plain run. */
export function runsOf(block: JsonObject): Run[] {
  const raw = block['runs'];
  if (Array.isArray(raw) && raw.length > 0) return normalizeRuns(raw as Json[]);
  const text = asString(block['text']);
  return text === '' ? [] : [{ text }];
}

/** An atomic run is one unit of content: the caret never goes inside it and it is never split. */
export function isAtomic(run: Run): boolean {
  return (
    asString(run.object_id) !== '' ||
    run.tag_id !== undefined ||
    run.tag_name !== undefined ||
    asString(run.date) !== '' ||
    asString(run.type) === 'math'
  );
}

/**
 * The text the editor shows for one run, and the text the serialized DOM must produce for it
 * (`richText.tsx` renders these exact strings).
 */
export function displayOf(run: Run): string {
  if (asString(run.type) === 'math') {
    const latex = asString(run.latex);
    return latex === '' ? MATH_GLYPH : `$${latex}$`;
  }
  if (asString(run.object_id) !== '') {
    const label = asString(run.text).replace(/^@/, '');
    return `@${label === '' ? asString(run.object_id) : label}`;
  }
  if (run.tag_id !== undefined || run.tag_name !== undefined) {
    const name = asString(run.tag_name).replace(/^#/, '');
    return `#${name === '' ? 'tag' : name}`;
  }
  if (asString(run.date) !== '') return asString(run.date).replace('T', ' ');
  return asString(run.text);
}

/** Visible text of a run list: the block's display text (and its `text` shadow). */
/** Canonical form of a run list: empty text dropped, same-style neighbours merged (spec/text.md). */
export function mergeRuns(runs: readonly Run[]): Run[] {
  return normalizeRuns(runs);
}

export function displayTextOf(runs: readonly Run[]): string {
  let out = '';
  for (const run of runs) out += displayOf(run);
  return out;
}

function clone(run: Run): Run {
  return { ...run };
}

/**
 * Splits a run list at a display offset, keeping every mark on both sides
 * (`spec/text.md` §Normalization 4 merges the neighbours again).
 */
export function splitRunsAt(runs: readonly Run[], offset: number): [Run[], Run[]] {
  const cut = Math.max(0, Math.trunc(offset));
  const left: Run[] = [];
  const right: Run[] = [];
  let position = 0;
  for (const run of runs) {
    const length = displayOf(run).length;
    const next = position + length;
    if (next <= cut) {
      left.push(clone(run));
    } else if (position >= cut) {
      right.push(clone(run));
    } else if (isAtomic(run)) {
      // An atomic span is never split: it stays on the left of the caret.
      left.push(clone(run));
    } else {
      const text = asString(run['text']);
      const local = cut - position;
      left.push({ ...run, text: text.slice(0, local) });
      right.push({ ...run, text: text.slice(local) });
    }
    position = next;
  }
  return [normalizeRuns(left), normalizeRuns(right)];
}

/** The runs covered by a display range (atomic spans are whole or absent). */
export function sliceRuns(runs: readonly Run[], start: number, end: number): Run[] {
  const from = Math.max(0, Math.min(start, end));
  const to = Math.max(start, end);
  const [, tail] = splitRunsAt(runs, from);
  const [middle] = splitRunsAt(tail, to - from);
  return middle;
}

/** Rewrites the runs of a display range with `fn`, splitting the boundary runs. */
export function rewriteRange(
  runs: readonly Run[],
  start: number,
  end: number,
  fn: (run: Run) => Run,
): Run[] {
  const from = Math.max(0, Math.min(start, end));
  const to = Math.max(start, end);
  if (from === to) return normalizeRuns(runs.map(clone));
  const out: Run[] = [];
  let position = 0;
  for (const run of runs) {
    const length = displayOf(run).length;
    const runStart = position;
    const runEnd = position + length;
    position = runEnd;
    if (runEnd <= from || runStart >= to) {
      out.push(clone(run));
      continue;
    }
    if (isAtomic(run)) {
      out.push(fn(clone(run)));
      continue;
    }
    const text = asString(run['text']);
    const head = Math.max(0, from - runStart);
    const tail = Math.min(length, to - runStart);
    if (head > 0) out.push({ ...run, text: text.slice(0, head) });
    const middle = fn({ ...run, text: text.slice(head, tail) });
    if (asString(middle['text']) !== '') out.push(middle);
    if (tail < length) out.push({ ...run, text: text.slice(tail) });
  }
  return normalizeRuns(out);
}

/** True when every run of the range already carries the mark. */
export function rangeHasMark(runs: readonly Run[], start: number, end: number, mark: Mark): boolean {
  const from = Math.max(0, Math.min(start, end));
  const to = Math.max(start, end);
  if (from === to) return false;
  let position = 0;
  let seen = false;
  for (const run of runs) {
    const length = displayOf(run).length;
    const runStart = position;
    position += length;
    if (position <= from || runStart >= to) continue;
    seen = true;
    if (run[mark] !== true) return false;
  }
  return seen;
}

/** Toggles a mark over a display range: the whole block when the range is empty. */
export function applyMark(
  runs: readonly Run[],
  start: number,
  end: number,
  mark: Mark,
): Run[] {
  const length = displayTextOf(runs).length;
  const from = start === end ? 0 : Math.max(0, Math.min(start, end));
  const to = start === end ? length : Math.max(start, end);
  const on = !rangeHasMark(runs, from, to, mark);
  return rewriteRange(runs, from, to, (run) => {
    const next = { ...run };
    if (on) next[mark] = true;
    else delete next[mark];
    return next;
  });
}

/** Sets (or removes, with `""`) the colour, highlight background and link of a range. */
export function applyStyle(
  runs: readonly Run[],
  start: number,
  end: number,
  style: RunStyle,
): Run[] {
  const length = displayTextOf(runs).length;
  const from = start === end ? 0 : Math.max(0, Math.min(start, end));
  const to = start === end ? length : Math.max(start, end);
  return rewriteRange(runs, from, to, (run) => {
    const next = { ...run };
    for (const key of ['text_color', 'bg_color', 'href'] as const) {
      const value = style[key];
      if (value === undefined) continue;
      if (value === '') delete next[key];
      else next[key] = value;
    }
    return next;
  });
}

/** Replaces a display range with one run, or removes it when `run` is `null`. */
export function replaceRange(
  runs: readonly Run[],
  start: number,
  end: number,
  run: Run | null,
): Run[] {
  const from = Math.max(0, Math.min(start, end));
  const to = Math.max(start, end);
  const [head] = splitRunsAt(runs, from);
  const [, tail] = splitRunsAt(runs, to);
  return normalizeRuns(run === null ? [...head, ...tail] : [...head, clone(run), ...tail]);
}

/** Replaces a display range with one atomic run (mention, tag, date or formula). */
export function insertRun(runs: readonly Run[], start: number, end: number, run: Run): Run[] {
  return replaceRange(runs, start, end, run);
}

/** Kinds of atomic run the editor can insert. */
export type AtomicKind = 'mention' | 'date' | 'tag' | 'math';

/** Builds the canonical run of an atomic insertion. */
export function atomicRun(kind: AtomicKind, value: string, label: string): Run {
  switch (kind) {
    case 'mention':
      return { text: label, object_id: value };
    case 'date': {
      const hasTime = value.includes('T');
      const run: Run = { text: value, date: value };
      if (hasTime) run['has_time'] = true;
      return run;
    }
    case 'tag':
      return { text: `#${label}`, tag_id: tagKey(label), tag_name: label };
    default:
      return { text: MATH_GLYPH, type: 'math', latex: value, display: false };
  }
}

/** A palette name (`blue`, …) from a run colour, or `null` when it is a free colour. */
export function paletteOf(color: string): string | null {
  const name = color.trim().toLowerCase();
  if (name === 'ice') return 'cyan';
  return ['blue', 'purple', 'red', 'green', 'yellow', 'orange', 'teal', 'pink', 'gray'].includes(name)
    ? name
    : null;
}

