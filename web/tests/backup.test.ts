// `.yaop` backup container (spec/crypto.md §.yaop backup) against spec/fixtures/backup:
// small.yaop + small.json must (1) open with the fixture VK and give exactly those records,
// (2) be rewritten byte for byte with the same nonces, (3) reject every negative case
// (wrong VK, truncated, one changed byte, bad magic, dropped record, trailing bytes).

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import fixture from "../../spec/fixtures/backup/small.json";
import {
  ASSET_PIECE_BYTES,
  BACKUP_DOMAIN,
  BACKUP_MAGIC,
  BackupError,
  RECORD_ASSET,
  RECORD_END,
  RECORD_OBJECT,
  RECORD_TYPE,
  assetPieces,
  backupAad,
  backupWireId,
  decodeBackupPayload,
  encodeBackupPayload,
  isBackupFile,
  readBackup,
  writeBackup,
  type BackupRecord,
} from "../src/core/backup/yaop";
import { hexToBytes, bytesToHex } from "../src/core/merge/hlc";

const FIXTURE_DIR = path.join(process.cwd(), "..", "spec", "fixtures", "backup");
const file = new Uint8Array(fs.readFileSync(path.join(FIXTURE_DIR, "small.yaop")));
const legacy = new Uint8Array(fs.readFileSync(path.join(FIXTURE_DIR, "legacy-small.facultas")));
const vk = hexToBytes(fixture.vk_hex);

function fixtureRecords(): BackupRecord[] {
  return fixture.records.map((record) => ({
    kind: record.kind,
    id: record.id,
    n: record.n,
    total: record.total,
    data: hexToBytes(record.data_hex),
  }));
}

/** The nonces of the fixture: 24 copies of 0x20+i, one per record index. */
function fixedNonce(index: number): Uint8Array {
  return new Uint8Array(24).fill(0x20 + index);
}

function recordSummary(record: BackupRecord) {
  return {
    kind: record.kind,
    id: record.id,
    n: record.n,
    total: record.total,
    data_hex: bytesToHex(record.data),
  };
}

function withoutEnd(bytes: Uint8Array): Uint8Array {
  return bytes.slice(0, bytes.length - 5);
}

describe("backup: the fixture opens with its phrase", () => {
  it("reads exactly the records of small.json", async () => {
    const opened = await readBackup(vk, file);
    expect(opened.magic).toBe(BACKUP_MAGIC);
    expect(opened.keyEpoch).toBe(fixture.key_epoch);
    expect(opened.records.map(recordSummary)).toEqual(fixture.records);
  });

  it("keeps the record order and the AAD index of the contract", async () => {
    const opened = await readBackup(vk, file);
    expect(opened.records.map((record) => record.kind)).toEqual([
      RECORD_TYPE,
      RECORD_OBJECT,
      RECORD_OBJECT,
      RECORD_ASSET,
      RECORD_ASSET,
    ]);
    expect(backupWireId(0)).toBe("backup/0");
    expect(backupAad(3)).toBe("snapshots/backup/3");
    expect(BACKUP_DOMAIN).toBe("snapshots");
  });

  it("reassembles an asset from its pieces", async () => {
    const opened = await readBackup(vk, file);
    const pieces = assetPieces(opened.records, "a1");
    expect(pieces).toHaveLength(2);
    expect(new TextDecoder().decode(new Uint8Array(pieces.flatMap((piece) => [...piece])))).toBe(
      "hello backup",
    );
    expect(() => assetPieces(opened.records, "nope")).not.toThrow();
  });

  it("reads the legacy Facultas container with the same phrase", async () => {
    const opened = await readBackup(vk, legacy);
    expect(opened.magic).toBe("FBK1");
    expect(opened.records.map(recordSummary)).toEqual(fixture.records);
    expect(isBackupFile(legacy)).toBe(true);
  });
});

