// `.yaop` backup container (spec/crypto.md §.yaop backup, product §15.6).
//
//   file   := "YBK1" | record*
//   record := length(u32 BE) | envelope
//
// Every envelope uses the `snapshots` subkey of the vault key and AAD
// "snapshots/backup/<i>" (i = record index in decimal), so the index binds each record to its
// position: reordering or removing one fails authentication. The payload before encryption is
//
//   type(1) | idLen(u16 BE) | id(UTF-8) | n(u32 BE) | total(u32 BE) | data
//
// | type   | meaning      | id                 | n / total              | data                    |
// |--------|--------------|--------------------|------------------------|-------------------------|
// | 0x01   | object       | real id            | 0 / 0                  | wire JSON of the object |
// | 0x02   | object type  | type id            | 0 / 0                  | wire JSON of the type   |
// | 0x03   | asset piece  | asset id (no media_)| 0-based / piece count | plaintext, ≤ 4 MiB each |
// | 0xFF   | end          | ""                 | records counted / 0    | ""                      |
//
// A file without the 0xFF record, with trailing bytes, or whose END count disagrees with the
// number of records is rejected (truncated or tampered). `key_epoch` travels in clear and is
// not in the AAD (spec §Envelope): opening always uses the subkey derived from the phrase, so
// an edited epoch byte changes the value the reader reports and nothing it decrypts. This
// client compresses nothing: it
// writes version 0x01 envelopes, which the contract allows in every domain, and the reader
// accepts 0x02 (zstd) through `openEnvelope` like any other blob.
//
// The legacy Facultas container ("FBK1", subkeys with the `facultas-vault/1` salt) is read
// only, chosen by the magic, so a vault moves over with its phrase (spec §Importing a Facultas
// backup). YAOP never writes FBK1.
//
// Reference: server/internal/simclient/backup.go and spec/fixtures/backup/.

import { randomNonce } from "../crypto/aead";
import { openEnvelope, sealEnvelope } from "../crypto/envelope";
import { deriveSubkey, hkdfSha256 } from "../crypto/hkdf";

export const BACKUP_MAGIC = "YBK1";
export const FACULTAS_MAGIC = "FBK1";
/** The domain subkey of every backup envelope. */
export const BACKUP_DOMAIN = "snapshots";
/** Legacy Facultas subkey salt (read only). */
export const FACULTAS_SALT = "facultas-vault/1";

export const RECORD_OBJECT = 0x01;
export const RECORD_TYPE = 0x02;
export const RECORD_ASSET = 0x03;
export const RECORD_END = 0xff;

/** Plaintext bytes of one asset piece; the spec caps them at 4 MiB. */
export const ASSET_PIECE_BYTES = 4 << 20;

const MAGIC_BYTES = 4;
const LENGTH_BYTES = 4;
/** type(1) + idLen(2) + n(4) + total(4): the fixed head before the id and the data. */
const PAYLOAD_HEAD_BYTES = 11;
const MAX_U16 = 0xffff;
const MAX_U32 = 0xffffffff;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** One logical entry of the container. For assets `n` is the piece index and `total` the count. */
export interface BackupRecord {
  kind: number;
  id: string;
  n: number;
  total: number;
  data: Uint8Array;
}

export interface BackupFile {
  /** "YBK1" or the legacy "FBK1" it was read from. */
  magic: string;
  /** The key epoch the records were sealed with. */
  keyEpoch: number;
  records: BackupRecord[];
}

/** Malformed container: bad magic, short payload, missing/duplicated END or trailing bytes. */
export class BackupError extends Error {
  constructor(readonly reason: string) {
    super(`backup: ${reason}`);
    this.name = "BackupError";
  }
}

export interface WriteBackupOptions {
  /**
   * Fixed 24-byte nonce per record index, for the byte-exact fixture; production omits it and
   * every envelope gets a random nonce.
   */
  nonce?: (index: number) => Uint8Array | null;
}

/** The wire id of record `index`: the AAD becomes "snapshots/backup/<index>". */
export function backupWireId(index: number): string {
  return `backup/${index}`;
}

/** AAD of record `index` ("snapshots/backup/<index>"), for tests and diagnostics. */
export function backupAad(index: number): string {
  return `${BACKUP_DOMAIN}/${backupWireId(index)}`;
}

