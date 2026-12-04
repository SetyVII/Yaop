// Pasting a URL (product §8.1): the editor offers to keep it as a link or turn it into a Web
// link object shown as a chip or a card. Pure helpers; the page does the saving.
//
// Wire shapes match the desktop (`Workspace::createWebLinkFromUrl`, `EditorModel::pasteUrlAs`)
// so a card pasted here reads the same there:
//   - the object: type `web`, title = bare host, `url`, `site_name`, `reviewed: false`, and one
//     `bookmark` block pointing at itself;
//   - in the note: a mention run, an `embed` block (`view_mode` compact | full) or a `bookmark`
//     block carrying `object_id`.
//
// The browser cannot fetch the page (CSP `connect-src 'self'`, and the server must not see the
// URL, product §15), so the card shows the metadata the object already has: whatever a desktop
// stored when it fetched OpenGraph, otherwise the host and the address.

import type { Block } from '../core/model/doc';
import type { Run } from '../core/model/spans';
import { asString, isJsonObject, type JsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { freshId, levelOf, renumber, withLevel, type BlocksResult } from './blockops';
import { displayTextOf } from './runs';

export const WEB_TYPE = 'web';

/** What the paste menu can turn a pasted URL into. */
export type PasteUrlMode = 'link' | 'mention' | 'compact' | 'bookmark' | 'full' | 'remove';

export const PASTE_URL_MODES: readonly PasteUrlMode[] = ['link', 'mention', 'compact', 'bookmark', 'full', 'remove'];

const SAFE_HREF_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/**
 * `raw` as an href only when it is an absolute http(s), mailto or tel URL; `undefined` otherwise.
 * URLs come from synced objects, and React does not block `javascript:` in `href`.
 */
export function safeHref(raw: string | null | undefined): string | undefined {
  const value = (raw ?? '').trim();
  if (value === '') return undefined;
  try {
    return SAFE_HREF_SCHEMES.has(new URL(value).protocol) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The pasted text when it is exactly one http(s) URL, trimmed; `null` otherwise. */
export function pastedUrl(text: string): string | null {
  const clean = text.trim();
  if (clean === '' || /\s/.test(clean) || !/^https?:\/\//i.test(clean)) return null;
  try {
    const url = new URL(clean);
    return url.hostname === '' ? null : clean;
  } catch {
    return null;
  }
}

/** Host without `www.` (`youtu.be`, `github.com`); the URL itself when it does not parse. */
export function bareHost(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.startsWith('www.') ? host.slice(4) : host;
  } catch {
    return url;
  }
}

/** Path, query and fragment, for the grey half of a card's address line. */
export function pathOf(url: string): string {
  try {
    const parsed = new URL(url);
    const rest = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return rest === '/' ? '' : rest;
  } catch {
    return '';
  }
}

/** An active Web link object with exactly this URL, so the same page is never stored twice. */
export function findWebLink(objects: Iterable<WireObject>, url: string): WireObject | null {
  for (const object of objects) {
    if (object.type_id !== WEB_TYPE || object.trashed_at !== '') continue;
    if (asString(object.properties['url']) === url) return object;
  }
  return null;
}

/** Title and properties of a new Web link object (the desktop's shape). */
export function newWebLink(url: string, id: string): { title: string; properties: JsonObject } {
  const host = bareHost(url);
  return {
    title: host || url,
    properties: {
      url,
      site_name: host,
      reviewed: false,
      blocks: [bookmarkBlock(url, id)],
    },
  };
}

/** A `bookmark` block for `url`, linked to its Web link object. */
export function bookmarkBlock(url: string, objectId: string): Block {
  const host = bareHost(url);
  return { id: freshId(), type: 'bookmark', url, title: host || url, domain: host, object_id: objectId } as Block;
}

/** An `embed` block of an object in one of the view modes (`spec/text.md`). */
export type EmbedViewMode = 'link' | 'compact' | 'wide' | 'full';

export function embedBlock(objectId: string, viewMode: EmbedViewMode = 'link'): Block {
  return { id: freshId(), type: 'embed', object_id: objectId, view_mode: viewMode } as Block;
}

/**
 * Puts a card where a URL was pasted: the block keeps `runs` (its text without the URL); when
 * that leaves it empty the card takes its place, otherwise the card goes right below it.
 */
export function placeCard(blocks: readonly Block[], index: number, runs: Run[], card: Block): BlocksResult {
  const block = blocks[index];
  if (!block) return { blocks: [...blocks] };
  const placed = withLevel(card, levelOf(block));
  const next = [...blocks];
  if (displayTextOf(runs).trim() === '') {
    next[index] = placed;
  } else {
    next[index] = { ...block, runs } as Block;
    next.splice(index + 1, 0, placed);
  }
  return { blocks: renumber(next) };
}

/** What a Web link card shows, from its object when there is one and the block otherwise. */
export interface WebCard {
  url: string;
  title: string;
  description: string;
  host: string;
  path: string;
  /** Asset id of the cover the object carries (`properties.cover.asset_id`), or `''`. */
  coverAsset: string;
}

export function webCard(block: Block | null, object: WireObject | null): WebCard {
  const props = object?.properties ?? {};
  const url = asString(props['url']) || asString(block?.['url']);
  const host = bareHost(url);
  const cover = props['cover'];
  const coverAsset = isJsonObject(cover) ? asString(cover['asset_id']) : '';
  return {
    url,
    title: object?.title || asString(block?.['title']) || host || url,
    description: asString(props['description']) || asString(block?.['description']),
    host: asString(block?.['domain']) || host,
    path: pathOf(url),
    coverAsset: coverAsset.startsWith('cover_') ? '' : coverAsset,
  };
}
