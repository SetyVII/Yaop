// Client for the stateless server-side OpenGraph + platform-aware link preview endpoint
// (`POST /v1/link-preview`), matching Desktop & Android link enrichment.
//
// The server fetches the page & optional cover image bytes without persisting anything; YAOP Web
// encrypts the cover image locally with the vault key (`uploadImageAsset`) and patches the
// Weblink object so Desktop, Android and Web all see the same title, description, category and
// encrypted cover.

import { asString, isJsonObject, type JsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { normalizeWebUrl } from '../editor/paste';
import { bareHost, findWebLink, newWebLink, WEB_TYPE } from '../editor/weblink';
import { uploadImageAsset } from './assets';
import { loadSyncSettings } from './sync';
import { newId, type Workspace } from './workspace';

export interface LinkPreviewResult {
  url: string;
  title: string;
  description: string;
  image_url: string;
  site_name: string;
  favicon_url: string;
  og_type: string;
  media_type: string;
  category: string;
  topics: string[];
  has_video: boolean;
  /** The server read nothing from the page and every field is a guess (host, "YouTube Video"). */
  fallback: boolean;
  image_base64?: string;
  image_mime?: string;
}

const inFlight = new Map<string, Promise<EnrichOutcome>>();
const autoAttempted = new Set<string>();

export function resetLinkPreviewState(): void {
  inFlight.clear();
  autoAttempted.clear();
}

function isPlaceholderTitle(current: string, url: string): boolean {
  const clean = current.trim().toLowerCase();
  if (clean === '') return true;
  const host = bareHost(url).toLowerCase();
  return clean === host || clean === `www.${host}` || clean === url.trim().toLowerCase();
}

function hasCoverAsset(object: WireObject): boolean {
  const cover = object.properties['cover'];
  if (isJsonObject(cover)) {
    const id = asString(cover['asset_id']);
    return id !== '' && !id.startsWith('cover_');
  }
  return typeof cover === 'string' && cover !== '' && !cover.startsWith('http');
}

/** True when a Weblink object still has only its placeholder host and no OG metadata/cover yet. */
export function shouldAutoEnrichWebLink(object: WireObject | undefined): boolean {
  if (!object || object.type_id !== WEB_TYPE || object.trashed_at !== '') return false;
  if (autoAttempted.has(object.id)) return false;
  const url = asString(object.properties['url']).trim();
  if (!/^https?:\/\//i.test(url)) return false;
  if (hasCoverAsset(object)) return false;
  if (asString(object.properties['description']).trim() !== '') return false;
  return isPlaceholderTitle(object.title, url);
}

/** What one preview request did, so the OG button can say it instead of failing silently. */
export type EnrichOutcome =
  | { status: 'updated'; title: boolean; description: boolean; cover: boolean }
  | { status: 'unchanged' }
  | { status: 'fallback' }
  | { status: 'no_server' }
  | { status: 'http_error'; code: number }
  | { status: 'network_error' }
  | { status: 'skipped' };

export type FetchPreview =
  | { ok: true; preview: LinkPreviewResult }
  | { ok: false; outcome: Exclude<EnrichOutcome, { status: 'updated' | 'unchanged' }> };

/** Titles a server or a consent wall hands out when it could not read the real one. */
const GENERIC_TITLES = new Set([
  'youtube',
  'youtube video',
  'youtube short',
  'x',
  'twitter',
  'instagram',
  'facebook',
  'tiktok',
  'reddit',
  'vimeo',
  'twitch',
  'untitled',
  'home',
]);

/**
 * True when `title` says nothing about the page: empty, the host, the URL, the site name or a
 * platform placeholder. Such a title never replaces the one the object has.
 */
export function isGenericPreviewTitle(title: string, url: string, siteName = ''): boolean {
  const clean = title.trim().toLowerCase().replace(/\s+/g, ' ');
  if (isPlaceholderTitle(clean, url)) return true;
  if (siteName.trim() !== '' && clean === siteName.trim().toLowerCase()) return true;
  if (GENERIC_TITLES.has(clean.replace(/^[-–|·\s]+|[-–|·\s]+$/g, ''))) return true;
  return /^(before you continue|antes de ir a|bevor sie zu|avant d'accéder)/.test(clean);
}

function localOriginPreviewEndpoint(): string | null {
  if (typeof window === 'undefined') return null;
  const host = window.location.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') {
    return `${window.location.origin.replace(/\/+$/, '')}/v1/link-preview`;
  }
  return null;
}

export async function fetchLinkPreview(
  ws: Workspace,
  url: string,
  includeImage = true,
): Promise<FetchPreview> {
  const settings = await loadSyncSettings(ws);
  let endpoint = '';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let localFallback = false;
  if (settings.url !== '' && settings.token !== '') {
    endpoint = `${settings.url.replace(/\/+$/, '')}/v1/link-preview`;
    headers['Authorization'] = `Bearer ${settings.token}`;
  } else {
    const local = localOriginPreviewEndpoint();
    if (!local) return { ok: false, outcome: { status: 'no_server' } };
    endpoint = local;
    localFallback = true;
  }
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ url, include_image: includeImage }),
    });
  } catch {
    return { ok: false, outcome: { status: localFallback ? 'no_server' : 'network_error' } };
  }
  if (!res.ok) {
    if (localFallback && (res.status === 401 || res.status === 404 || res.status === 405)) {
      return { ok: false, outcome: { status: 'no_server' } };
    }
    return { ok: false, outcome: { status: 'http_error', code: res.status } };
  }
  let data: Partial<LinkPreviewResult>;
  try {
    data = (await res.json()) as Partial<LinkPreviewResult>;
  } catch {
    return { ok: false, outcome: { status: 'network_error' } };
  }
  if (!data || typeof data !== 'object') return { ok: false, outcome: { status: 'network_error' } };
  const preview: LinkPreviewResult = {
    url: typeof data.url === 'string' ? data.url : url,
    title: typeof data.title === 'string' ? data.title : '',
    description: typeof data.description === 'string' ? data.description : '',
    image_url: typeof data.image_url === 'string' ? data.image_url : '',
    site_name: typeof data.site_name === 'string' ? data.site_name : '',
    favicon_url: typeof data.favicon_url === 'string' ? data.favicon_url : '',
    og_type: typeof data.og_type === 'string' ? data.og_type : '',
    media_type: typeof data.media_type === 'string' ? data.media_type : 'generic',
    category: typeof data.category === 'string' ? data.category : '',
    topics: Array.isArray(data.topics) ? data.topics.filter((x): x is string => typeof x === 'string') : [],
    has_video: Boolean(data.has_video),
    fallback: data.fallback === true,
    image_base64: typeof data.image_base64 === 'string' ? data.image_base64 : undefined,
    image_mime: typeof data.image_mime === 'string' ? data.image_mime : undefined,
  };
  // A server that only guessed (or a reply with nothing real in it) must not touch the object.
  const nothingReal =
    isGenericPreviewTitle(preview.title, url, preview.site_name) &&
    preview.description.trim() === '' &&
    !preview.image_base64;
  if (preview.fallback || nothingReal) return { ok: false, outcome: { status: 'fallback' } };
  return { ok: true, preview };
}

