// Inline Markdown typed in a block (`src/editor/inlineMarkdown.ts`).
import { describe, expect, it } from 'vitest';
import { inlineMarkdownAt } from '../src/editor/inlineMarkdown';

const at = (text: string) => inlineMarkdownAt([{ text }], text.length);

describe('inline markdown while typing', () => {
  it('closes bold, italic, strike and code', () => {
    expect(at('hola **mundo**')).toEqual({ runs: [{ text: 'hola ' }, { text: 'mundo', bold: true }], caret: 10, mark: 'bold' });
    expect(at('*sí*')?.runs).toEqual([{ text: 'sí', italic: true }]);
    expect(at('a ~~b c~~')?.runs).toEqual([{ text: 'a ' }, { text: 'b c', strike: true }]);
    expect(at('x `y`')?.runs).toEqual([{ text: 'x ' }, { text: 'y', code: true }]);
  });

  it('leaves arithmetic, snake_case-like and half-typed delimiters alone', () => {
    expect(at('2 * 3 *')).toBeNull();
    expect(at('a*b*')).toBeNull();
    expect(at('**hola*')).toBeNull();
    expect(at('** **')).toBeNull();
  });

  it('keeps delimiters typed inside code literal', () => {
    expect(inlineMarkdownAt([{ text: '**a**', code: true }], 5)).toBeNull();
  });
});
