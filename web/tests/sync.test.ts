import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deleteDatabase, VaultDb, type OutboxEntry } from '../src/core/storage/vaultdb';
import { closeVault, openVault, sealRecord, vaultIdOf, type VaultSession } from '../src/core/vault';
import { Workspace } from '../src/state/workspace';
import { saveSyncSettings, syncWorkspace, loadSyncSettings } from '../src/state/sync';
import { collapseOutbox, fromBase64, base64 } from '../src/core/sync/engine';
import { SyncClient, SyncError } from '../src/core/sync/client';
import { sealEnvelope } from '../src/core/crypto/envelope';
import { wireId } from '../src/core/crypto/wireid';

const NOW = 1_790_000_000_000;
const realFetch = globalThis.fetch;

interface StoredOp {
  seq: number;
  op_id: string;
  device_id: string;
  kind: string;
  wire_id: string;
  key_epoch: number;
  blob: string;
  received_at: string;
}

/** The blind server of spec/sync.md, small enough to read: seq, op_id, compaction. */
class FakeServer {
  readonly ops: StoredOp[] = [];
  readonly byId = new Map<string, number>();
  compactFloor = 0;
  vault = 'vault-1';
  bootstrap: { covered_seq: number; seq: number; blob: string } | null = null;
  rateLimitOnce = false;
  headSeq = 0;

  get head(): number {
    return this.ops.length === 0 ? 0 : this.ops[this.ops.length - 1]!.seq;
  }

  fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input), 'http://server.local');
    const method = init?.method ?? 'GET';
    if (this.rateLimitOnce && method === 'POST' && url.pathname === '/v1/sync/pull') {
      this.rateLimitOnce = false;
      return json({ error: { code: 'rate_limited', message: 'slow down', retry_after: 0 } }, 429, {
        'Retry-After': '0',
      });
    }
    if (url.pathname === '/v1/sync/status') {
      return json({
        protocol_version: '1',
        vault: this.vault,
        head_seq: this.head,
        compact_floor: this.compactFloor,
        bootstrap_seq: this.bootstrap?.seq ?? null,
        device_id: 'dev',
      });
    }
    if (url.pathname === '/v1/sync/pull' && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { since_seq: number; limit: number };
      if (body.since_seq < this.compactFloor) {
        return json(
          {
            error: {
              code: 'oplog_compacted',
              message: `sync from seq ${body.since_seq} not available; bootstrap first`,
              compact_floor: this.compactFloor,
              bootstrap: this.bootstrap ? { covered_seq: this.bootstrap.covered_seq, seq: this.bootstrap.seq } : null,
            },
          },
          410,
        );
      }
      const page = this.ops.filter((op) => op.seq > body.since_seq).slice(0, body.limit);
      return json({
        ops: page,
        head_seq: this.head,
        has_more: page.length > 0 && page[page.length - 1]!.seq < this.head,
      });
    }
    if (url.pathname === '/v1/sync/push' && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { ops: Array<Omit<StoredOp, 'seq' | 'received_at'>> };
      const results: Array<{ op_id: string; seq: number }> = [];
      for (const op of body.ops) {
        const known = this.byId.get(op.op_id);
        if (known !== undefined) {
          results.push({ op_id: op.op_id, seq: known });
          continue;
        }
        const seq = this.head + 1;
        this.ops.push({ ...op, seq, received_at: new Date(NOW).toISOString() });
        this.byId.set(op.op_id, seq);
        results.push({ op_id: op.op_id, seq });
      }
      return json({ results, head_seq: this.head });
    }
    if (url.pathname === '/v1/sync/bootstrap' && method === 'GET') {
      if (!this.bootstrap) return json({ error: { code: 'not_found', message: 'no bootstrap' } }, 404);
      return json(this.bootstrap);
    }
    return json({ error: { code: 'not_found', message: url.pathname } }, 404);
  };

  /** Upload a bootstrap as a client would: a sealed snapshot with covered_seq. */
  async uploadBootstrap(session: VaultSession, coveredSeq: number, jsonObjects: unknown[]): Promise<void> {
    const bootstrapWire = await wireId(session.keys.ids, 'bootstrap');
    const blob = sealEnvelope(
      session.keys.snapshots,
      session.epoch,
      'snapshots',
      bootstrapWire,
      new TextEncoder().encode(JSON.stringify({ v: 1, objects: jsonObjects })),
    );
    this.compactFloor = coveredSeq;
    this.bootstrap = { covered_seq: coveredSeq, seq: this.head, blob: base64(blob) };
  }
}

