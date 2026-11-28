// Reading an encrypted cover the way a desktop uploaded it (spec/sync.md §Assets): chunk n of
// blind("media_<asset>") opens with the assets subkey and the AAD "assets/<wire>/chunk/<n>".

import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sealEnvelope } from '../src/core/crypto/envelope';
import { wireId } from '../src/core/crypto/wireid';
import { VaultDb } from '../src/core/storage/vaultdb';
import { openVault, vaultIdOf } from '../src/core/vault';
import { assetUrl, forgetAssets } from '../src/state/assets';
import { saveSyncSettings } from '../src/state/sync';
import { Workspace } from '../src/state/workspace';

async function workspace() {
  const session = await openVault(new Uint8Array(32).map((_, i) => (i * 29 + 7) % 256));
  const db = await VaultDb.open(`${vaultIdOf(session)}-assets`);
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

/** The blob behind an object URL (Node keeps them in its own registry). */
async function fetchBlob(url: string): Promise<Blob> {
  const { resolveObjectURL } = await import('node:buffer');
  const blob = resolveObjectURL(url);
  if (!blob) throw new Error('no blob');
  return blob as unknown as Blob;
}
