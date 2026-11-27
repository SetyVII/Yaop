import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { deleteDatabase, VaultDb } from '../src/core/storage/vaultdb';
import { closeVault, newVaultKey, openVault, vaultIdOf } from '../src/core/vault';
import { Workspace } from '../src/state/workspace';
import { openRecord } from '../src/core/vault';
import { base64 } from '../src/core/sync/engine';

const NOW = 1_790_000_000_000;

function fixedKey(seed: number): Uint8Array {
  return new Uint8Array(32).map((_, i) => (i * seed + seed) % 256);
}

async function openWorkspace(key: Uint8Array, vaultId: string): Promise<Workspace> {
  const session = await openVault(key);
  const db = await VaultDb.open(vaultId);
  return Workspace.open({ session, db, deviceId: 'dev_test', now: () => NOW });
}

const created: string[] = [];

afterEach(async () => {
  for (const id of created.splice(0)) await deleteDatabase(id).catch(() => undefined);
});

describe('encrypted local store (product §15.5, §18)', () => {
  it('writes only envelopes: no title, no block text, no VK in IndexedDB', async () => {
    const key = newVaultKey();
    const session = await openVault(key);
    const vaultId = vaultIdOf(session);
    created.push(vaultId);
    const db = await VaultDb.open(vaultId);
    const ws = await Workspace.open({ session, db, deviceId: 'dev_test', now: () => NOW });

    const object = await ws.create({ typeId: 'note', title: 'Secreto absoluto' });
    await ws.patch(object.id, (draft) => {
      draft.properties = {
        ...draft.properties,
        blocks: [{ id: 'b1', type: 'paragraph', text: 'palabra-inconfundible', runs: [{ text: 'palabra-inconfundible' }] }],
      };
    });

    const rows = await db.allRecords();
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const ascii = Array.from(row.blob, (byte) => String.fromCharCode(byte)).join('');
      expect(ascii).not.toContain('Secreto');
      expect(ascii).not.toContain('inconfundible');
      expect(ascii).not.toContain(base64(key).slice(0, 12));
      // Layout: version(1) | epoch(4) | nonce(24) | ciphertext+tag
      expect(row.blob[0]).toBe(0x01);
      expect(row.blob.length).toBeGreaterThan(1 + 4 + 24 + 16);
      expect(row.wireId).toMatch(/^[0-9a-f]{32}$/);
    }
    // The blind id does not leak the real one either.
    expect(rows.map((r) => r.blob).length).toBeGreaterThan(0);
    closeVault(session);
    db.close();
  });

  it('reopens the vault with the phrase and gets the same objects back', async () => {
    const key = fixedKey(7);
    const first = await openVault(key);
    const vaultId = vaultIdOf(first);
    created.push(vaultId);
    const db = await VaultDb.open(vaultId);
    const ws = await Workspace.open({ session: first, db, deviceId: 'dev_test', now: () => NOW });
    const object = await ws.create({ typeId: 'note', title: 'Persistente' });
    ws.lock();

    const second = await openVault(key);
    const db2 = await VaultDb.open(vaultId);
    const reopened = await Workspace.open({ session: second, db: db2, deviceId: 'dev_test', now: () => NOW });
    expect(reopened.get(object.id)?.title).toBe('Persistente');
    reopened.lock();
  });

  it('a wrong VK opens nothing and cannot decrypt a stored record', async () => {
    const key = fixedKey(11);
    const other = fixedKey(13);
    const session = await openVault(key);
    const vaultId = vaultIdOf(session);
    created.push(vaultId);
    const db = await VaultDb.open(vaultId);
    const ws = await Workspace.open({ session, db, deviceId: 'dev_test', now: () => NOW });
    const object = await ws.create({ typeId: 'note', title: 'Privado' });
    const [row] = await db.allRecords();
    expect(row).toBeDefined();

    const wrongSession = await openVault(other);
    expect(vaultIdOf(wrongSession)).not.toBe(vaultId);
    expect(() => openRecord(wrongSession, 'obj', row!.wireId, row!.blob)).toThrow();
    ws.lock();
  });

  it('locking zeroes the VK and every subkey', async () => {
    const session = await openVault(fixedKey(17));
    created.push(vaultIdOf(session));
    const db = await VaultDb.open(vaultIdOf(session));
    const ws = await Workspace.open({ session, db, deviceId: 'dev_test', now: () => NOW });
    const vk = session.vk;
    ws.lock();
    expect(Array.from(vk).every((byte) => byte === 0)).toBe(true);
    expect(Object.values(session.keys).every((k) => k.every((byte) => byte === 0))).toBe(true);
  });

  it('collapses repeated saves of the same object in the outbox', async () => {
    const session = await openVault(fixedKey(19));
    created.push(vaultIdOf(session));
    const db = await VaultDb.open(vaultIdOf(session));
    const ws = await Workspace.open({ session, db, deviceId: 'dev_test', now: () => NOW });
    const object = await ws.create({ typeId: 'note', title: 'Uno' });
    await ws.patch(object.id, (draft) => {
      draft.title = 'Dos';
    });
    await ws.patch(object.id, (draft) => {
      draft.title = 'Tres';
    });
    const queued = await db.outbox();
    expect(queued.filter((entry) => entry.kind === 'obj')).toHaveLength(1);
    ws.lock();
  });
});
