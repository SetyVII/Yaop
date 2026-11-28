// Pure clipboard-paste helpers for the block editor:
// - extracting image files from DataTransfer;
// - normalizing web URLs for Web link creation;
// - parsing multi-line / Markdown text into blocks with inline formatting;
// - splicing pasted blocks or image blocks into the flat block list.

import type { Block } from '../core/model/doc';
import { normalizeRuns, type Run } from '../core/model/spans';
import type { JsonObject } from '../core/model/wire';
import {
  freshId,
  idOf,
  isTextBlock,
  levelOf,
  renumber,
  typeOf,
  withLevel,
  type BlocksResult,
} from './blockops';
import { displayTextOf, runsOf, sliceRuns } from './runs';

/**
 * Normalizes a user-entered or pasted Web link URL.
 * Accepts `http://...`, `https://...`, or a bare domain (`example.com/path` → `https://example.com/path`).
 * Returns `null` when empty, containing whitespace, or not a valid http(s) URL.
 */
export function normalizeWebUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '' || /\s/.test(trimmed)) return null;
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(candidate)) return null;
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?$/i.test(candidate)) return null;
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.hostname === '' || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Extracts image `File`s from a clipboard or drag-and-drop `DataTransfer`, deduplicated. */
/**
 * Images of a paste. The one exception is an office suite (Word, LibreOffice, Excel): it puts a
 * PNG rendering next to the copied text, and that paste means the text. Those suites always add
 * RTF; a browser's "Copy image" adds the image URL as text/plain and HTML but never RTF.
 */
export function pastedImages(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];
  const types = Array.from(data.types ?? []);
  const fromOffice = types.includes('text/rtf') || types.includes('application/rtf');
  if (fromOffice && data.getData('text/plain').trim() !== '') return [];
  return extractClipboardImages(data);
}

export function extractClipboardImages(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];
  const out: File[] = [];
  const seen = new Set<string>();
  const push = (file: File | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    const key = `${file.name}|${file.size}|${file.type}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(file);
  };
  if (data.items) {
    for (let i = 0; i < data.items.length; i += 1) {
      const item = data.items[i];
      if (item && item.kind === 'file' && item.type.startsWith('image/')) {
        push(item.getAsFile());
      }
    }
  }
  if (out.length === 0 && data.files) {
    for (let i = 0; i < data.files.length; i += 1) {
      push(data.files[i] ?? null);
    }
  }
  return out;
}

/**
 * Parses common inline Markdown (`**bold**`, `*italic*`, `` `code` ``, `~~strike~~`, `[label](url)`)
 * into normalized `Run`s.
 */
export function parseInlineMarkdown(text: string): { runs: Run[]; hasFormatting: boolean } {
  if (text === '') return { runs: [], hasFormatting: false };
  const pattern =
    /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|`([^`\n]+)`|\*\*([^*\n]+)\*\*|__([^_\n]+)__|~~([^~\n]+)~~|\*([^*\s][^*\n]*?)\*)/g;
  const runs: Run[] = [];
  let cursor = 0;
  let hasFormatting = false;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) {
      runs.push({ text: text.slice(cursor, match.index) });
    }
    if (match[2] !== undefined && match[3] !== undefined) {
      runs.push({ text: match[2], href: match[3] });
      hasFormatting = true;
    } else if (match[4] !== undefined) {
      runs.push({ text: match[4], code: true });
      hasFormatting = true;
    } else if (match[5] !== undefined || match[6] !== undefined) {
      runs.push({ text: (match[5] ?? match[6]) as string, bold: true });
      hasFormatting = true;
    } else if (match[7] !== undefined) {
      runs.push({ text: match[7], strike: true });
      hasFormatting = true;
    } else if (match[8] !== undefined) {
      runs.push({ text: match[8], italic: true });
      hasFormatting = true;
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) {
    runs.push({ text: text.slice(cursor) });
  }
  return { runs: normalizeRuns(runs), hasFormatting };
}

function indentFromSpaces(prefix: string): number {
  let spaces = 0;
  for (const ch of prefix) spaces += ch === '\t' ? 2 : 1;
  return Math.min(6, Math.floor(spaces / 2));
}

function textBlock(type: string, runs: Run[], extra: JsonObject = {}, indent = 0): Block {
  const base: JsonObject = { id: freshId(), type, runs, ...extra };
  return indent > 0 ? withLevel(base as Block, indent) : (base as Block);
}

