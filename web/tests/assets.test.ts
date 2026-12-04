// Reading an encrypted cover the way a desktop uploaded it (spec/sync.md §Assets): chunk n of
// blind("media_<asset>") opens with the assets subkey and the AAD "assets/<wire>/chunk/<n>".

import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sealEnvelope } from '../src/core/crypto/envelope';
import { wireId } from '../src/core/crypto/wireid';
import { VaultDb } from '../src/core/storage/vaultdb';
import { openVault, vaultIdOf } from '../src/core/vault';
import { assetUrl, forgetAssets, uploadImageBytes, uploadPendingAssets } from '../src/state/assets';
import { saveSyncSettings } from '../src/state/sync';
import { Workspace } from '../src/state/workspace';

let dbCount = 0;

async function workspace() {
  const session = await openVault(new Uint8Array(32).map((_, i) => (i * 29 + 7) % 256));
  const db = await VaultDb.open(`${vaultIdOf(session)}-assets-${(dbCount += 1)}`);
  const ws = await Workspace.open({ session, db, deviceId: 'dev_assets', now: () => 1_790_000_000_000 });
  return { ws, session };
}

afterEach(() => {
  forgetAssets();
  vi.unstubAllGlobals();
});

describe('assetUrl', () => {
  it('downloads every chunk, opens it and hands back a blob URL of the image', async () => {
    const { ws, session } = await workspace();
    const assetId = 'a1b2c3d4e5f6a7b8c9d0';
    const plain = [new Uint8Array([1, 2, 3, 4]), new Uint8Array([5, 6])];
    const wire = await wireId(session.keys.ids, `media_${assetId}`);
    const sealed = plain.map((bytes, index) =>
      sealEnvelope(session.keys.assets, session.epoch, 'assets', wire, bytes, { chunkIndex: index }),
    );
    await ws.create({
      id: `media_${assetId}`,
      typeId: 'image',
      properties: { asset_id: assetId, mime: 'image/webp', chunks: 2, total_plain_size: 6 },
    });
    await saveSyncSettings(ws, { url: 'https://sync.test', token: 'tok' });
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      const index = Number(url.split('/').pop());
      return new Response(sealed[index] as BodyInit, { status: 200 });
    });

    const url = await assetUrl(ws, assetId);
    expect(url).toMatch(/^blob:/);
    expect(asked).toEqual([
      `https://sync.test/v1/assets/${wire}/chunk/0`,
      `https://sync.test/v1/assets/${wire}/chunk/1`,
    ]);
    const bytes = new Uint8Array(await (await fetchBlob(url as string)).arrayBuffer());
    expect([...bytes]).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('gives null without a media object or without a server', async () => {
    const { ws } = await workspace();
    expect(await assetUrl(ws, 'missing')).toBeNull();
    await ws.create({ id: 'media_x', typeId: 'image', properties: { mime: 'image/png', chunks: 1 } });
    expect(await assetUrl(ws, 'x')).toBeNull();
  });
});

describe('media kept on this device', () => {
  it('an image pasted without a server still opens after the tab forgets it (reload, lock)', async () => {
    const { ws } = await workspace();
    const assetId = await uploadImageBytes(ws, new Uint8Array([9, 8, 7]), 'image/png', 'a.png');
    forgetAssets();
    const url = await assetUrl(ws, assetId);
    expect(url).toMatch(/^blob:/);
    expect([...new Uint8Array(await (await fetchBlob(url as string)).arrayBuffer())]).toEqual([9, 8, 7]);
  });

  it('keeps only envelopes: the plain bytes are not in the stored chunk', async () => {
    const { ws, session } = await workspace();
    const plain = new TextEncoder().encode('PLAINTEXT-MARKER');
    const assetId = await uploadImageBytes(ws, plain, 'image/png');
    const wire = await wireId(session.keys.ids, `media_${assetId}`);
    const [chunk] = await ws.db.assetChunks(wire);
    expect(new TextDecoder('latin1').decode(chunk!.blob)).not.toContain('PLAINTEXT-MARKER');
  });

  it('a failed upload is not an error, and the chunks go up once the server answers', async () => {
    const { ws, session } = await workspace();
    await saveSyncSettings(ws, { url: 'https://sync.test', token: 'tok' });
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline');
    });
    const assetId = await uploadImageBytes(ws, new Uint8Array([1, 2]), 'image/png');
    expect(await ws.db.pendingAssetChunks()).toHaveLength(1);

    const put: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      put.push(`${init?.method} ${url}`);
      return new Response('{"offset":0}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    await uploadPendingAssets(ws);
    const wire = await wireId(session.keys.ids, `media_${assetId}`);
    expect(put).toEqual([`PUT https://sync.test/v1/assets/${wire}/upload`]);
    expect(await ws.db.pendingAssetChunks()).toHaveLength(0);
  });
});

/** The blob behind an object URL (Node keeps them in its own registry). */
async function fetchBlob(url: string): Promise<Blob> {
  const { resolveObjectURL } = await import('node:buffer');
  const blob = resolveObjectURL(url);
  if (!blob) throw new Error('no blob');
  return blob as unknown as Blob;
}