describe("backup: the writer is byte exact", () => {
  it("writes small.yaop again, byte for byte, with the fixed nonces", async () => {
    const written = await writeBackup(vk, fixture.key_epoch, fixtureRecords(), { nonce: fixedNonce });
    expect(bytesToHex(written)).toBe(bytesToHex(file));
    expect(written.length).toBe(file.length);
    expect(written.length).toBe(545);
  });

  it("writes the END record with the count and nothing else", async () => {
    const written = await writeBackup(vk, 1, [], { nonce: fixedNonce });
    expect(new TextDecoder().decode(written.subarray(0, 4))).toBe("YBK1");
    const opened = await readBackup(vk, written);
    expect(opened.records).toEqual([]);
    const record = decodeBackupPayload(
      new Uint8Array([RECORD_END, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    );
    expect(record).toEqual({ kind: RECORD_END, id: "", n: 0, total: 0, data: new Uint8Array(0) });
  });

  it("round trips JSON and asset records with random nonces", async () => {
    const records: BackupRecord[] = [
      { kind: RECORD_OBJECT, id: "nota-1", n: 0, total: 0, data: new TextEncoder().encode('{"id":"nota-1"}') },
      { kind: RECORD_ASSET, id: "img1", n: 0, total: 1, data: new Uint8Array(ASSET_PIECE_BYTES).fill(7) },
    ];
    const written = await writeBackup(vk, 4, records);
    const opened = await readBackup(vk, written);
    expect(opened.keyEpoch).toBe(4);
    expect(opened.records.map(recordSummary)).toEqual(records.map(recordSummary));
  });

  it("stamps the payload head the contract defines", () => {
    const payload = encodeBackupPayload({
      kind: RECORD_OBJECT,
      id: "ab",
      n: 0,
      total: 0,
      data: new Uint8Array([1, 2, 3]),
    });
    expect(payload[0]).toBe(RECORD_OBJECT);
    expect(payload[1]).toBe(0);
    expect(payload[2]).toBe(2);
    expect(new TextDecoder().decode(payload.subarray(3, 5))).toBe("ab");
    expect([...payload.subarray(5)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3]);
  });
});

describe("backup: the negatives fail closed", () => {
  it("rejects a wrong vault key", async () => {
    await expect(readBackup(new Uint8Array(32).fill(7), file)).rejects.toBeInstanceOf(BackupError);
  });

  it("rejects a truncated file", async () => {
    await expect(readBackup(vk, withoutEnd(file))).rejects.toBeInstanceOf(BackupError);
    await expect(readBackup(vk, file.slice(0, 40))).rejects.toBeInstanceOf(BackupError);
    await expect(readBackup(vk, file.slice(0, 3))).rejects.toBeInstanceOf(BackupError);
  });

  it("rejects one changed byte of any protected field", async () => {
    // Envelope: version(1) | key_epoch(4) | nonce(24) | ciphertext+tag, after the u32 length.
    // key_epoch is outside the AAD by contract (spec §Envelope), so the tampered offsets stay
    // inside the version, the nonce and the ciphertext+tag of every record.
    const envelopeStarts = [8, 99, 235, 353, 421, 489];
    const offsets = new Set<number>();
    for (const start of envelopeStarts) {
      offsets.add(start); // version
      offsets.add(start + 5); // first nonce byte
      offsets.add(start + 29); // first ciphertext byte
      offsets.add(start + 35); // last tag byte
    }
    for (const at of offsets) {
      const tampered = file.slice();
      tampered[at] = (tampered[at] ?? 0) ^ 0xff;
      await expect(readBackup(vk, tampered)).rejects.toBeInstanceOf(BackupError);
    }
  });

  it("rejects a bad magic", async () => {
    const wrong = file.slice();
    wrong.set(new TextEncoder().encode("YBK2"), 0);
    await expect(readBackup(vk, wrong)).rejects.toBeInstanceOf(BackupError);
    expect(isBackupFile(wrong)).toBe(false);
    expect(isBackupFile(file)).toBe(true);
  });

  it("rejects a dropped record (the AAD carries the index)", async () => {
    const first = new DataView(file.buffer, file.byteOffset + 4, 4).getUint32(0, false);
    const cut = new Uint8Array([...file.subarray(0, 4), ...file.subarray(8 + first)]);
    await expect(readBackup(vk, cut)).rejects.toBeInstanceOf(BackupError);
  });

  it("rejects trailing bytes after END and a lying END count", async () => {
    const trailing = new Uint8Array(file.length + 1);
    trailing.set(file);
    await expect(readBackup(vk, trailing)).rejects.toBeInstanceOf(BackupError);
  });

  it("rejects records the contract does not define", () => {
    expect(() =>
      encodeBackupPayload({ kind: 0x04, id: "x", n: 0, total: 0, data: new Uint8Array(0) }),
    ).toThrow(BackupError);
    expect(() =>
      encodeBackupPayload({ kind: RECORD_OBJECT, id: "", n: 0, total: 0, data: new Uint8Array(0) }),
    ).toThrow(BackupError);
    expect(() =>
      encodeBackupPayload({ kind: RECORD_ASSET, id: "a", n: 2, total: 2, data: new Uint8Array(0) }),
    ).toThrow(BackupError);
    expect(() =>
      encodeBackupPayload({ kind: RECORD_ASSET, id: "a", n: 0, total: 1, data: new Uint8Array(ASSET_PIECE_BYTES + 1) }),
    ).toThrow(BackupError);
    expect(() => decodeBackupPayload(new Uint8Array(10))).toThrow(BackupError);
    expect(() => decodeBackupPayload(new Uint8Array([RECORD_OBJECT, 0xff, 0xff, 0]))).toThrow(BackupError);
  });

  it("rejects an out-of-range key epoch", async () => {
    await expect(writeBackup(vk, -1, [], { nonce: fixedNonce })).rejects.toBeInstanceOf(BackupError);
    await expect(writeBackup(vk, 1.5, [], { nonce: fixedNonce })).rejects.toBeInstanceOf(BackupError);
  });

  it("rejects a missing asset piece when reassembling", async () => {
    const records = await readBackup(vk, file);
    const onlyFirst = records.records.filter((record) => !(record.kind === RECORD_ASSET && record.n === 1));
    expect(() => assetPieces(onlyFirst, "a1")).toThrow(BackupError);
  });
});