/**
 * Parses pasted plain/Markdown text into blocks.
 * Returns `null` when the text is a single unformatted plain line so the editor can keep fast
 * inline `insertText`.
 */
export function parsePastedMarkdown(raw: string): Block[] | null {
  const normalized = raw.replace(/\r\n?/g, '\n');
  if (normalized.trim() === '') return null;
  const lines = normalized.split('\n');
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') lines.pop();
  while (lines.length > 0 && lines[0]!.trim() === '') lines.shift();
  if (lines.length === 0) return null;

  const blocks: Block[] = [];
  let hasStructure = lines.length > 1;
  let hasInline = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;

    // Fenced code block: ```lang ... ```
    const fence = /^```([\w+-]*)\s*$/.exec(line.trim());
    if (fence) {
      hasStructure = true;
      const codeLines: string[] = [];
      let j = i + 1;
      while (j < lines.length && !/^```\s*$/.test(lines[j]!.trim())) {
        codeLines.push(lines[j]!);
        j += 1;
      }
      blocks.push({
        id: freshId(),
        type: 'code',
        language: fence[1] || 'plain',
        text: codeLines.join('\n'),
      } as Block);
      i = j;
      continue;
    }

    if (line.trim() === '') continue;

    // Divider
    if (/^(?:---+|\*\*\*+|___+)\s*$/.test(line.trim())) {
      hasStructure = true;
      blocks.push({ id: freshId(), type: 'divider' } as Block);
      continue;
    }

    // Heading (# .. ####)
    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    if (heading) {
      hasStructure = true;
      const parsed = parseInlineMarkdown(heading[2]!);
      blocks.push(textBlock('heading', parsed.runs, { level: heading[1]!.length }));
      continue;
    }

    // Todo (- [ ] / - [x] / [] )
    const todo = /^(\s*)(?:[-*+]\s+)?\[([ xX])\]\s+(.*)$/.exec(line);
    if (todo) {
      hasStructure = true;
      const parsed = parseInlineMarkdown(todo[3]!);
      blocks.push(
        textBlock('todo', parsed.runs, { checked: todo[2]!.toLowerCase() === 'x' }, indentFromSpaces(todo[1]!)),
      );
      continue;
    }

    // Bullet list
    const bullet = /^(\s*)[-*+]\s+(.+)$/.exec(line);
    if (bullet) {
      hasStructure = true;
      const parsed = parseInlineMarkdown(bullet[2]!);
      blocks.push(textBlock('bullet_list', parsed.runs, {}, indentFromSpaces(bullet[1]!)));
      continue;
    }

    // Numbered list
    const numbered = /^(\s*)(\d+)\.\s+(.+)$/.exec(line);
    if (numbered) {
      hasStructure = true;
      const parsed = parseInlineMarkdown(numbered[3]!);
      blocks.push(
        textBlock('numbered_list', parsed.runs, { number: Number(numbered[2]) }, indentFromSpaces(numbered[1]!)),
      );
      continue;
    }

    // Quote
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      hasStructure = true;
      const parsed = parseInlineMarkdown(quote[1]!);
      blocks.push(textBlock('quote', parsed.runs));
      continue;
    }

    // Paragraph
    const parsed = parseInlineMarkdown(line);
    if (parsed.hasFormatting) hasInline = true;
    blocks.push(textBlock('paragraph', parsed.runs));
  }

  if (blocks.length === 0) return null;
  if (!hasStructure && !hasInline) return null;
  return renumber(blocks);
}

/**
 * Splices `pasted` blocks into `blocks` at `index` replacing display range `[start, end)`.
 */
