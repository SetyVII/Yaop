// The rich-text bridge: the DOM of a block and the runs of `spec/text.md`.
//
// The contract is the source of truth, so the editor never keeps its own document: a block is a
// `contentEditable` whose children are built from its runs, and typing serializes the DOM back
// into runs (debounced, through the page). While the block is focused the DOM is the caret owner
// and is never overwritten; when it is not, the DOM is rebuilt from the runs, which is the reading
// mode (open a note and it renders what is stored).
//
// Marks and atomic spans are plain elements with `data-*` attributes, so serialization never has
// to parse CSS: `data-text-color`, `data-bg-color`, `data-href`, `data-object-id`, `data-tag-name`,
// `data-date`, `data-latex`. Atomic spans are `contenteditable="false"` and count as one unit for
// the caret, exactly like `displayOf()` renders them.

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { isHeldKey } from './typeahead';
import type { Block } from '../core/model/doc';
import { MATH_GLYPH, normalizeRuns, tagKey, type Run } from '../core/model/spans';
import { asString } from '../core/model/wire';
import { idOf, markdownPrefix } from './blockops';
import { inlineMarkdownAt } from './inlineMarkdown';
import { mayBecomeDate } from '../core/query/datequery';
import { pastedUrl } from './weblink';
import { parsePastedMarkdown, pastedImages } from './paste';
import { useEditor } from './context';
import { displayOf, displayTextOf, paletteOf, rewriteRange, runsOf, splitRunsAt, type Mark } from './runs';

// ── Colours ───────────────────────────────────────────────────────────────────

/** A palette name rendered with the token palette; any other colour is used as-is. */
export function inkOf(color: string): string {
  const palette = paletteOf(color);
  return palette ? `var(--pal-${palette}-ink)` : color;
}

/** Background of a colour chip or a highlight. */
export function washOf(color: string): string {
  const palette = paletteOf(color);
  return palette ? `var(--pal-${palette})` : color;
}

// ── Runs → DOM ────────────────────────────────────────────────────────────────

function span(className: string, attrs: Record<string, string>, text: string): HTMLElement {
  const el = document.createElement('span');
  el.className = className;
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  el.textContent = text;
  return el;
}