function base64ToFile(b64: string, mime: string, name: string): File | null {
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], name, { type: mime });
  } catch {
    return null;
  }
}

/**
 * Fetches OpenGraph / platform-specific metadata + optional cover image for `objectId` and patches
 * the Weblink object in `ws`. Deduplicated per objectId. Nothing is written unless the server read
 * the page: a failure or a guessed reply (`fallback`, a generic title) leaves the object as it is.
 */
export function enrichWebLink(
  ws: Workspace,
  objectId: string,
  rawUrl: string,
  opts?: { force?: boolean },
): Promise<EnrichOutcome> {
  const url = rawUrl.trim();
  if (!/^https?:\/\//i.test(url)) return Promise.resolve({ status: 'skipped' });
  const existing = inFlight.get(objectId);
  if (existing) return existing;

  autoAttempted.add(objectId);
  const force = Boolean(opts?.force);

  const task = (async (): Promise<EnrichOutcome> => {
    try {
      const current = ws.get(objectId);
      if (!current || current.type_id !== WEB_TYPE) return { status: 'skipped' };
      const needCover = force || !hasCoverAsset(current);
      const fetched = await fetchLinkPreview(ws, url, needCover);
      if (!fetched.ok) return fetched.outcome;
      const preview = fetched.preview;

      let coverAssetId = '';
      if (needCover && preview.image_base64 && preview.image_mime) {
        const ext = preview.image_mime.includes('png')
          ? 'png'
          : preview.image_mime.includes('webp')
            ? 'webp'
            : 'jpg';
        const file = base64ToFile(preview.image_base64, preview.image_mime, `cover.${ext}`);
        if (file) {
          try {
            coverAssetId = await uploadImageAsset(ws, file);
          } catch {
            // Keep metadata even if image upload fails.
          }
        }
      }

      const resolvedTitle = isGenericPreviewTitle(preview.title, url, preview.site_name) ? '' : preview.title.trim();
      const description = preview.description.trim();
      const changed = { title: false, description: false, cover: coverAssetId !== '' };
      const before = JSON.stringify([current.title, current.properties]);
      await ws.patch(objectId, (draft) => {
        const properties: JsonObject = { ...draft.properties };
        if (resolvedTitle !== '' && resolvedTitle !== draft.title && (force || isPlaceholderTitle(draft.title, url))) {
          draft.title = resolvedTitle;
          changed.title = true;
        }
        if (
          description !== '' &&
          description !== asString(properties['description']).trim() &&
          (force || asString(properties['description']).trim() === '')
        ) {
          properties['description'] = description;
          changed.description = true;
        }
        if (preview.image_url !== '') {
          properties['thumbnail_url'] = preview.image_url;
        }
        if (preview.favicon_url !== '') {
          properties['favicon_url'] = preview.favicon_url;
        }
        if (
          preview.site_name.trim() !== '' &&
          (force || isPlaceholderTitle(asString(properties['site_name']), url))
        ) {
          properties['site_name'] = preview.site_name.trim();
        }
        if (preview.category !== '' && (force || asString(properties['category']) === '')) {
          properties['category'] = preview.category;
        }
        if (
          preview.topics.length > 0 &&
          (!Array.isArray(properties['topics']) || properties['topics'].length === 0)
        ) {
          properties['topics'] = preview.topics;
        }
        if (coverAssetId !== '') {
          properties['cover'] = { asset_id: coverAssetId, source: 'asset' };
        }
        if (Array.isArray(properties['blocks'])) {
          properties['blocks'] = properties['blocks'].map((rawBlock) => {
            if (!isJsonObject(rawBlock) || rawBlock['type'] !== 'bookmark') return rawBlock;
            const next: JsonObject = { ...rawBlock };
            if (resolvedTitle !== '') next['title'] = resolvedTitle;
            if (description !== '') next['description'] = description;
            if (preview.image_url !== '') next['thumbnail_url'] = preview.image_url;
            if (preview.favicon_url !== '') next['favicon_url'] = preview.favicon_url;
            return next;
          });
        }
        draft.properties = properties;
      });
      const after = ws.get(objectId);
      if (!after || JSON.stringify([after.title, after.properties]) === before) return { status: 'unchanged' };
      return { status: 'updated', ...changed };
    } catch {
      return { status: 'network_error' };
    } finally {
      inFlight.delete(objectId);
    }
  })();

  inFlight.set(objectId, task);
  return task;
}

/**
 * Ensures an active Web link object exists for `rawUrl` (normalizing and deduplicating by URL),
 * and starts asynchronous OpenGraph + cover enrichment.
 */
export async function ensureAndEnrichWebLink(ws: Workspace, rawUrl: string): Promise<WireObject> {
  const url = normalizeWebUrl(rawUrl);
  if (!url) throw new Error('invalid web url');
  const existing = findWebLink(ws.all(), url);
  if (existing) {
    if (shouldAutoEnrichWebLink(existing)) void enrichWebLink(ws, existing.id, url);
    return existing;
  }
  const id = newId(WEB_TYPE);
  const { title, properties } = newWebLink(url, id);
  const created = await ws.create({ id, typeId: WEB_TYPE, title, properties });
  void enrichWebLink(ws, created.id, url);
  return created;
}