function json(payload: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function vaultKey(seed: number): Uint8Array {
  return new Uint8Array(32).map((_, i) => (i * seed + seed + 1) % 256);
}

async function newWorkspace(seed: number, sharedKey?: Uint8Array) {
  const key = sharedKey ?? vaultKey(seed);
  const session = await openVault(key);
  const vaultId = vaultIdOf(session);
  const db = await VaultDb.open(vaultId);
  const ws = await Workspace.open({ session, db, deviceId: `dev_${seed}`, now: () => NOW });
  return { ws, session, vaultId, key };
}

function useFetch(fake: typeof fetch): void {
  globalThis.fetch = fake;
}

let vaults: string[] = [];

beforeEach(() => {
  vaults = [];
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  for (const id of vaults) await deleteDatabase(id).catch(() => undefined);
});

describe('sync round against a blind server (spec/sync.md)', () => {
  it('push → pull on a second device → merge gives identical content', async () => {
    const server = new FakeServer();
    useFetch(server.fetch as unknown as typeof fetch);

    const a = await newWorkspace(3);
    vaults.push(a.vaultId);
    await saveSyncSettings(a.ws, { url: 'http://server.local', token: 'master' });
    const object = await a.ws.create({ typeId: 'note', title: 'Compartida' });
    await a.ws.patch(object.id, (draft) => {
      draft.properties = {
        ...draft.properties,
        blocks: [{ id: 'b1', type: 'paragraph', text: 'hola', runs: [{ text: 'hola', bold: true }] }],
      };
    });
    const first = await syncWorkspace(a.ws);
    expect(first?.pushed).toBeGreaterThan(0);
    expect(server.ops.length).toBeGreaterThan(0);
    const uploaded = server.ops.find((op) => op.kind === 'obj');
    expect(uploaded?.wire_id).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.stringify(server.ops)).not.toContain('Compartida');
    expect(JSON.stringify(server.ops)).not.toContain('hola');

    const b = await newWorkspace(5, vaultKey(3));
    vaults.push(b.vaultId);
    await saveSyncSettings(b.ws, { url: 'http://server.local', token: 'master' });
    const round = await syncWorkspace(b.ws);
    expect(round?.pulled).toBeGreaterThan(0);
    const remote = b.ws.get(object.id);
    expect(remote?.title).toBe('Compartida');
    expect(JSON.stringify(remote?.properties['blocks'])).toContain('hola');
    a.ws.lock();
    b.ws.lock();
  });

  it('op_id is idempotent: retrying the same push does not duplicate the log', async () => {
    const server = new FakeServer();
    const ws = await newWorkspace(7);
    vaults.push(ws.vaultId);
    const entry: OutboxEntry = {
      wireId: 'a'.repeat(32),
      kind: 'obj',
      keyEpoch: 1,
      blob: new Uint8Array([1, 2, 3]),
      updatedAt: NOW,
      opId: 'f'.repeat(32),
      deviceId: 'dev_7',
      queuedAt: NOW,
    };
    await ws.ws.db.enqueue(entry);
    const client = new SyncClient({ baseUrl: 'http://server.local', token: 't', fetchImpl: server.fetch as unknown as typeof fetch });
    const push = async () =>
      client.push([
        { op_id: entry.opId, device_id: entry.deviceId, kind: 'obj', wire_id: entry.wireId, key_epoch: 1, blob: base64(entry.blob) },
      ]);
    const once = await push();
    const twice = await push();
    expect(twice.results[0]?.seq).toBe(once.results[0]?.seq);
    expect(server.ops).toHaveLength(1);
    ws.ws.lock();
  });

  it('resumes from the cursor: a second round pulls only what is new', async () => {
    const server = new FakeServer();
    useFetch(server.fetch as unknown as typeof fetch);
    const a = await newWorkspace(11);
    vaults.push(a.vaultId);
    await saveSyncSettings(a.ws, { url: 'http://server.local', token: 'master' });
    const one = await a.ws.create({ typeId: 'note', title: 'Uno' });
    await syncWorkspace(a.ws);
    expect(server.head).toBeGreaterThan(0);
    // A pushed but never pulled: its cursor still points at the start of the log.
    expect(a.ws.syncCursor).toBe(0);

    const b = await newWorkspace(13, vaultKey(11));
    vaults.push(b.vaultId);
    await saveSyncSettings(b.ws, { url: 'http://server.local', token: 'master' });
    await syncWorkspace(b.ws);
    const cursor = b.ws.syncCursor;
    expect(cursor).toBe(server.head);

    await a.ws.patch(one.id, (draft) => {
      draft.title = 'Dos';
    });
    await syncWorkspace(a.ws);
    const round = await syncWorkspace(b.ws);
    expect(round?.pulled).toBe(1);
    expect(b.ws.get(one.id)?.title).toBe('Dos');
    expect(b.ws.syncCursor).toBeGreaterThan(cursor);
    a.ws.lock();
    b.ws.lock();
  });

  it('a 429 with Retry-After is waited out, never merged blindly', async () => {
    const server = new FakeServer();
    server.rateLimitOnce = true;
    useFetch(server.fetch as unknown as typeof fetch);
    const a = await newWorkspace(17);
    vaults.push(a.vaultId);
    await saveSyncSettings(a.ws, { url: 'http://server.local', token: 'master' });
    await a.ws.create({ typeId: 'note', title: 'Con espera' });
    const round = await syncWorkspace(a.ws);
    expect(round).not.toBeNull();
    expect(round?.pushed).toBe(1);
    a.ws.lock();
  });

  it('a compacted log recovers from the bootstrap snapshot', async () => {
    const server = new FakeServer();
    useFetch(server.fetch as unknown as typeof fetch);
    const a = await newWorkspace(19);
    vaults.push(a.vaultId);
    await saveSyncSettings(a.ws, { url: 'http://server.local', token: 'master' });
    const object = await a.ws.create({ typeId: 'note', title: 'Antes de compactar' });
    await syncWorkspace(a.ws);
    const snapshotObjects = [...a.ws.objects.values()].map((o) => JSON.parse(JSON.stringify(o)));
    // Compact everything the fresh device would ask for.
    await server.uploadBootstrap(a.session, server.head, snapshotObjects);

    const b = await newWorkspace(23, vaultKey(19));
    vaults.push(b.vaultId);
    await saveSyncSettings(b.ws, { url: 'http://server.local', token: 'master' });
    await b.ws.setMeta('cursor', 0);
    const round = await syncWorkspace(b.ws);
    expect(round).not.toBeNull();
    expect(b.ws.get(object.id)?.title).toBe('Antes de compactar');
    expect(b.ws.syncCursor).toBeGreaterThanOrEqual(server.compactFloor);
    a.ws.lock();
    b.ws.lock();
  });

  it('a protocol mismatch stops before touching data', async () => {
    const server = new FakeServer();
    server.vault = 'other';
    const client = new SyncClient({
      baseUrl: 'http://server.local',
      token: 't',
      fetchImpl: (async () => json({ ...(await (server.fetch('http://server.local/v1/sync/status') as unknown as Response)).json(), protocol_version: '2' })) as unknown as typeof fetch,
    });
    await expect(client.status()).rejects.toBeInstanceOf(SyncError);
    await expect(client.status()).rejects.toMatchObject({ code: 'protocol_mismatch' });
  });
});

