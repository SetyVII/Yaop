// Pasting a URL: detection, the Web link object the desktop expects and where the card lands.

import { describe, expect, it } from 'vitest';
import type { Block } from '../src/core/model/doc';
import { readWireObject } from '../src/core/model/wireobject';
import { levelOf } from '../src/editor/blockops';
import {
  bareHost,
  bookmarkBlock,
  embedBlock,
  findWebLink,
  newWebLink,
  pastedUrl,
  pathOf,
  safeHref,
  placeCard,
  webCard,
} from '../src/editor/weblink';

describe('safeHref', () => {
  it('keeps absolute http(s), mailto and tel URLs', () => {
    for (const url of ['https://example.com/a?b=1', 'http://example.com', 'mailto:a@b.c', 'tel:+34600000000']) {
      expect(safeHref(url)).toBe(url);
    }
    expect(safeHref('  https://example.com  ')).toBe('https://example.com');
  });

  it('drops script and data schemes, relative and empty values', () => {
    for (const url of [
      'javascript:alert(1)',
      ' JavaScript:alert(1)',
      'java\tscript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'example.com',
      '/relative',
      '',
      null,
      undefined,
    ]) {
      expect(safeHref(url)).toBeUndefined();
    }
  });
});

describe('pastedUrl', () => {
  it('accepts one http(s) URL, trimmed', () => {
    expect(pastedUrl('  https://youtu.be/R4h9ieJGjtY \n')).toBe('https://youtu.be/R4h9ieJGjtY');
    expect(pastedUrl('http://example.com/a?b=1')).toBe('http://example.com/a?b=1');
  });

  it('rejects text, several URLs and other schemes', () => {
    expect(pastedUrl('mira https://example.com')).toBeNull();
    expect(pastedUrl('https://a.com https://b.com')).toBeNull();
    expect(pastedUrl('javascript:alert(1)')).toBeNull();
    expect(pastedUrl('ftp://example.com')).toBeNull();
    expect(pastedUrl('')).toBeNull();
  });
});

describe('host and path', () => {
  it('drops www. and splits the address', () => {
    expect(bareHost('https://www.youtube.com/watch?v=R4h9ieJGjtY')).toBe('youtube.com');
    expect(pathOf('https://www.youtube.com/watch?v=R4h9ieJGjtY')).toBe('/watch?v=R4h9ieJGjtY');
    expect(pathOf('https://example.com/')).toBe('');
  });
});

describe('the Web link object', () => {
  it('has the desktop shape: host title, url, site_name, reviewed and a self bookmark', () => {
    const { title, properties } = newWebLink('https://www.youtube.com/watch?v=x', 'web_1');
    expect(title).toBe('youtube.com');
    expect(properties['url']).toBe('https://www.youtube.com/watch?v=x');
    expect(properties['site_name']).toBe('youtube.com');
    expect(properties['reviewed']).toBe(false);
    const blocks = properties['blocks'] as Block[];
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.['type']).toBe('bookmark');
    expect(blocks[0]?.['object_id']).toBe('web_1');
  });

  it('reuses an active object with the same URL and ignores trashed ones', () => {
    const live = readWireObject({ id: 'w1', type_id: 'web', title: 'a', properties: { url: 'https://a.com' } });
    const gone = readWireObject({
      id: 'w2',
      type_id: 'web',
      title: 'b',
      properties: { url: 'https://b.com' },
      trashed_at: '2026-11-01T00:00:00Z',
    });
    expect(findWebLink([gone, live], 'https://a.com')?.id).toBe('w1');
    expect(findWebLink([gone, live], 'https://b.com')).toBeNull();
  });
});

describe('placeCard', () => {
  const para = (id: string, text: string, indent?: number): Block =>
    ({ id, type: 'paragraph', runs: text === '' ? [] : [{ text }], ...(indent ? { indent: indent + 1 } : {}) }) as Block;

  it('replaces a block left empty by the URL', () => {
    const card = embedBlock('w1', 'compact');
    const result = placeCard([para('a', ''), para('b', 'luego')], 0, [], card);
    expect(result.blocks.map((b) => b['type'])).toEqual(['embed', 'paragraph']);
    expect(result.blocks[0]?.['view_mode']).toBe('compact');
  });

  it('keeps the text and puts the card below it (cards never indent, spec/text.md)', () => {
    const card = bookmarkBlock('https://a.com', 'w1');
    const result = placeCard([para('a', 'mira', 1)], 0, [{ text: 'mira ' }], card);
    expect(result.blocks.map((b) => b['type'])).toEqual(['paragraph', 'bookmark']);
    expect(levelOf(result.blocks[0] as Block)).toBe(1);
    expect(levelOf(result.blocks[1] as Block)).toBe(0);
    expect(result.blocks[0]?.['runs']).toEqual([{ text: 'mira ' }]);
  });
});

describe('webCard', () => {
  it('prefers the object metadata and hides a desktop-local cover id', () => {
    const object = readWireObject({
      id: 'w1',
      type_id: 'web',
      title: 'Claude Opus 5.6',
      properties: {
        url: 'https://www.youtube.com/watch?v=R4h9ieJGjtY',
        description: 'Opus 5.6 ya se está filtrando',
        cover: { asset_id: 'abc123' },
      },
    });
    const card = webCard(null, object);
    expect(card.title).toBe('Claude Opus 5.6');
    expect(card.description).toBe('Opus 5.6 ya se está filtrando');
    expect(card.host).toBe('youtube.com');
    expect(card.path).toBe('/watch?v=R4h9ieJGjtY');
    expect(card.coverAsset).toBe('abc123');
    const local = readWireObject({ id: 'w2', type_id: 'web', properties: { cover: { asset_id: 'cover_x' } } });
    expect(webCard(null, local).coverAsset).toBe('');
  });

  it('falls back to the block when the object has not arrived', () => {
    const card = webCard(bookmarkBlock('https://github.com/a/b', 'w9'), null);
    expect(card.title).toBe('github.com');
    expect(card.url).toBe('https://github.com/a/b');
  });
});