export function splicePastedBlocks(
  blocks: readonly Block[],
  index: number,
  start: number,
  end: number,
  pasted: readonly Block[],
): BlocksResult {
  if (pasted.length === 0) return { blocks: [...blocks] };
  const target = blocks[index];
  if (!target) {
    const next = renumber([...blocks, ...pasted]);
    const last = pasted[pasted.length - 1]!;
    return {
      blocks: next,
      focus: isTextBlock(last)
        ? { id: idOf(last), start: displayTextOf(runsOf(last)).length }
        : { id: idOf(last), start: -1 },
    };
  }

  const runs = runsOf(target);
  const total = displayTextOf(runs).length;
  const before = sliceRuns(runs, 0, Math.max(0, start));
  const after = sliceRuns(runs, Math.min(total, end), total);
  const beforeEmpty = displayTextOf(before) === '';
  const afterEmpty = displayTextOf(after) === '';

  // Single formatted paragraph pasted into a text block: merge inline.
  if (pasted.length === 1 && typeOf(pasted[0]!) === 'paragraph' && isTextBlock(target)) {
    const inserted = runsOf(pasted[0]!);
    const merged = normalizeRuns([...before, ...inserted, ...after]);
    const next = [...blocks];
    next[index] = { ...target, runs: merged } as Block;
    return {
      blocks: renumber(next),
      focus: { id: idOf(target), start: displayTextOf(before).length + displayTextOf(inserted).length },
    };
  }

  const baseLevel = levelOf(target);
  const adjusted = pasted.map((block) =>
    baseLevel > 0 ? withLevel(block, levelOf(block) + baseLevel) : block,
  );

  // Empty paragraph: replace in place.
  if (typeOf(target) === 'paragraph' && beforeEmpty && afterEmpty) {
    const next = [...blocks];
    next.splice(index, 1, ...adjusted);
    const last = adjusted[adjusted.length - 1]!;
    return {
      blocks: renumber(next),
      focus: isTextBlock(last)
        ? { id: idOf(last), start: displayTextOf(runsOf(last)).length }
        : { id: idOf(last), start: -1 },
    };
  }

  const replacement: Block[] = [];
  if (!beforeEmpty) {
    replacement.push({ ...target, runs: before } as Block);
  }
  replacement.push(...adjusted);
  let focusTarget = adjusted[adjusted.length - 1]!;
  let focusOffset = isTextBlock(focusTarget) ? displayTextOf(runsOf(focusTarget)).length : -1;

  if (!afterEmpty) {
    const tail = withLevel({ id: freshId(), type: 'paragraph', runs: after } as Block, baseLevel);
    replacement.push(tail);
    focusTarget = tail;
    focusOffset = 0;
  }

  const next = [...blocks];
  next.splice(index, 1, ...replacement);
  return {
    blocks: renumber(next),
    focus: { id: idOf(focusTarget), start: focusOffset },
  };
}

/** Creates an `image` block for `assetId` matching the desktop wire shape. */
export function imageBlock(assetId: string): Block {
  return {
    id: freshId(),
    type: 'image',
    asset_id: assetId,
    width_percent: 1,
    runs: [],
  } as Block;
}

/**
 * Places one or more `image` blocks at `index`: replaces an empty paragraph in place, or inserts
 * right after `index`. Always leaves a paragraph below when inserting at the end so the user can
 * keep typing immediately.
 */
export function placeImageBlocks(
  blocks: readonly Block[],
  index: number,
  assetIds: readonly string[],
): BlocksResult {
  if (assetIds.length === 0) return { blocks: [...blocks] };
  const images = assetIds.map((assetId) => imageBlock(assetId));
  const next = [...blocks];

  if (index < 0 || index >= next.length) {
    const tail: Block = { id: freshId(), type: 'paragraph', runs: [] } as Block;
    next.push(...images, tail);
    return { blocks: renumber(next), focus: { id: idOf(tail), start: 0 } };
  }

  const target = next[index]!;
  const isEmptyParagraph = typeOf(target) === 'paragraph' && displayTextOf(runsOf(target)).trim() === '';
  if (isEmptyParagraph) {
    const isLast = index === next.length - 1;
    if (isLast) {
      const tail: Block = { id: freshId(), type: 'paragraph', runs: [] } as Block;
      next.splice(index, 1, ...images, tail);
      return { blocks: renumber(next), focus: { id: idOf(tail), start: 0 } };
    }
    next.splice(index, 1, ...images);
    const after = next[index + images.length]!;
    return {
      blocks: renumber(next),
      focus: isTextBlock(after) ? { id: idOf(after), start: 0 } : { id: idOf(images[images.length - 1]!), start: -1 },
    };
  }

  const isLast = index === next.length - 1;
  if (isLast) {
    const tail: Block = { id: freshId(), type: 'paragraph', runs: [] } as Block;
    next.splice(index + 1, 0, ...images, tail);
    return { blocks: renumber(next), focus: { id: idOf(tail), start: 0 } };
  }
  next.splice(index + 1, 0, ...images);
  return {
    blocks: renumber(next),
    focus: { id: idOf(images[images.length - 1]!), start: -1 },
  };
}