describe('outbox collapse', () => {
  it('keeps the newest save per object and orders by time', () => {
    const base = { kind: 'obj' as const, keyEpoch: 1, blob: new Uint8Array(), updatedAt: 0, deviceId: 'd' };
    const older: OutboxEntry = { ...base, wireId: 'a'.repeat(32), opId: '1'.repeat(32), queuedAt: 10 };
    const newer: OutboxEntry = { ...base, wireId: 'a'.repeat(32), opId: '2'.repeat(32), queuedAt: 20 };
    const other: OutboxEntry = { ...base, wireId: 'b'.repeat(32), opId: '3'.repeat(32), queuedAt: 15 };
    const collapsed = collapseOutbox([newer, older, other]);
    expect(collapsed.map((entry) => entry.wireId)).toEqual(['b'.repeat(32), 'a'.repeat(32)]);
    expect(collapsed[1]?.opId).toBe('2'.repeat(32));
  });
});

describe('settings stay sealed', () => {
  it('the token in meta is an envelope, not the token', async () => {
    const a = await newWorkspace(29);
    vaults.push(a.vaultId);
    await saveSyncSettings(a.ws, { url: 'http://server.local', token: 'super-secret-token' });
    const raw = await a.ws.getMeta<string>('sync', '');
    expect(raw).not.toContain('super-secret-token');
    expect(fromBase64(raw)[0]).toBe(0x01);
    const settings = await loadSyncSettings(a.ws);
    expect(settings.token).toBe('super-secret-token');
    a.ws.lock();
  });
});
