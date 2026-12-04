// Encrypted media in the browser (spec/sync.md §Assets).
//
//   media_<asset> object (synced as asset_meta)  → mime, chunks
//   wire_id = blind("media_<asset>")             → GET /v1/assets/<wire_id>/chunk/<n>
//   each chunk is its own envelope, domain "assets", AAD "assets/<wire_id>/chunk/<n>"
//
// IndexedDB keeps only the sealed chunks (the same envelopes the server holds); the plaintext
// only ever lives in a `blob:` URL of this tab (CSP `img-src blob:`), and `forgetAssets` revokes
// them when the vault locks.

import { openEnvelope, sealEnvelope } from '../core/crypto/envelope';
import { wireId } from '../core/crypto/wireid';
import { asNumber, asString, isJsonObject, type JsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { assetChunkKey, type AssetChunk } from '../core/storage/vaultdb';
import { SyncClient } from '../core/sync/client';
import { normalizeWebUrl } from '../editor/paste';
import { loadSyncSettings } from './sync';
import type { Workspace } from './workspace';

/** Covers larger than this are not fetched for a card; audio/PDF originals allow up to 64 MiB. */
const MAX_CARD_BYTES = 12 * 1024 * 1024;
const MAX_MEDIA_BYTES = 64 * 1024 * 1024;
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

/** Extracts the image/cover asset id of an object (never returns an audio/pdf/video asset as cover). */
export function assetIdOfObject(object: WireObject): string {
  const cover = object.properties['cover'];
  if (isJsonObject(cover)) {
    const coverAsset = asString(cover['asset_id']);
    if (coverAsset !== '') return coverAsset;
  } else if (typeof cover === 'string' && cover !== '' && !cover.startsWith('http')) {
    return cover;
  }
  if (object.type_id === 'image') {
    const direct = asString(object.properties['asset_id']);
    if (direct !== '') return direct;
    if (object.id.startsWith('media_')) return object.id.slice('media_'.length);
  }
  return '';
}

/** Extracts the primary media asset id of an `image`, `audio`, `pdf`, or `video` object. */
export function mediaAssetIdOfObject(object: WireObject): string {
  const direct = asString(object.properties['asset_id']);
  if (direct !== '') return direct;
  if (object.id.startsWith('media_')) return object.id.slice('media_'.length);
  return '';
}

/**
 * A `blob:` URL with the decrypted bytes of `assetId`, or `null` when neither this device nor a
 * server has its chunks, the media object has not arrived yet, or the bytes do not open. Cached
 * per tab.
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
 * Encrypts raw image bytes into 4 MiB E2EE chunks, uploads them to the sync server (when
 * configured), creates the `media_<assetId>` Image object, and caches a local blob URL for
 * instant rendering.
 */
export async function uploadImageBytes(
  ws: Workspace,
  bytes: Uint8Array,
  rawMime: string,
  fileName?: string,
  extraProps: JsonObject = {},
): Promise<string> {
  if (bytes.length === 0 || bytes.length > MAX_CARD_BYTES) {
    throw new Error('image empty or exceeds size limit');
  }
  const idBytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(idBytes);
  let assetId = '';
  for (const b of idBytes) assetId += b.toString(16).padStart(2, '0');
  const mediaId = mediaIdOf(assetId);
  const chunks = Math.max(1, Math.ceil(bytes.length / CHUNK_BYTES));
  const mime = rawMime && rawMime.startsWith('image/') ? rawMime : 'image/webp';
  const ext = mime.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'webp';
  const cleanName = (fileName ?? '').trim();

  await storeChunks(ws, mediaId, bytes, chunks);

  await ws.create({
    id: mediaId,
    typeId: 'image',
    title: cleanName || assetId,
    properties: {
      ...extraProps,
      asset_id: assetId,
      mime,
      file_name: cleanName || `${assetId}.${ext}`,
      size: bytes.length,
      chunks,
      chunk_size: CHUNK_BYTES,
      total_plain_size: bytes.length,
    },
  });

  const localUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  urls.set(assetId, Promise.resolve(localUrl));
  return assetId;
}

/**
 * Encrypts a local image file into 4 MiB E2EE chunks, uploads them to the sync server (when
 * configured), creates the `media_<assetId>` Image object, and caches a local blob URL for
 * instant rendering.
 */
export async function uploadImageAsset(ws: Workspace, file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = file.type && file.type.startsWith('image/') ? file.type : 'image/webp';
  return uploadImageBytes(ws, bytes, mime, file.name);
}

/**
 * Downloads an image from an `http(s)://` URL (via `/v1/link-preview` when a server is configured,
 * falling back to direct `fetch`), encrypts it, and creates the `media_<assetId>` Image object.
 */
export async function uploadImageFromUrl(ws: Workspace, rawUrl: string): Promise<string> {
  const url = normalizeWebUrl(rawUrl);
  if (!url) throw new Error('invalid image url');

  const guessName = () => {
    try {
      const seg = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
      return decodeURIComponent(seg) || '';
    } catch {
      return '';
    }
  };

  // 1. Prefer the sync server's SSRF-guarded preview proxy when connected (avoids browser CORS).
  const settings = await loadSyncSettings(ws);
  if (settings.url !== '' && settings.token !== '') {
    try {
      const base = settings.url.replace(/\/+$/, '');
      const resp = await fetch(`${base}/v1/link-preview`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.token}`,
        },
        body: JSON.stringify({ url, include_image: true }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          title?: string;
          image_base64?: string;
          image_mime?: string;
        };
        if (typeof data.image_base64 === 'string' && data.image_base64 !== '') {
          const bytes = decodeBase64Bytes(data.image_base64);
          const mime =
            typeof data.image_mime === 'string' && data.image_mime.startsWith('image/')
              ? data.image_mime
              : 'image/webp';
          const name = (typeof data.title === 'string' && data.title.trim()) || guessName();
          return uploadImageBytes(ws, bytes, mime, name, { source_url: url });
        }
      }
    } catch {
      // Fall through to direct fetch.
    }
  }

  // 2. Fallback: direct fetch (works for CORS-enabled hosts or local vaults without a server).
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`image download failed (${resp.status})`);
  const ct = (resp.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (!ct.startsWith('image/')) {
    throw new Error('url did not return an image');
  }
  const bytes = new Uint8Array(await resp.arrayBuffer());
  return uploadImageBytes(ws, bytes, ct, guessName(), { source_url: url });
}

/**
 * Encrypts a local audio or PDF file into E2EE chunks, uploads them when configured, and creates
 * the canonical `media_<assetId>` object.
 */
export async function uploadBinaryAsset(
  ws: Workspace,
  file: File,
  typeId: 'audio' | 'pdf',
  options: { title?: string; properties?: JsonObject } = {},
): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length === 0) throw new Error('file empty');
  const idBytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(idBytes);
  let assetId = '';
  for (const b of idBytes) assetId += b.toString(16).padStart(2, '0');
  const mediaId = mediaIdOf(assetId);
  const chunks = Math.max(1, Math.ceil(bytes.length / CHUNK_BYTES));
  const mime = file.type || (typeId === 'pdf' ? 'application/pdf' : 'audio/mpeg');

  await storeChunks(ws, mediaId, bytes, chunks);

  await ws.create({
    id: mediaId,
    typeId,
    title: options.title || file.name || assetId,
    properties: {
      ...(options.properties ?? {}),
      asset_id: assetId,
      mime,
      file_name: file.name || `${assetId}.${typeId === 'pdf' ? 'pdf' : 'mp3'}`,
      size: bytes.length,
      chunks,
      chunk_size: CHUNK_BYTES,
      total_plain_size: bytes.length,
    },
  });

  // This tab can play or open it right away, with or without a server.
  urls.set(assetId, Promise.resolve(URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }))));
  return assetId;
}

/**
 * Seals every chunk, keeps the envelopes in IndexedDB (so the asset survives a reload with or
 * without a server) and uploads them when a server is configured. A failed upload is not an
 * error: the chunks stay pending and `uploadPendingAssets` retries them on the next sync.
 */
async function storeChunks(ws: Workspace, mediaId: string, bytes: Uint8Array, chunks: number): Promise<void> {
  const wire = await wireId(ws.session.keys.ids, mediaId);
  const rows: AssetChunk[] = [];
  for (let index = 0; index < chunks; index += 1) {
    const slice = bytes.subarray(index * CHUNK_BYTES, Math.min(bytes.length, (index + 1) * CHUNK_BYTES));
    const blob = sealEnvelope(ws.session.keys.assets, ws.session.epoch, 'assets', wire, slice, { chunkIndex: index });
    rows.push({ key: assetChunkKey(wire, index), wireId: wire, index, total: chunks, blob, uploaded: false });
  }
  await ws.db.putAssetChunks(rows);
  await uploadPendingAssets(ws).catch(() => undefined);
}

/** Uploads the chunks sealed on this device that the server does not have yet. */
export async function uploadPendingAssets(ws: Workspace): Promise<void> {
  const settings = await loadSyncSettings(ws);
  if (settings.url === '' || settings.token === '') return;
  const pending = await ws.db.pendingAssetChunks();
  if (pending.length === 0) return;
  const client = new SyncClient({ baseUrl: settings.url, token: settings.token });
  pending.sort((a, b) => (a.wireId === b.wireId ? a.index - b.index : a.wireId < b.wireId ? -1 : 1));
  for (const chunk of pending) {
    await client.uploadChunk(chunk.wireId, chunk.blob, chunk.index, chunk.total);
    await ws.db.putAssetChunks([{ ...chunk, uploaded: true }]);
  }
}

/** The sealed chunks of an asset: from this device when it has them all, else from the server. */
async function sealedChunks(ws: Workspace, wire: string, chunks: number): Promise<Uint8Array[] | null> {
  const local = await ws.db.assetChunks(wire);
  if (local.length === chunks && local.every((chunk, index) => chunk.index === index)) {
    return local.map((chunk) => chunk.blob);
  }
  const settings = await loadSyncSettings(ws);
  if (settings.url === '' || settings.token === '') return null;
  const client = new SyncClient({ baseUrl: settings.url, token: settings.token });
  const out: Uint8Array[] = [];
  for (let index = 0; index < chunks; index += 1) out.push(await client.chunk(wire, index));
  return out;
}

export function decodeBase64Bytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

async function load(ws: Workspace, assetId: string): Promise<string | null> {
  const mediaId = mediaIdOf(assetId);
  const media = ws.get(mediaId);
  if (!media) return null;
  const chunks = Math.trunc(asNumber(media.properties['chunks']) ?? 1);
  const size = asNumber(media.properties['total_plain_size']) ?? asNumber(media.properties['size']) ?? 0;
  const limit = media.type_id === 'image' ? MAX_CARD_BYTES : MAX_MEDIA_BYTES;
  if (chunks < 1 || size > limit) return null;
  const wire = await wireId(ws.session.keys.ids, mediaId);
  const sealed = await sealedChunks(ws, wire, chunks);
  if (!sealed) return null;
  const parts = sealed.map(
    (blob, index) => openEnvelope(ws.session.keys.assets, blob, 'assets', wire, { chunkIndex: index }).payload,
  );
  const mime = resolveMediaMime(media);
  if (!mime.startsWith('image/') && !mime.startsWith('audio/') && mime !== 'application/pdf') return null;
  return URL.createObjectURL(new Blob(parts as BlobPart[], { type: mime }));
}

function resolveMediaMime(media: WireObject): string {
  const raw = (asString(media.properties['mime']) || asString(media.properties['mime_type'])).trim().toLowerCase();
  if (raw === 'audio/m4a' || raw === 'audio/x-m4a' || raw === 'audio/aac') return 'audio/mp4';
  if (raw !== '' && raw !== 'application/octet-stream') return raw;
  const name = (asString(media.properties['file_name']) || media.title).toLowerCase();
  if (media.type_id === 'audio') {
    if (name.endsWith('.m4a') || name.endsWith('.mp4') || name.endsWith('.aac')) return 'audio/mp4';
    if (name.endsWith('.ogg') || name.endsWith('.opus')) return 'audio/ogg';
    if (name.endsWith('.wav')) return 'audio/wav';
    if (name.endsWith('.webm')) return 'audio/webm';
    return 'audio/mpeg';
  }
  if (media.type_id === 'pdf') return 'application/pdf';
  if (media.type_id === 'image') return 'image/webp';
  return 'application/octet-stream';
}
