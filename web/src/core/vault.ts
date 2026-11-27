// The vault as this browser sees it: the VK lives only in memory, subkeys are derived once per
// unlock, and every byte that touches IndexedDB leaves through sealEnvelope (spec/crypto.md).
//
// product §18: the VK is never written to localStorage, sessionStorage or IndexedDB; locking or
// closing the tab zeroes it.

import { deriveSubkey, type Domain } from './crypto/hkdf';
import { sealEnvelope, openEnvelope } from './crypto/envelope';
import { wireId, derivedWireId } from './crypto/wireid';
import { bip39 } from './crypto/wordlist';
import { bytesToHex } from './merge/hlc';

export const KEY_EPOCH_DEFAULT = 1;

export type VaultKeys = Readonly<Record<Domain, Uint8Array>>;

export interface VaultSession {
  /** 32-byte Vault Key. Never leaves this object. */
  vk: Uint8Array;
  epoch: number;
  keys: VaultKeys;
}

export async function openVault(vk: Uint8Array, epoch = KEY_EPOCH_DEFAULT): Promise<VaultSession> {
  if (vk.length !== 32) throw new Error('vault key must be 32 bytes');
  const domains: Domain[] = ['objects', 'ops', 'snapshots', 'assets', 'thumbs', 'derived', 'ids'];
  const entries = await Promise.all(domains.map(async (d) => [d, await deriveSubkey(vk, d)] as const));
  const keys = Object.fromEntries(entries) as Record<Domain, Uint8Array>;
  return { vk: new Uint8Array(vk), epoch, keys };
}

/** Zeroes every copy of the key material held by this session (lock, close, panic). */
export function closeVault(session: VaultSession | null): void {
  if (!session) return;
  session.vk.fill(0);
  for (const key of Object.values(session.keys)) key.fill(0);
}

/** New random vault key (first device of a vault). */
export function newVaultKey(): Uint8Array {
  const vk = new Uint8Array(32);
  globalThis.crypto.getRandomValues(vk);
  return vk;
}

export function vaultPhrase(vk: Uint8Array): Promise<string> {
  return bip39.entropyToMnemonic(vk);
}

export function vaultFromPhrase(phrase: string): Promise<Uint8Array> {
  return bip39.mnemonicToEntropy(phrase);
}

/** The seven hex subkeys, for diagnostics and tests. */
export function subkeyHex(keys: VaultKeys, domain: Domain): string {
  return bytesToHex(keys[domain]);
}

export type RecordKind = 'obj' | 'type' | 'asset_meta' | 'derived' | 'snapshot';

export const DOMAIN_OF: Record<RecordKind, Domain> = {
  obj: 'objects',
  type: 'objects',
  asset_meta: 'objects',
  derived: 'derived',
  snapshot: 'snapshots',
};

/** Blind id of a record: objects blind their real id, derived artifacts the composite key. */
export function recordWireId(
  session: VaultSession,
  kind: RecordKind,
  realId: string,
  derivedKind?: string,
): Promise<string> {
  const ids = session.keys.ids;
  return kind === 'derived'
    ? derivedWireId(ids, realId, derivedKind ?? '')
    : wireId(ids, realId);
}

export interface SealedRecord {
  kind: RecordKind;
  wireId: string;
  keyEpoch: number;
  /** The full envelope, ready for IndexedDB or for an op blob. */
  blob: Uint8Array;
}

export async function sealRecord(
  session: VaultSession,
  kind: RecordKind,
  realId: string,
  json: unknown,
  derivedKind?: string,
): Promise<SealedRecord> {
  const wire = await recordWireId(session, kind, realId, derivedKind);
  const blob = sealEnvelope(
    session.keys[DOMAIN_OF[kind]],
    session.epoch,
    DOMAIN_OF[kind],
    wire,
    new TextEncoder().encode(JSON.stringify(json)),
  );
  return { kind, wireId: wire, keyEpoch: session.epoch, blob };
}

/** Opens a record with the key of its declared epoch. */
export function openRecord<T>(session: VaultSession, kind: RecordKind, wireIdValue: string, blob: Uint8Array): T {
  const domain = DOMAIN_OF[kind];
  const opened = openEnvelope(session.keys[domain], blob, domain, wireIdValue);
  return JSON.parse(new TextDecoder().decode(opened.payload)) as T;
}

/** A stable, non-secret fingerprint of the vault, used to name its IndexedDB database. */
export function vaultIdOf(session: VaultSession): string {
  return bytesToHex(session.keys.ids).slice(0, 16);
}
