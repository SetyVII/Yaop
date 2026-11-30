// Inline Markdown while typing: closing `**bold**`, `*italic*`, `~~strike~~` or `` `code` `` right
// before the caret turns the span into that mark and drops the delimiters. Pure: runs in, runs out.

import type { Run } from '../core/model/spans';
import { displayTextOf, rangeHasMark, replaceRange, rewriteRange, type Mark } from './runs';

interface Rule {
  mark: Mark;
  delimiter: string;
  /** Matches the end of the text before the caret; group 1 is what precedes the opening. */
  pattern: RegExp;
}

// The content may not start or end with a space, so `2 * 3 * 4` stays as typed.
const RULES: Rule[] = [
  { mark: 'bold', delimiter: '**', pattern: /(^|[^*])\*\*([^*\s](?:[^*\n]*[^*\s])?)\*\*$/ },
  { mark: 'strike', delimiter: '~~', pattern: /(^|[^~])~~([^~\s](?:[^~\n]*[^~\s])?)~~$/ },
  { mark: 'code', delimiter: '`', pattern: /(^|[^`])`([^`\n]+)`$/ },
  { mark: 'italic', delimiter: '*', pattern: /(^|[^*\w])\*([^*\s](?:[^*\n]*[^*\s])?)\*$/ },
];

export interface InlineMarkdownResult {
  runs: Run[];
  caret: number;
  mark: Mark;
}

/** The runs with the span closed at `caret` marked, or null when nothing was closed there. */
export function inlineMarkdownAt(runs: readonly Run[], caret: number): InlineMarkdownResult | null {
  const before = displayTextOf(runs).slice(0, caret);
  for (const rule of RULES) {
    const match = rule.pattern.exec(before);
    if (!match) continue;
    const content = match[2] ?? '';
    const size = rule.delimiter.length;
    const open = match.index + (match[1] ?? '').length;
    const close = caret - size;
    // Delimiters typed inside code stay literal.
    if (rangeHasMark(runs, open, open + size, 'code') || rangeHasMark(runs, close, caret, 'code')) continue;
    let next = replaceRange(runs, close, caret, null);
    next = replaceRange(next, open, open + size, null);
    next = rewriteRange(next, open, open + content.length, (run) => ({ ...run, [rule.mark]: true }));
    return { runs: next, caret: open + content.length, mark: rule.mark };
  }
  return null;
}