/** One atomic span (mention, tag, date, formula); the caret never goes inside it. */
function atomicNode(run: Run): HTMLElement | null {
  const objectId = asString(run.object_id);
  if (objectId !== '') {
    const attrs: Record<string, string> = { 'data-object-id': objectId, contenteditable: 'false' };
    const blockId = asString(run.block_id);
    if (blockId !== '') attrs['data-block-id'] = blockId;
    return span('run-mention', attrs, displayOf(run));
  }
  if (run.tag_id !== undefined || run.tag_name !== undefined) {
    const name = asString(run.tag_name).replace(/^#/, '') || asString(run.text).replace(/^#/, '');
    return span(
      'run-tag',
      {
        'data-tag-name': name,
        'data-tag-id': asString(run.tag_id) || tagKey(name),
        contenteditable: 'false',
      },
      `#${name}`,
    );
  }
  const date = asString(run.date);
  if (date !== '') {
    const attrs: Record<string, string> = { 'data-date': date, contenteditable: 'false' };
    if (run.has_time === true || date.includes('T')) attrs['data-has-time'] = '1';
    return span('run-date', attrs, date.replace('T', ' '));
  }
  if (asString(run.type) === 'math') {
    const latex = asString(run.latex);
    const attrs: Record<string, string> = { 'data-latex': latex, contenteditable: 'false' };
    if (run.display === true) attrs['data-display'] = '1';
    return span('run-math', attrs, latex === '' ? MATH_GLYPH : `$${latex}$`);
  }
  return null;
}

/** The DOM nodes of a run list, in the order `displayOf` describes them. */
export function nodesFromRuns(runs: readonly Run[]): Node[] {
  const out: Node[] = [];
  for (const run of runs) {
    const atomic = atomicNode(run);
    if (atomic) {
      out.push(atomic);
      continue;
    }
    const text = asString(run.text);
    if (text === '') continue;
    let node: Node = document.createTextNode(text);
    const wrap = (tag: string, attrs: Record<string, string> = {}, style?: string): void => {
      const el = document.createElement(tag);
      for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
      if (style) el.setAttribute('style', style);
      el.appendChild(node);
      node = el;
    };
    if (asString(run.href) !== '') wrap('span', { 'data-href': asString(run.href), class: 'run-link' });
    const background = asString(run.bg_color);
    const color = asString(run.text_color);
    const style: string[] = [];
    if (color !== '') style.push(`color:${inkOf(color)}`);
    if (background !== '') style.push(`background:${washOf(background)}`);
    if (color !== '' || background !== '') {
      wrap('span', { 'data-text-color': color, 'data-bg-color': background, class: 'run-tint' }, style.join(';'));
    }
    if (run.highlight === true) wrap('mark');
    if (run.code === true) wrap('code');
    if (run.strike === true) wrap('s');
    if (run.underline === true) wrap('u');
    if (run.italic === true) wrap('em');
    if (run.bold === true) wrap('strong');
    out.push(node);
  }
  return out;
}

// ── DOM → runs ────────────────────────────────────────────────────────────────

type Marks = Record<string, string | boolean>;

function atomicRunOf(el: HTMLElement): Run | null {
  const objectId = el.getAttribute('data-object-id');
  if (objectId !== null && objectId !== '') {
    const run: Run = { text: (el.textContent ?? '').replace(/^@/, ''), object_id: objectId };
    const blockId = el.getAttribute('data-block-id');
    if (blockId !== null && blockId !== '') run['block_id'] = blockId;
    return run;
  }
  const tagName = el.getAttribute('data-tag-name');
  if (tagName !== null && tagName !== '') {
    return {
      text: `#${tagName}`,
      tag_id: el.getAttribute('data-tag-id') ?? tagKey(tagName),
      tag_name: tagName,
    };
  }
  const date = el.getAttribute('data-date');
  if (date !== null && date !== '') {
    const run: Run = { text: date, date };
    if (el.getAttribute('data-has-time') === '1') run['has_time'] = true;
    return run;
  }
  if (el.hasAttribute('data-latex')) {
    const latex = el.getAttribute('data-latex') ?? '';
    const run: Run = { text: MATH_GLYPH, type: 'math' };
    if (latex !== '') run['latex'] = latex;
    if (el.getAttribute('data-display') === '1') run['display'] = true;
    return run;
  }
  return null;
}

/** Serializes the content of a block into canonical runs (`spec/text.md` §Spans). */
export function runsFromDom(root: HTMLElement): Run[] {
  const out: Run[] = [];
  const walk = (parent: Node, marks: Marks): void => {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === 3) {
        const text = child.textContent ?? '';
        if (text !== '') out.push({ ...marks, text });
        continue;
      }
      if (!(child instanceof HTMLElement)) continue;
      const tag = child.tagName;
      if (tag === 'BR') {
        out.push({ ...marks, text: '\n' });
        continue;
      }
      const atomic = atomicRunOf(child);
      if (atomic) {
        out.push(atomic);
        continue;
      }
      if (tag === 'DIV' || tag === 'P') {
        if (out.length > 0) out.push({ ...marks, text: '\n' });
        walk(child, marks);
        continue;
      }
      const next: Marks = { ...marks };
      switch (tag) {
        case 'STRONG':
        case 'B':
          next['bold'] = true;
          break;
        case 'EM':
        case 'I':
          next['italic'] = true;
          break;
        case 'U':
          next['underline'] = true;
          break;
        case 'S':
        case 'STRIKE':
        case 'DEL':
          next['strike'] = true;
          break;
        case 'CODE':
          next['code'] = true;
          break;
        case 'MARK':
          next['highlight'] = true;
          break;
        default:
          break;
      }
      const href = child.getAttribute('data-href');
      if (href !== null && href !== '') next['href'] = href;
      const color = child.getAttribute('data-text-color');
      if (color !== null && color !== '') next['text_color'] = color;
      const background = child.getAttribute('data-bg-color');
      if (background !== null && background !== '') next['bg_color'] = background;
      walk(child, next);
    }
  };
  walk(root, {});
  return normalizeRuns(out);
}

