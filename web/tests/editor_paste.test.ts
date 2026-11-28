import { describe, expect, it } from 'vitest';
import type { Block } from '../src/core/model/doc';
import {
  normalizeWebUrl,
  pastedImages,
  parseInlineMarkdown,
  parsePastedMarkdown,
  placeImageBlocks,
  splicePastedBlocks,
} from '../src/editor/paste';
import { displayTextOf, runsOf } from '../src/editor/runs';
import { isSpecialCreateType } from '../src/views/CreateObjectModal';

describe('normalizeWebUrl', () => {
  it('accepts valid http(s) URLs and normalizes bare domains', () => {
    expect(normalizeWebUrl('https://example.com/path?a=1')).toBe('https://example.com/path?a=1');
    expect(normalizeWebUrl('  http://yaop.app/docs  ')).toBe('http://yaop.app/docs');
    expect(normalizeWebUrl('example.com/article')).toBe('https://example.com/article');
  });

  it('rejects empty strings, whitespace, plain words and non-http schemes', () => {
    expect(normalizeWebUrl('')).toBeNull();
    expect(normalizeWebUrl('   ')).toBeNull();
    expect(normalizeWebUrl('not a url')).toBeNull();
    expect(normalizeWebUrl('hello')).toBeNull();
    expect(normalizeWebUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeWebUrl('ftp://example.com/file')).toBeNull();
  });
});

describe('parseInlineMarkdown', () => {
  it('leaves plain text unformatted', () => {
    const res = parseInlineMarkdown('hola mundo');
    expect(res.hasFormatting).toBe(false);
    expect(res.runs).toEqual([{ text: 'hola mundo' }]);
  });

  it('parses bold, italic, code, strikethrough and links', () => {
    const res = parseInlineMarkdown('**bold** *it* `code` ~~del~~ [YAOP](https://yaop.app)');
    expect(res.hasFormatting).toBe(true);
    expect(displayTextOf(res.runs)).toBe('bold it code del YAOP');
    expect(res.runs.find((r) => r.text === 'bold')?.['bold']).toBe(true);
    expect(res.runs.find((r) => r.text === 'it')?.['italic']).toBe(true);
    expect(res.runs.find((r) => r.text === 'code')?.['code']).toBe(true);
    expect(res.runs.find((r) => r.text === 'del')?.['strike']).toBe(true);
    expect(res.runs.find((r) => r.text === 'YAOP')?.['href']).toBe('https://yaop.app');
  });
});

describe('parsePastedMarkdown', () => {
  it('returns null for a single plain line so inline insertText runs', () => {
    expect(parsePastedMarkdown('just a normal sentence')).toBeNull();
    expect(parsePastedMarkdown('   ')).toBeNull();
  });

  it('parses headings, lists, todos, quotes, dividers and fenced code blocks', () => {
    const md = [
      '# Title',
      '- bullet one',
      '  - nested bullet',
      '1. first',
      '2. second',
      '- [x] done task',
      '- [ ] open task',
      '> a quote',
      '---',
      '```ts',
      'const x = 1;',
      '```',
    ].join('\n');
    const blocks = parsePastedMarkdown(md);
    expect(blocks).not.toBeNull();
    expect(blocks!.map((b) => b['type'])).toEqual([
      'heading',
      'bullet_list',
      'bullet_list',
      'numbered_list',
      'numbered_list',
      'todo',
      'todo',
      'quote',
      'divider',
      'code',
    ]);
    expect(blocks![0]!['level']).toBe(1);
    expect(blocks![2]!['indent']).toBe(2);
    expect(blocks![5]!['checked']).toBe(true);
    expect(blocks![6]!['checked']).toBe(false);
    expect(blocks![9]!['language']).toBe('ts');
    expect(blocks![9]!['text']).toBe('const x = 1;');
  });
});

describe('splicePastedBlocks', () => {
  it('replaces an empty paragraph in place', () => {
    const initial: Block[] = [{ id: 'b1', type: 'paragraph', runs: [] }];
    const pasted = parsePastedMarkdown('# Hi\nWorld')!;
    const res = splicePastedBlocks(initial, 0, 0, 0, pasted);
    expect(res.blocks).toHaveLength(2);
    expect(res.blocks[0]!['type']).toBe('heading');
    expect(displayTextOf(runsOf(res.blocks[1]!))).toBe('World');
  });

  it('merges a single formatted paragraph inline at the caret', () => {
    const initial: Block[] = [{ id: 'b1', type: 'paragraph', runs: [{ text: 'hello world' }] }];
    const pasted = parsePastedMarkdown('**big** ')!;
    const res = splicePastedBlocks(initial, 0, 6, 6, pasted);
    expect(res.blocks).toHaveLength(1);
    expect(displayTextOf(runsOf(res.blocks[0]!))).toBe('hello big world');
    expect(res.focus).toEqual({ id: 'b1', start: 10 });
  });
});

describe('placeImageBlocks', () => {
  it('replaces an empty trailing paragraph and adds a fresh paragraph below', () => {
    const initial: Block[] = [{ id: 'p1', type: 'paragraph', runs: [] }];
    const res = placeImageBlocks(initial, 0, ['asset123']);
    expect(res.blocks.map((b) => b['type'])).toEqual(['image', 'paragraph']);
    expect(res.blocks[0]!['asset_id']).toBe('asset123');
    expect(res.focus?.id).toBe(res.blocks[1]!['id']);
  });

  it('inserts image block after a non-empty block', () => {
    const initial: Block[] = [{ id: 'p1', type: 'paragraph', runs: [{ text: 'keep me' }] }];
    const res = placeImageBlocks(initial, 0, ['a1', 'a2']);
    expect(res.blocks.map((b) => b['type'])).toEqual(['paragraph', 'image', 'image', 'paragraph']);
    expect(res.blocks[1]!['asset_id']).toBe('a1');
    expect(res.blocks[2]!['asset_id']).toBe('a2');
  });
});

describe('isSpecialCreateType', () => {
  it('flags image, web, audio and pdf as special-creation types', () => {
    expect(isSpecialCreateType('image')).toBe(true);
    expect(isSpecialCreateType('web')).toBe(true);
    expect(isSpecialCreateType('audio')).toBe(true);
    expect(isSpecialCreateType('pdf')).toBe(true);
    expect(isSpecialCreateType('note')).toBe(false);
    expect(isSpecialCreateType('task')).toBe(false);
    expect(isSpecialCreateType('book')).toBe(false);
  });
});

describe('pastedImages', () => {
  const png = new File([new Uint8Array([137, 80, 78, 71])], 'image.png', { type: 'image/png' });
  function clipboard(data: Record<string, string>): DataTransfer {
    return {
      types: [...Object.keys(data), 'Files'],
      getData: (type: string) => data[type] ?? '',
      items: [{ kind: 'file', type: 'image/png', getAsFile: () => png }],
      files: [png],
    } as unknown as DataTransfer;
  }

  it('takes a lone image', () => {
    expect(pastedImages(clipboard({}))).toEqual([png]);
  });

  it('takes the image of a browser "Copy image", which also carries its URL as text', () => {
    const data = clipboard({ 'text/plain': 'https://example.com/a.png', 'text/html': '<img src="https://example.com/a.png">' });
    expect(pastedImages(data)).toEqual([png]);
  });

  it('leaves the image of an office suite copy, which means the text', () => {
    const data = clipboard({ 'text/plain': 'Hola mundo', 'text/rtf': '{\\rtf1 Hola mundo}' });
    expect(pastedImages(data)).toEqual([]);
  });
});
