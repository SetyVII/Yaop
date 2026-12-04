// Encrypted local store (product §15.5, docs/web-plan.md Fase 2).
//
// IndexedDB only ever holds envelopes: the key of each row is a blind wire_id and the value is
// the sealed blob. No title, no block, no tag and no Vault Key is written in clear. Opening a
// record requires the in-memory session, so a copy of the database alone reveals nothing.

import type { RecordKind } from '../vault';

export interface StoredRecord {
  wireId: string;
  kind: RecordKind;
  keyEpoch: number;
  blob: Uint8Array;
  updatedAt: number;
}

export interface OutboxEntry extends StoredRecord {
  opId: string;
  deviceId: string;
  queuedAt: number;
}

/**
 * One sealed chunk of a media asset (spec/sync.md §Assets): the same envelope the server would
 * hold, so a vault without a server keeps its images, and one with a server can upload it later.
 */
export interface AssetChunk {
  key: string;
  wireId: string;
  index: number;
  total: number;
  blob: Uint8Array;
  uploaded: boolean;
}

export function assetChunkKey(wireId: string, index: number): string {
  return `${wireId}/${index}`;
}

export interface MetaRow {
  k: string;
  v: string | number | boolean | null;
}

const DB_VERSION = 2;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexeddb request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('indexeddb transaction aborted'));
  });
}

export class VaultDb {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(vaultId: string): Promise<VaultDb> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(`yaop-web-${vaultId}`, DB_VERSION);
      open.onupgradeneeded = () => {
        const database = open.result;
        if (!database.objectStoreNames.contains('records')) {
          database.createObjectStore('records', { keyPath: 'wireId' });
        }
        if (!database.objectStoreNames.contains('outbox')) {
          database.createObjectStore('outbox', { keyPath: 'wireId' });
        }
        if (!database.objectStoreNames.contains('meta')) {
          database.createObjectStore('meta', { keyPath: 'k' });
        }
        if (!database.objectStoreNames.contains('assets')) {
          database.createObjectStore('assets', { keyPath: 'key' });
        }
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error ?? new Error('cannot open the local vault'));
    });
    return new VaultDb(db);
  }

  async allRecords(): Promise<StoredRecord[]> {
    const tx = this.db.transaction('records', 'readonly');
    const rows = await request(tx.objectStore('records').getAll() as IDBRequest<StoredRecord[]>);
    return rows;
  }

  async putRecord(record: StoredRecord): Promise<void> {
    const tx = this.db.transaction('records', 'readwrite');
    tx.objectStore('records').put(record);
    await transactionDone(tx);
  }

  async putRecords(records: StoredRecord[]): Promise<void> {
    if (records.length === 0) return;
    const tx = this.db.transaction('records', 'readwrite');
    for (const record of records) tx.objectStore('records').put(record);
    await transactionDone(tx);
  }

  async deleteRecord(wireId: string): Promise<void> {
    const tx = this.db.transaction('records', 'readwrite');
    tx.objectStore('records').delete(wireId);
    await transactionDone(tx);
  }

  async outbox(): Promise<OutboxEntry[]> {
    const tx = this.db.transaction('outbox', 'readonly');
    return request(tx.objectStore('outbox').getAll() as IDBRequest<OutboxEntry[]>);
  }

  /** O(1) outbox row count without reading any sealed blobs. */
  async outboxCount(): Promise<number> {
    const tx = this.db.transaction('outbox', 'readonly');
    return request(tx.objectStore('outbox').count());
  }

  /** Enqueue collapses by object: a newer save of the same object replaces the queued one. */
  async enqueue(entry: OutboxEntry): Promise<void> {
    const tx = this.db.transaction('outbox', 'readwrite');
    tx.objectStore('outbox').put(entry);
    await transactionDone(tx);
  }

  async dequeue(wireIds: string[]): Promise<void> {
    if (wireIds.length === 0) return;
    const tx = this.db.transaction('outbox', 'readwrite');
    for (const wireId of wireIds) tx.objectStore('outbox').delete(wireId);
    await transactionDone(tx);
  }

  async putAssetChunks(chunks: AssetChunk[]): Promise<void> {
    if (chunks.length === 0) return;
    const tx = this.db.transaction('assets', 'readwrite');
    for (const chunk of chunks) tx.objectStore('assets').put(chunk);
    await transactionDone(tx);
  }

  /** The stored chunks of one asset, by index; missing ones are absent. */
  async assetChunks(wireId: string): Promise<AssetChunk[]> {
    const tx = this.db.transaction('assets', 'readonly');
    const range = IDBKeyRange.bound(`${wireId}/`, `${wireId}/\uffff`);
    const rows = await request(tx.objectStore('assets').getAll(range) as IDBRequest<AssetChunk[]>);
    return rows.sort((a, b) => a.index - b.index);
  }

  /** Chunks sealed here that the server has not acknowledged yet. */
  async pendingAssetChunks(): Promise<AssetChunk[]> {
    const tx = this.db.transaction('assets', 'readonly');
    const rows = await request(tx.objectStore('assets').getAll() as IDBRequest<AssetChunk[]>);
    return rows.filter((row) => !row.uploaded);
  }

  async getMeta<T extends string | number | boolean | null>(k: string, fallback: T): Promise<T> {
    const tx = this.db.transaction('meta', 'readonly');
    const row = await request(tx.objectStore('meta').get(k) as IDBRequest<MetaRow | undefined>);
    return (row?.v ?? fallback) as T;
  }

  async setMeta(k: string, v: string | number | boolean | null): Promise<void> {
    const tx = this.db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ k, v } satisfies MetaRow);
    await transactionDone(tx);
  }

  /** Drops every row (used by "clear the local copy"). */
  async wipe(): Promise<void> {
    const tx = this.db.transaction(['records', 'outbox', 'meta', 'assets'], 'readwrite');
    tx.objectStore('assets').clear();
    tx.objectStore('records').clear();
    tx.objectStore('outbox').clear();
    tx.objectStore('meta').clear();
    await transactionDone(tx);
  }

  close(): void {
    this.db.close();
  }
}

/** Names the database of a vault without storing anything: derived from the ids subkey. */
export function databaseName(vaultId: string): string {
  return `yaop-web-${vaultId}`;
}

/** Removes a whole database (reset of the local copy). */
export function deleteDatabase(vaultId: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(databaseName(vaultId));
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('cannot delete the local vault'));
    req.onblocked = () => resolve();
  });
}