// ── Caret and selection ───────────────────────────────────────────────────────

/** Length of a node in editor characters: text, one per `<br>`, recursive otherwise. */
export function nodeLength(node: Node): number {
  if (node.nodeType === 3) return node.textContent?.length ?? 0;
  if (node.nodeType === 1 && (node as HTMLElement).tagName === 'BR') return 1;
  let total = 0;
  for (const child of Array.from(node.childNodes)) total += nodeLength(child);
  return total;
}

/** Display text of a serialized DOM (never reads `innerText`: it eats the atomic spans). */
export function domText(root: Node): string {
  return runsFromText(root);
}

function runsFromText(root: Node): string {
  let text = '';
  const walk = (node: Node): void => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) text += child.textContent ?? '';
      else if (child.nodeType === 1) {
        if ((child as HTMLElement).tagName === 'BR') text += '\n';
        else walk(child);
      }
    }
  };
  walk(root);
  return text;
}

/** The selection inside a block, in display offsets; `null` when it is somewhere else. */
export function selectionOffsets(root: HTMLElement): { start: number; end: number } | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const startRange = range.cloneRange();
  startRange.selectNodeContents(root);
  startRange.setEnd(range.startContainer, range.startOffset);
  const endRange = range.cloneRange();
  endRange.selectNodeContents(root);
  endRange.setEnd(range.endContainer, range.endOffset);
  return {
    start: nodeLength(startRange.cloneContents()),
    end: nodeLength(endRange.cloneContents()),
  };
}

/** Caret offset inside a block (`0` when the caret is elsewhere). */
export function caretOffset(root: HTMLElement): number {
  return selectionOffsets(root)?.start ?? 0;
}

function locate(root: Node, offset: number): { node: Node; offset: number } {
  let remaining = Math.max(0, offset);
  let result: { node: Node; offset: number } = { node: root, offset: root.childNodes.length };
  const walk = (parent: Node): boolean => {
    for (let index = 0; index < parent.childNodes.length; index += 1) {
      const child = parent.childNodes[index];
      if (!child) continue;
      const length = nodeLength(child);
      if (child.nodeType === 3) {
        if (remaining <= length) {
          result = { node: child, offset: remaining };
          return true;
        }
      } else if (child.nodeType === 1 && (child as HTMLElement).tagName === 'BR') {
        if (remaining === 0) {
          result = { node: parent, offset: index };
          return true;
        }
      } else {
        if (remaining === 0) {
          result = { node: parent, offset: index };
          return true;
        }
        if (remaining < length && walk(child)) return true;
      }
      remaining -= length;
      result = { node: parent, offset: index + 1 };
    }
    return false;
  };
  walk(root);
  return result;
}

