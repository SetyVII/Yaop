// The OG refresh never writes a guess: a server fallback, an HTTP error or a generic title
// (a "YouTube Video" placeholder, the host, a consent wall) leaves the Web link as it was.

import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VaultDb } from '../src/core/storage/vaultdb';
import { openVault, vaultIdOf } from '../src/core/vault';
import { Workspace } from '../src/state/workspace';
import { saveSyncSettings } from '../src/state/sync';
import { enrichWebLink, isGenericPreviewTitle, resetLinkPreviewState } from '../src/state/linkpreview';

const URL_LIVE = 'https://www.youtube.com/live/e3giVLN3Yb4';
let counter = 0;

async function workspace() {
  counter += 1;
  const key = new Uint8Array(32).map((_, i) => (i * 7 + counter * 29 + 1) % 256);
  const session = await openVault(key);
  const db = await VaultDb.open(vaultIdOf(session));
  const ws = await Workspace.open({ session, db, deviceId: 'dev_og', now: () => 1_790_000_000_000 });
  await saveSyncSettings(ws, { url: 'https://sync.test', token: 'tok' });
  const link = await ws.create({ typeId: 'web', title: 'Mi directo', properties: { url: URL_LIVE } });
  return { ws, link };
}

function reply(status: number, body: unknown) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetLinkPreviewState();
});

describe('isGenericPreviewTitle', () => {
  it('flags placeholders, hosts, site names and consent walls', () => {
    expect(isGenericPreviewTitle('YouTube Video', URL_LIVE)).toBe(true);
    expect(isGenericPreviewTitle('- YouTube', URL_LIVE)).toBe(true);
    expect(isGenericPreviewTitle('youtube.com', URL_LIVE)).toBe(true);
    expect(isGenericPreviewTitle('Example', 'https://example.com/a', 'Example')).toBe(true);
    expect(isGenericPreviewTitle('Before you continue to YouTube', URL_LIVE)).toBe(true);
    expect(isGenericPreviewTitle('Cómo funciona BGP en vivo', URL_LIVE)).toBe(false);
  });
});

describe('enrichWebLink', () => {
  it('leaves the object untouched on a server fallback', async () => {
    const { ws, link } = await workspace();
    reply(200, { url: URL_LIVE, title: 'YouTube Video', site_name: 'YouTube', category: 'video', fallback: true });
    const outcome = await enrichWebLink(ws, link.id, URL_LIVE, { force: true });
    expect(outcome).toEqual({ status: 'fallback' });
    const after = ws.get(link.id)!;
    expect(after.title).toBe('Mi directo');
    expect(after.properties['category']).toBeUndefined();
    ws.lock();
  });

  it('treats a generic reply from an older server as a fallback', async () => {
    const { ws, link } = await workspace();
    reply(200, { url: URL_LIVE, title: 'YouTube Video', image_url: 'https://i.ytimg.com/x.jpg' });
    expect(await enrichWebLink(ws, link.id, URL_LIVE, { force: true })).toEqual({ status: 'fallback' });
    expect(ws.get(link.id)!.title).toBe('Mi directo');
    ws.lock();
  });

  it('reports an HTTP error without writing', async () => {
    const { ws, link } = await workspace();
    reply(502, {});
    expect(await enrichWebLink(ws, link.id, URL_LIVE, { force: true })).toEqual({ status: 'http_error', code: 502 });
    expect(ws.get(link.id)!.title).toBe('Mi directo');
    ws.lock();
  });

  it('applies a real preview and says what changed', async () => {
    const { ws, link } = await workspace();
    reply(200, { url: URL_LIVE, title: 'BGP en directo', description: 'Canal de redes', site_name: 'YouTube' });
    const outcome = await enrichWebLink(ws, link.id, URL_LIVE, { force: true });
    expect(outcome).toEqual({ status: 'updated', title: true, description: true, cover: false });
    expect(ws.get(link.id)!.title).toBe('BGP en directo');
    ws.lock();
  });
});