/** `type(1) | idLen(u16 BE) | id | n(u32 BE) | total(u32 BE) | data`. */
export function encodeBackupPayload(record: BackupRecord): Uint8Array {
  checkRecord(record);
  const id = encoder.encode(record.id);
  const out = new Uint8Array(PAYLOAD_HEAD_BYTES + id.length + record.data.length);
  const view = new DataView(out.buffer);
  out[0] = record.kind;
  view.setUint16(1, id.length, false);
  out.set(id, 3);
  view.setUint32(3 + id.length, record.n, false);
  view.setUint32(7 + id.length, record.total, false);
  out.set(record.data, PAYLOAD_HEAD_BYTES + id.length);
  return out;
}

/** Reads back one payload; a short or inconsistent head is an error, never a guess. */
export function decodeBackupPayload(payload: Uint8Array): BackupRecord {
  if (payload.length < PAYLOAD_HEAD_BYTES) {
    throw new BackupError(`short record (${payload.length} bytes, minimum ${PAYLOAD_HEAD_BYTES})`);
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const kind = payload[0] ?? 0;
  const idLen = view.getUint16(1, false);
  if (payload.length < PAYLOAD_HEAD_BYTES + idLen) {
    throw new BackupError(`short record id (declares ${idLen} bytes)`);
  }
  return {
    kind,
    id: decoder.decode(payload.subarray(3, 3 + idLen)),
    n: view.getUint32(3 + idLen, false),
    total: view.getUint32(7 + idLen, false),
    data: payload.slice(PAYLOAD_HEAD_BYTES + idLen),
  };
}

/**
 * Seals `records` plus the terminating END record (which counts them) into the exact bytes of
 * the contract, header included.
 */
export async function writeBackup(
  vk: Uint8Array,
  keyEpoch: number,
  records: readonly BackupRecord[],
  options: WriteBackupOptions = {},
): Promise<Uint8Array> {
  if (!Number.isInteger(keyEpoch) || keyEpoch < 0 || keyEpoch > MAX_U32) {
    throw new BackupError(`key_epoch must be a u32, has ${keyEpoch}`);
  }
  const key = await deriveSubkey(vk, BACKUP_DOMAIN);
  const all: BackupRecord[] = [
    ...records,
    { kind: RECORD_END, id: "", n: records.length, total: 0, data: new Uint8Array(0) },
  ];
  const chunks: Uint8Array[] = [encoder.encode(BACKUP_MAGIC)];
  for (let index = 0; index < all.length; index++) {
    const record = all[index]!;
    const envelope = sealEnvelope(
      key,
      keyEpoch,
      BACKUP_DOMAIN,
      backupWireId(index),
      encodeBackupPayload(record),
      { nonce: options.nonce?.(index) ?? randomNonce() },
    );
    const length = new Uint8Array(LENGTH_BYTES);
    new DataView(length.buffer).setUint32(0, envelope.length, false);
    chunks.push(length, envelope);
  }
  return concat(chunks);
}

/**
 * Opens every record, verifying the magic, the AAD-carried order and the END count. Returns
 * the records without END and the key epoch the file was sealed with.
 */
export async function readBackup(vk: Uint8Array, file: Uint8Array): Promise<BackupFile> {
  const magic = readMagic(file);
  const key =
    magic === FACULTAS_MAGIC
      ? await hkdfSha256(vk, FACULTAS_SALT, BACKUP_DOMAIN, 32)
      : await deriveSubkey(vk, BACKUP_DOMAIN);
  const records: BackupRecord[] = [];
  let keyEpoch = 0;
  let pos = MAGIC_BYTES;
  for (let index = 0; ; index++) {
    if (pos + LENGTH_BYTES > file.length) {
      throw new BackupError("truncated: the END record is missing");
    }
    const length = new DataView(file.buffer, file.byteOffset + pos, LENGTH_BYTES).getUint32(0, false);
    pos += LENGTH_BYTES;
    if (pos + length > file.length) {
      throw new BackupError(`truncated record ${index} (declares ${length} bytes)`);
    }
    let record: BackupRecord;
    try {
      const opened = openEnvelope(key, file.subarray(pos, pos + length), BACKUP_DOMAIN, backupWireId(index));
      keyEpoch = opened.keyEpoch;
      record = decodeBackupPayload(opened.payload);
    } catch (cause) {
      if (cause instanceof BackupError) throw cause;
      const detail = cause instanceof Error ? cause.message : String(cause);
      throw new BackupError(`record ${index}: ${detail}`);
    }
    pos += length;
    if (record.kind === RECORD_END) {
      if (record.n !== records.length) {
        throw new BackupError(`END counts ${record.n} records, the file has ${records.length}`);
      }
      if (record.id !== "" || record.data.length !== 0) {
        throw new BackupError("END record carries data");
      }
      if (pos !== file.length) {
        throw new BackupError(`${file.length - pos} trailing bytes after the END record`);
      }
      return { magic, keyEpoch, records };
    }
    checkRecord(record);
    records.push(record);
  }
}

/**
 * True when the bytes start with either magic: what the import button uses to reject a file
 * that is not a backup before asking for anything else.
 */
export function isBackupFile(file: Uint8Array): boolean {
  if (file.length < MAGIC_BYTES) return false;
  const magic = decoder.decode(file.subarray(0, MAGIC_BYTES));
  return magic === BACKUP_MAGIC || magic === FACULTAS_MAGIC;
}

/**
 * Asset pieces of one asset, ordered, for the reassembly (spec: "by id"). A piece gap or a
 * piece count that disagrees between pieces is an error: half an asset must never look whole.
 */
export function assetPieces(records: readonly BackupRecord[], assetId: string): Uint8Array[] {
  const pieces = records
    .filter((record) => record.kind === RECORD_ASSET && record.id === assetId)
    .sort((a, b) => a.n - b.n);
  if (pieces.length === 0) return [];
  const total = pieces[0]!.total;
  if (pieces.length !== total) {
    throw new BackupError(`asset ${assetId}: ${pieces.length} of ${total} pieces`);
  }
  for (let index = 0; index < pieces.length; index++) {
    if (pieces[index]!.n !== index || pieces[index]!.total !== total) {
      throw new BackupError(`asset ${assetId}: piece ${index} is missing or inconsistent`);
    }
  }
  return pieces.map((piece) => piece.data);
}

function readMagic(file: Uint8Array): string {
  if (file.length < MAGIC_BYTES) throw new BackupError("short file (no magic)");
  const magic = decoder.decode(file.subarray(0, MAGIC_BYTES));
  if (magic !== BACKUP_MAGIC && magic !== FACULTAS_MAGIC) {
    throw new BackupError(`bad magic ${JSON.stringify(magic)}`);
  }
  return magic;
}

function checkRecord(record: BackupRecord): void {
  if (
    record.kind !== RECORD_OBJECT &&
    record.kind !== RECORD_TYPE &&
    record.kind !== RECORD_ASSET &&
    record.kind !== RECORD_END
  ) {
    throw new BackupError(`unknown record kind 0x${record.kind.toString(16).padStart(2, "0")}`);
  }
  if (record.kind !== RECORD_END && record.id.length === 0) {
    throw new BackupError("record id must not be empty");
  }
  if (encoder.encode(record.id).length > MAX_U16) {
    throw new BackupError(`record id is longer than ${MAX_U16} bytes`);
  }
  for (const value of [record.n, record.total]) {
    if (!Number.isInteger(value) || value < 0 || value > MAX_U32) {
      throw new BackupError(`n/total must be u32, has ${value}`);
    }
  }
  if (record.kind === RECORD_ASSET) {
    if (record.total < 1 || record.n >= record.total) {
      throw new BackupError(`asset ${record.id}: piece ${record.n} of ${record.total}`);
    }
    if (record.data.length > ASSET_PIECE_BYTES) {
      throw new BackupError(`asset ${record.id}: piece of ${record.data.length} bytes`);
    }
  }
  if (record.kind === RECORD_OBJECT || record.kind === RECORD_TYPE) {
    if (record.n !== 0 || record.total !== 0) {
      throw new BackupError(`record ${record.id}: JSON records carry n = total = 0`);
    }
  }
}

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