/** Puts the caret (or a selection) at display offsets of a block. */
export function setSelection(root: HTMLElement, start: number, end?: number): void {
  const selection = window.getSelection();
  if (!selection) return;
  const total = nodeLength(root);
  const from = Math.max(0, Math.min(start, total));
  const to = Math.max(from, Math.min(end ?? start, total));
  const range = document.createRange();
  const head = locate(root, from);
  range.setStart(head.node, head.offset);
  const tail = to === from ? head : locate(root, to);
  range.setEnd(tail.node, tail.offset);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Where a floating menu should appear: under the caret, or under the block. */
export function caretAnchor(el: HTMLElement): { x: number; y: number } {
  const limit = Math.max(240, window.innerWidth - 320);
  const selection = window.getSelection();
  if (selection && selection.rangeCount > 0) {
    const range = selection.getRangeAt(0).cloneRange();
    range.collapse(true);
    const rect = range.getBoundingClientRect();
    if (rect.width !== 0 || rect.height !== 0 || rect.top !== 0 || rect.left !== 0) {
      return { x: Math.min(rect.left, limit), y: rect.bottom + 6 };
    }
  }
  const box = el.getBoundingClientRect();
  return { x: Math.min(box.left, limit), y: box.bottom + 6 };
}

// ── Triggers of the inline menus ──────────────────────────────────────────────

export interface Trigger {
  kind: 'slash' | 'at' | 'hash';
  start: number;
  query: string;
}

/**
 * Matches `/`, `@` or `#` at a word boundary, or `+` at the very start of an empty block:
 * - `+` at offset 0 opens the same creation menu as `/` (Capacities-style).
 * - `@` allows `/` for `@type/name` filtering and spaces while typing a date phrase (`@mañana 9`).
 */
export function triggerOf(text: string, caret: number): Trigger | null {
  const before = text.slice(0, Math.max(0, caret));

  // `+` at the very start of the block opens the `/` creation menu.
  const plusMatch = /^\+([^\s\u00a0/@#]{0,40})$/.exec(before);
  if (plusMatch) {
    const query = plusMatch[1] ?? '';
    return { kind: 'slash', start: 0, query };
  }

  // `@` may contain `/` (for `@type/name`) or spaces while typing a natural date phrase.
  const atIdx = before.lastIndexOf('@');
  if (atIdx >= 0 && (atIdx === 0 || /[\s\u00a0]/.test(before[atIdx - 1] ?? ''))) {
    const query = before.slice(atIdx + 1);
    if (query.length <= 40 && !/[@#]/.test(query)) {
      if (!/[\s\u00a0]/.test(query) || mayBecomeDate(query)) {
        return { kind: 'at', start: atIdx, query };
      }
    }
  }

  const match = /(^|[\s\u00a0])([/#])([^\s\u00a0/@#]{0,40})$/.exec(before);
  if (!match) return null;
  const char = match[2] ?? '';
  const query = match[3] ?? '';
  const kind = char === '/' ? 'slash' : 'hash';
  return { kind, start: caret - query.length - 1, query };
}

// ── The editable block ────────────────────────────────────────────────────────

export interface BlockTextProps {
  block: Block;
  className?: string;
  placeholder?: string;
  /** Accessible name of the editable (the label of the block type). */
  label?: string;
}

/**
 * One inline-editable block. It owns its caret and its DOM; the runs come from the page and go
 * back through `api.editRuns` (debounced) or one of the structural calls.
 */
export function BlockText({ block, className = '', placeholder, label }: BlockTextProps) {
  const api = useEditor();
  const ref = useRef<HTMLDivElement | null>(null);
  const composing = useRef(false);
  // Where an inline Markdown mark was just closed (offset, mark, text length then), until the
  // next input: the browser types the next letters inside that mark, and they belong outside.
  const closedMark = useRef<{ at: number; mark: Mark; length: number } | null>(null);
  const runs = useMemo(() => runsOf(block), [block]);
  const signature = useMemo(() => JSON.stringify(runs), [runs]);
  const painted = useRef('');
  const id = idOf(block);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (signature === painted.current) return;
    if (document.activeElement === el) {
      // The DOM is the truth while the caret is here; the runs will catch up on the next save.
      painted.current = signature;
      return;
    }
    el.replaceChildren(...nodesFromRuns(runs));
    painted.current = signature;
  }, [signature, runs]);

  // Letters typed right after Enter: the native `beforeinput` is the one that can be cancelled.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onBeforeInput = (event: InputEvent) => {
      if (event.isComposing || composing.current) return;
      if (event.inputType !== 'insertText' || !event.data || !api.isBusy()) return;
      event.preventDefault();
      api.hold({ kind: 'text', data: event.data });
    };
    el.addEventListener('beforeinput', onBeforeInput);
    return () => el.removeEventListener('beforeinput', onBeforeInput);
  }, [api]);

  const currentRuns = (): Run[] => {
    const el = ref.current;
    return el ? runsFromDom(el) : runs;
  };

  const handleInput = () => {
    const el = ref.current;
    if (!el) return;
    const domRuns = runsFromDom(el);
    painted.current = JSON.stringify(domRuns);
    const text = displayTextOf(domRuns);
    const caret = caretOffset(el);
    if (!composing.current) {
      const closed = closedMark.current;
      closedMark.current = null;
      if (closed && caret > closed.at && caret - closed.at === text.length - closed.length) {
        const plain = rewriteRange(domRuns, closed.at, caret, (run) => {
          const next = { ...run };
          delete next[closed.mark];
          return next;
        });
        if (JSON.stringify(plain) !== JSON.stringify(domRuns)) {
          api.rewriteRuns(id, plain, caret);
          return;
        }
      }
      const point = markdownPrefix(text);
      if (point && caret === text.length) {
        api.markdown(id, point, domRuns);
        return;
      }
      const closing = text.charAt(caret - 1);
      const inline = closing === '*' || closing === '~' || closing === '`' ? inlineMarkdownAt(domRuns, caret) : null;
      if (inline) {
        closedMark.current = { at: inline.caret, mark: inline.mark, length: displayTextOf(inline.runs).length };
        api.rewriteRuns(id, inline.runs, inline.caret);
        return;
      }
    }
    const trigger = triggerOf(text, caret);
    if (trigger) {
      api.openMenu({
        kind: trigger.kind,
        blockId: id,
        query: trigger.query,
        start: trigger.start,
        anchor: caretAnchor(el),
      });
    } else if (api.isMenuOpen(id)) {
      api.openMenu(null);
    }
    api.editRuns(id, domRuns);
  };

  const applySelectionMark = (mark: 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'highlight') => {
    const el = ref.current;
    if (!el) return;
    const selection = selectionOffsets(el);
    api.applyMark(id, selection?.start ?? 0, selection?.end ?? 0, mark);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const modifier = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();

    // Enter, Backspace… right after Enter: the caret has not moved yet, so wait for it.
    if (!modifier && !event.altKey && !composing.current && isHeldKey(event.key) && api.isBusy()) {
      event.preventDefault();
      api.hold({ kind: 'key', key: event.key, shift: event.shiftKey });
      return;
    }

    if (modifier && !event.altKey) {
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) api.redo();
        else api.undo();
        return;
      }
      if (key === 'y' && !event.shiftKey) {
        event.preventDefault();
        api.redo();
        return;
      }
      if (key === 'b' || key === 'i' || key === 'u' || key === 'e') {
        event.preventDefault();
        applySelectionMark(key === 'b' ? 'bold' : key === 'i' ? 'italic' : key === 'u' ? 'underline' : 'code');
        return;
      }
      if (event.shiftKey && key === 'h') {
        event.preventDefault();
        applySelectionMark('highlight');
        return;
      }
    }
    if (modifier && event.altKey) {
      const shortcuts: Record<string, () => void> = {
        '0': () => api.convert(id, 'paragraph'),
        '1': () => api.convert(id, 'heading', { level: 1 }),
        '2': () => api.convert(id, 'heading', { level: 2 }),
        '3': () => api.convert(id, 'heading', { level: 3 }),
        '4': () => api.convert(id, 'bullet_list'),
        '5': () => api.convert(id, 'numbered_list'),
        '6': () => api.convert(id, 'todo'),
      };
      const action = shortcuts[event.key];
      if (action) {
        event.preventDefault();
        action();
        return;
      }
    }

    const selection = selectionOffsets(el);
    const collapsed = selection === null || selection.start === selection.end;
    const text = domText(el);

    switch (event.key) {
      case 'Enter': {
        if (api.isMenuOpen(id)) {
          event.preventDefault();
          api.closeMenu();
          return;
        }
        event.preventDefault();
        if (event.shiftKey) {
          document.execCommand('insertLineBreak');
          handleInput();
          return;
        }
        const domRuns = currentRuns();
        // With a selection, Enter deletes it, like the browser would: the block keeps what is
        // before the selection and the new block what is after it.
        const range = selectionOffsets(el);
        const from = range && range.start !== range.end ? range.start : caretOffset(el);
        const to = range && range.start !== range.end ? range.end : from;
        const [left] = splitRunsAt(domRuns, from);
        const [, right] = splitRunsAt(domRuns, to);
        api.openMenu(null);
        api.split(id, left, right);
        return;
      }
      case 'Backspace': {
        if (collapsed && caretOffset(el) === 0) {
          event.preventDefault();
          api.openMenu(null);
          api.mergeBack(id);
        }
        return;
      }
      case 'Delete': {
        // The next block is another contentEditable, so the browser cannot merge them by itself.
        return;
      }
      case 'Tab': {
        event.preventDefault();
        api.indent(id, event.shiftKey ? -1 : 1);
        return;
      }
      case 'Escape': {
        // Esc order (`docs/keyboard.md` §4.2): popup → text selection → block mode.
        if (api.isMenuOpen(id)) {
          api.openMenu(null);
        } else if (!collapsed) {
          window.getSelection()?.collapseToEnd();
        } else {
          event.preventDefault();
          api.selectBlocks(id, 0);
        }
        return;
      }
      case 'ArrowUp': {
        if (collapsed && caretOffset(el) === 0) {
          event.preventDefault();
          if (event.shiftKey) api.selectBlocks(id, -1);
          else api.moveFocus(id, -1);
        }
        return;
      }
      case 'ArrowDown': {
        if (collapsed && caretOffset(el) >= text.length) {
          event.preventDefault();
          if (event.shiftKey) api.selectBlocks(id, 1);
          else api.moveFocus(id, 1);
        }
        return;
      }
      case 'ArrowLeft': {
        if (collapsed && caretOffset(el) === 0) {
          event.preventDefault();
          api.moveFocus(id, -1);
        }
        return;
      }
      case 'ArrowRight': {
        if (collapsed && caretOffset(el) >= text.length) {
          event.preventDefault();
          api.moveFocus(id, 1);
        }
        return;
      }
      default:
        return;
    }
  };

  return (
    <div
      ref={ref}
      className={`bt ${className}`.trim()}
      data-text-root={id}
      contentEditable={!api.readOnly}
      suppressContentEditableWarning
      spellCheck
      role="textbox"
      aria-multiline
      aria-label={label ?? api.t.blocks.paragraph}
      data-placeholder={placeholder}
      onInput={handleInput}
      onKeyDown={handleKeyDown}
      onPaste={(event) => {
        event.preventDefault();
        const images = pastedImages(event.clipboardData);
        if (images.length > 0) {
          api.pasteImages(id, images);
          return;
        }
        const text = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
        const root = ref.current;
        const offsets = root ? selectionOffsets(root) : null;
        const url = pastedUrl(text);
        if (url !== null && offsets) {
          api.pasteUrl(id, offsets.start, offsets.end, url);
          return;
        }
        const parsed = parsePastedMarkdown(text);
        if (parsed && offsets) {
          api.pasteBlocks(id, offsets.start, offsets.end, parsed);
          return;
        }
        if (text !== '') document.execCommand('insertText', false, text);
      }}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={() => {
        composing.current = false;
      }}
      onBlur={(event) => {
        api.flush(id);
        const next = event.relatedTarget as HTMLElement | null;
        if (!next || !next.closest('.popover')) api.openMenu(null);
      }}
    />
  );
}
