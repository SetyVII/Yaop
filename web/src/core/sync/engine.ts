// One sync round, as pure decisions over small callbacks (ARCHITECTURE.md rule 2).
//
// The engine owns no state: the workspace gives it the cursor, the outbox and the apply/merge
// function. That keeps the "what happens on 429 / compacted / stale cursor" rules testable
// without a server.

import { SyncClient, SyncError, type RemoteOp } from './client';
import type { OutboxEntry } from '../storage/vaultdb';

export type ApplyResult = 'applied' | 'skipped';

export interface SyncDeps {
  client: SyncClient;
  deviceId: string;
  cursor: () => number;
  setCursor: (seq: number) => void;
  /** The server's vault fingerprint of the last handshake, to detect a new/empty server. */
  serverVault: () => string;
  setServerVault: (vault: string) => void;
  outbox: () => Promise<OutboxEntry[]>;
  dequeue: (wireIds: string[]) => Promise<void>;
  apply: (op: RemoteOp) => Promise<ApplyResult>;
  /** Feeds a bootstrap snapshot: full states, no merge (spec/sync.md §Bootstrap). */
  applyBootstrap?: (blob: string, coveredSeq: number) => Promise<void>;
  /** Reports a message the UI can show; never throws. */
  onNote?: (note: SyncNote) => void;
}

export type SyncNote =
  | { kind: 'pushed'; ops: number }
  | { kind: 'pulled'; ops: number }
  | { kind: 'skipped'; wireId: string; reason: string }
  | { kind: 'compacted'; coveredSeq: number }
  | { kind: 'protocol'; message: string };

export interface SyncRound {
  pushed: number;
  pulled: number;
  head: number;
  cursor: number;
}

const PUSH_BATCH = 500;

/**
 * Status → pull everything new → push the outbox. Idempotent: replaying the same round changes
 * nothing (op_id is unique per push and the merge is idempotent).
 */
export async function syncOnce(deps: SyncDeps): Promise<SyncRound> {
  const { client } = deps;
  const status = await client.status();

  // A different vault (new, empty or reset server) means starting over and re-sending
  // everything we have; otherwise the new server would only get future edits.
  let cursor = deps.cursor();
  if (status.vault !== deps.serverVault()) {
    cursor = 0;
    deps.setServerVault(status.vault);
  }
  if (status.head_seq < cursor) cursor = 0;

  let pulled = 0;
  for (let guard = 0; guard < 10_000; guard++) {
    let page;
    try {
      page = await client.pull(cursor, 200);
    } catch (error) {
      if (error instanceof SyncError && error.code === 'oplog_compacted') {
        cursor = await recoverFromCompaction(deps, error);
        continue;
      }
      throw error;
    }
    for (const op of page.ops) {
      try {
        const result = await deps.apply(op);
        if (result === 'skipped') {
          deps.onNote?.({ kind: 'skipped', wireId: op.wire_id, reason: `kind ${op.kind}` });
        }
      } catch (error) {
        // Failures are values: an unreadable op is skipped and the cursor moves on
        // (ARCHITECTURE.md rule 5).
        deps.onNote?.({
          kind: 'skipped',
          wireId: op.wire_id,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
      // Persisted per op: a crash mid-page resumes exactly after the last applied one.
      cursor = op.seq;
      deps.setCursor(cursor);
      pulled += 1;
    }
    if (!page.has_more || page.ops.length === 0) break;
  }
  if (pulled > 0) deps.onNote?.({ kind: 'pulled', ops: pulled });

  const queued = await deps.outbox();
  let pushed = 0;
  for (let i = 0; i < queued.length; i += PUSH_BATCH) {
    const batch = queued.slice(i, i + PUSH_BATCH);
    const response = await client.push(
      batch.map((entry) => ({
        op_id: entry.opId,
        device_id: entry.deviceId || deps.deviceId,
        kind: entry.kind,
        wire_id: entry.wireId,
        key_epoch: entry.keyEpoch,
        blob: base64(entry.blob),
      })),
    );
    pushed += response.results.length;
    await deps.dequeue(batch.map((entry) => entry.wireId));
  }
  if (pushed > 0) deps.onNote?.({ kind: 'pushed', ops: pushed });

  return { pushed, pulled, head: status.head_seq, cursor: deps.cursor() };
}

async function recoverFromCompaction(deps: SyncDeps, error: SyncError): Promise<number> {
  if (!deps.applyBootstrap) throw error;
  const bootstrap = error.bootstrap ?? { covered_seq: 0, seq: 0 };
  if (bootstrap.seq === 0 || bootstrap.covered_seq === 0) {
    const snapshot = await deps.client.bootstrap();
    await deps.applyBootstrap(snapshot.blob, snapshot.covered_seq);
    deps.setCursor(snapshot.covered_seq);
    return snapshot.covered_seq;
  }
  // The bootstrap itself has to be fetched: the error only carries its pointer.
  const snapshot = await deps.client.bootstrap();
  await deps.applyBootstrap(snapshot.blob, snapshot.covered_seq);
  deps.setCursor(snapshot.covered_seq);
  deps.onNote?.({ kind: 'compacted', coveredSeq: snapshot.covered_seq });
  return snapshot.covered_seq;
}

export function base64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Outbox collapse: one op per record, the newest save wins (spec/sync.md §obj full state). */
export function collapseOutbox(entries: OutboxEntry[]): OutboxEntry[] {
  const byWire = new Map<string, OutboxEntry>();
  for (const entry of entries) {
    const previous = byWire.get(entry.wireId);
    if (!previous || entry.queuedAt >= previous.queuedAt) byWire.set(entry.wireId, entry);
  }
  return [...byWire.values()].sort((a, b) => a.queuedAt - b.queuedAt);
}
