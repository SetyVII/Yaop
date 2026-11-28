// Encrypted media in the browser (spec/sync.md §Assets), read side only: enough to show the
// cover of a Web link card or an image.
//
//   media_<asset> object (synced as asset_meta)  → mime, chunks
//   wire_id = blind("media_<asset>")             → GET /v1/assets/<wire_id>/chunk/<n>
//   each chunk is its own envelope, domain "assets", AAD "assets/<wire_id>/chunk/<n>"
//
// The plaintext only ever lives in a `blob:` URL of this tab (CSP `img-src blob:`), never in
// IndexedDB; `forgetAssets` revokes them when the vault locks.

import { openEnvelope, sealEnvelope } from '../core/crypto/envelope';
import { wireId } from '../core/crypto/wireid';
import { asNumber, asString, isJsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { SyncClient } from '../core/sync/client';
import { loadSyncSettings } from './sync';
import type { Workspace } from './workspace';

/** Covers larger than this are not fetched for a card (the desktop keeps them at ~100 KB). */
const MAX_CARD_BYTES = 12 * 1024 * 1024;
const CHUNK_BYTES = 4 * 1024 * 1024;
const MAX_CONCURRENT = 4;

const urls = new Map<string, Promise<string | null>>();
let activeLoads = 0;
const loadQueue: Array<() => void> = [];

function withSlot<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      activeLoads += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeLoads -= 1;
          const next = loadQueue.shift();
          if (next) next();
        });
    };
    if (activeLoads < MAX_CONCURRENT) run();
    else loadQueue.push(run);
  });
}

export function mediaIdOf(assetId: string): string {
  return assetId.startsWith('media_') ? assetId : `media_${assetId}`;
}

/** Extracts the image asset id of an `image` or `web` object, or `''` if none. */
export function assetIdOfObject(object: WireObject): string {
  const direct = asString(object.properties['asset_id']);
  if (direct !== '') return direct;
  const cover = object.properties['cover'];
  if (isJsonObject(cover)) {
    const coverAsset = asString(cover['asset_id']);
    if (coverAsset !== '') return coverAsset;
  } else if (typeof cover === 'string' && cover !== '' && !cover.startsWith('http')) {
    return cover;
  }
  if (object.type_id === 'image' && object.id.startsWith('media_')) {
    return object.id.slice('media_'.length);
  }
  return '';
}

/**
 * A `blob:` URL with the decrypted bytes of `assetId`, or `null` when this device has no server,
 * the media object has not arrived yet, or the bytes do not open. Cached per tab.
 */
export function assetUrl(ws: Workspace, assetId: string): Promise<string | null> {
  if (assetId === '') return Promise.resolve(null);
  const cached = urls.get(assetId);
  if (cached) return cached;
  const loading = withSlot(() => load(ws, assetId)).catch(() => null);
  urls.set(assetId, loading);
  // A failure is not cached forever: the media object or the server may come later.
  void loading.then((url) => {
    if (url === null) urls.delete(assetId);
  });
  return loading;
}

/** Revokes every decrypted URL (lock, logout). */
export function forgetAssets(): void {
  for (const pending of urls.values()) {
    void pending.then((url) => {
      if (url) URL.revokeObjectURL(url);
    });
  }
  urls.clear();
}

/**
 * Encrypts a local image file into 4 MiB E2EE chunks, uploads them to the sync server (when
 * configured), creates the `media_<assetId>` Image object, and caches a local blob URL for
 * instant rendering.
 */
export async function uploadImageAsset(ws: Workspace, file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_CARD_BYTES) {
    throw new Error('image empty or exceeds size limit');
  }
  const idBytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(idBytes);
  let assetId = '';
  for (const b of idBytes) assetId += b.toString(16).padStart(2, '0');
  const mediaId = mediaIdOf(assetId);
  const chunks = Math.max(1, Math.ceil(bytes.length / CHUNK_BYTES));
  const mime = file.type && file.type.startsWith('image/') ? file.type : 'image/webp';

  const settings = await loadSyncSettings(ws);
  if (settings.url !== '' && settings.token !== '') {
    const client = new SyncClient({ baseUrl: settings.url, token: settings.token });
    const wire = await wireId(ws.session.keys.ids, mediaId);
    for (let index = 0; index < chunks; index += 1) {
      const slice = bytes.subarray(index * CHUNK_BYTES, Math.min(bytes.length, (index + 1) * CHUNK_BYTES));
      const sealed = sealEnvelope(ws.session.keys.assets, ws.session.epoch, 'assets', wire, slice, {
        chunkIndex: index,
      });
      await client.uploadChunk(wire, sealed, index, chunks);
    }
  }

  await ws.create({
    id: mediaId,
    typeId: 'image',
    title: file.name || assetId,
    properties: {
      asset_id: assetId,
      mime,
      file_name: file.name || `${assetId}.webp`,
      chunks,
      total_plain_size: bytes.length,
    },
  });

  const localUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
  urls.set(assetId, Promise.resolve(localUrl));
  return assetId;
}

async function load(ws: Workspace, assetId: string): Promise<string | null> {
  const mediaId = mediaIdOf(assetId);
  const media = ws.get(mediaId);
  if (!media) return null;
  const chunks = Math.trunc(asNumber(media.properties['chunks']) ?? 1);
  const size = asNumber(media.properties['total_plain_size']) ?? asNumber(media.properties['size']) ?? 0;
  if (chunks < 1 || size > MAX_CARD_BYTES) return null;
  const settings = await loadSyncSettings(ws);
  if (settings.url === '' || settings.token === '') return null;
  const client = new SyncClient({ baseUrl: settings.url, token: settings.token });
  const wire = await wireId(ws.session.keys.ids, mediaId);
  const parts: Uint8Array[] = [];
  for (let index = 0; index < chunks; index += 1) {
    const sealed = await client.chunk(wire, index);
    const opened = openEnvelope(ws.session.keys.assets, sealed, 'assets', wire, { chunkIndex: index });
    parts.push(opened.payload);
  }
  const rawMime = asString(media.properties['mime']);
  const mime = rawMime !== '' ? rawMime : media.type_id === 'image' ? 'image/webp' : 'application/octet-stream';
  if (!mime.startsWith('image/')) return null;
  return URL.createObjectURL(new Blob(parts as BlobPart[], { type: mime }));
}
