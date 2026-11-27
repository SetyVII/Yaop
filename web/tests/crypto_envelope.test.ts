// Envelope contract (spec/crypto.md §Envelope) against spec/fixtures/crypto/envelope.json
// (exact v0x01 bytes and negatives) and envelope_zstd_roundtrip.json (v0x02, round trip only:
// zstd bytes are never compared).
//
// version(1) | key_epoch(u32 BE) | nonce(24) | ciphertext+tag, AAD "<domain>/<wire_id>",
// and "assets/<wire_id>/chunk/<n>" for an asset chunk.

import { describe, expect, it } from "vitest";
import fixture from "../../spec/fixtures/crypto/envelope.json";
import zstdFixture from "../../spec/fixtures/crypto/envelope_zstd_roundtrip.json";
import { AeadError, NONCE_BYTES, TAG_BYTES } from "../src/core/crypto/aead";
import {
  ENVELOPE_HEADER_BYTES,
  ENVELOPE_VERSION_RAW,
  ENVELOPE_VERSION_ZSTD,
  EnvelopeError,
  aad,
  chunkAad,
  openEnvelope,
  sealEnvelope,
} from "../src/core/crypto/envelope";
import { deriveSubkey, type Domain } from "../src/core/crypto/hkdf";
import { bytesToHex, hexToBytes } from "../src/core/merge/hlc";

const encoder = new TextEncoder();
const vk = hexToBytes(fixture.vk);
type EnvelopeCase = (typeof fixture.cases)[number];

function envelopeCase(index: number): EnvelopeCase {
  const vector = fixture.cases[index];
  if (vector === undefined) throw new Error(`envelope.json: missing case ${index}`);
  return vector;
}

const objectCase = envelopeCase(0);
const chunkCase = envelopeCase(1);

function payloadOf(vector: EnvelopeCase): Uint8Array {
  const payloadHex = vector.payload_hex;
  return payloadHex === undefined ? encoder.encode(vector.payload ?? "") : hexToBytes(payloadHex);
}

/** A minimal valid zstd frame (one raw block): fzstd decodes only, and 0x02 bytes are never
 * compared, so the 0x02 read path needs a frame to decode. */
function rawZstdFrame(payload: Uint8Array): Uint8Array {
  const small = payload.length <= 255;
  const contentSizeLen = small ? 1 : 4;
  const out = new Uint8Array(4 + 1 + contentSizeLen + 3 + payload.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0xfd2fb528, true); // magic 28 B5 2F FD
  out[4] = small ? 0x20 : 0xa0; // single segment; 1- or 4-byte frame content size
  if (small) view.setUint8(5, payload.length);
  else view.setUint32(5, payload.length, true);
  const blockHeader = ((payload.length << 3) | 0x01) >>> 0; // last block, raw block type 0
  out[5 + contentSizeLen] = blockHeader & 0xff;
  out[6 + contentSizeLen] = (blockHeader >>> 8) & 0xff;
  out[7 + contentSizeLen] = (blockHeader >>> 16) & 0xff;
  out.set(payload, 8 + contentSizeLen);
  return out;
}

describe("envelope: layout and AAD contract", () => {
  it("has a 1 + 4 + 24 byte header and 24-byte nonces", () => {
    expect(ENVELOPE_HEADER_BYTES).toBe(1 + 4 + NONCE_BYTES);
    for (const vector of fixture.cases) expect(vector.nonce.length).toBe(NONCE_BYTES * 2);
  });

  it("builds the two AAD forms of the contract", () => {
    for (const vector of fixture.cases) {
      const chunkIndex = vector.chunk_index;
      if (chunkIndex === undefined) {
        expect(aad(vector.domain, vector.wire_id)).toBe(vector.aad);
      } else {
        expect(chunkAad(vector.wire_id, chunkIndex)).toBe(vector.aad);
        expect(chunkAad(vector.wire_id, chunkIndex)).not.toBe(aad(vector.domain, vector.wire_id));
      }
    }
    expect(chunkAad("abc", 7)).toBe("assets/abc/chunk/7");
    expect(() => chunkAad("abc", -1)).toThrow(EnvelopeError);
    expect(() => chunkAad("abc", 1.5)).toThrow(EnvelopeError);
  });
});

describe("envelope: exact v0x01 bytes", () => {
  for (const vector of fixture.cases) {
    it(vector.name, async () => {
      const key = await deriveSubkey(vk, vector.domain as Domain);
      expect(bytesToHex(key)).toBe(vector.key);
      const payload = payloadOf(vector);
      const nonce = hexToBytes(vector.nonce);

      const sealed = sealEnvelope(key, vector.key_epoch, vector.domain, vector.wire_id, payload, { nonce });
      expect(bytesToHex(sealed)).toBe(vector.envelope_hex);
      expect(sealed[0]).toBe(ENVELOPE_VERSION_RAW);
      expect(sealed.subarray(5, 5 + NONCE_BYTES)).toEqual(nonce);

      const opened = openEnvelope(key, sealed, vector.domain, vector.wire_id);
      expect(bytesToHex(opened.payload)).toBe(bytesToHex(payload));
      expect(opened.keyEpoch).toBe(vector.key_epoch);
      expect(opened.version).toBe(ENVELOPE_VERSION_RAW);
    });
  }

  it("seals the chunk case under the chunk AAD when asked for it", async () => {
    // envelope.json's chunk case carries aad "assets/<wire_id>/chunk/7" but its envelope_hex
    // was sealed with the plain "assets/<wire_id>" AAD — exactly what the Go and C++ runners
    // do, and why the aad field is only compared against chunkAad(). A chunk sealed under the
    // chunk AAD is a different blob, and it opens under the same option.
    const chunkIndex = chunkCase.chunk_index;
    if (chunkIndex === undefined) throw new Error("envelope.json: case 1 is not a chunk");
    const key = await deriveSubkey(vk, "assets");
    const nonce = hexToBytes(chunkCase.nonce);
    const payload = payloadOf(chunkCase);

    const chunkSealed = sealEnvelope(key, chunkCase.key_epoch, chunkCase.domain, chunkCase.wire_id, payload, {
      nonce,
      chunkIndex,
    });
    expect(bytesToHex(chunkSealed)).not.toBe(chunkCase.envelope_hex);
    const opened = openEnvelope(key, chunkSealed, chunkCase.domain, chunkCase.wire_id, { chunkIndex });
    expect(bytesToHex(opened.payload)).toBe(bytesToHex(payload));
    // ... and the chunk form is not readable as the object form.
    expect(() => openEnvelope(key, chunkSealed, chunkCase.domain, chunkCase.wire_id)).toThrow(AeadError);
  });

  it("only accepts the chunk form in the assets domain", async () => {
    const key = await deriveSubkey(vk, "objects");
    expect(() =>
      sealEnvelope(key, 1, "objects", objectCase.wire_id, new Uint8Array(1), { chunkIndex: 0 }),
    ).toThrow(EnvelopeError);
  });
});

describe("envelope: negatives fail closed", () => {
  const vector = objectCase;
  const domain = vector.domain;
  const wireId = vector.wire_id;

  async function sealVector(): Promise<{ key: Uint8Array; env: Uint8Array }> {
    const key = await deriveSubkey(vk, "objects");
    const env = sealEnvelope(key, vector.key_epoch, domain, wireId, payloadOf(vector), {
      nonce: hexToBytes(vector.nonce),
    });
    return { key, env };
  }

  async function otherEpochKey(): Promise<Uint8Array> {
    const otherVk = Uint8Array.from(vk);
    otherVk[0] = (otherVk[0] ?? 0) ^ 1;
    return deriveSubkey(otherVk, "objects");
  }

  it("rejects a changed ciphertext byte", async () => {
    const { key, env } = await sealVector();
    const tampered = Uint8Array.from(env);
    const last = tampered.length - 1;
    tampered[last] = (tampered[last] ?? 0) ^ 0x01;
    expect(() => openEnvelope(key, tampered, domain, wireId)).toThrow(AeadError);
  });

  it("rejects another epoch's subkey", async () => {
    const { env } = await sealVector();
    const otherKey = await otherEpochKey();
    expect(() => openEnvelope(otherKey, env, domain, wireId)).toThrow(AeadError);
  });

  it("rejects another blob's AAD", async () => {
    const { key, env } = await sealVector();
    expect(() => openEnvelope(key, env, domain, "ffffffffffffffff")).toThrow(AeadError);
    expect(() => openEnvelope(key, env, "ops", wireId)).toThrow(AeadError);
    expect(() => openEnvelope(key, env, "assets", wireId, { chunkIndex: 0 })).toThrow(AeadError);
  });

  it("rejects a short envelope", async () => {
    const { key, env } = await sealVector();
    const short = env.subarray(0, ENVELOPE_HEADER_BYTES - 1);
    expect(() => openEnvelope(key, short, domain, wireId)).toThrow(EnvelopeError);
    const noTag = env.subarray(0, ENVELOPE_HEADER_BYTES + TAG_BYTES - 1);
    expect(() => openEnvelope(key, noTag, domain, wireId)).toThrow(EnvelopeError);
    expect(() => openEnvelope(key, new Uint8Array(0), domain, wireId)).toThrow(EnvelopeError);
  });

  it("rejects an unknown version", async () => {
    const { key, env } = await sealVector();
    for (const version of [0x00, 0x03, 0xff]) {
      const tampered = Uint8Array.from(env);
      tampered[0] = version;
      expect(() => openEnvelope(key, tampered, domain, wireId)).toThrow(EnvelopeError);
    }
  });

  it("rejects a 0x02 envelope whose payload is not a zstd frame", async () => {
    const { key, env } = await sealVector();
    // The version byte is not authenticated (it is not in the AAD), so forging it gets past
    // the tag and dies on the frame's magic number.
    const forged = Uint8Array.from(env);
    forged[0] = ENVELOPE_VERSION_ZSTD;
    expect(() => openEnvelope(key, forged, domain, wireId)).toThrow(EnvelopeError);
  });

  it("leaves key_epoch in the clear: the reader selects the key by it", async () => {
    const { key, env } = await sealVector();
    const reEpoched = Uint8Array.from(env);
    reEpoched[4] = 9; // key_epoch 1 -> 9 (big endian, low byte)
    expect(openEnvelope(key, reEpoched, domain, wireId).keyEpoch).toBe(9);
    // ... and a reader that picks the epoch-9 subkey gets nothing.
    const otherKey = await otherEpochKey();
    expect(() => openEnvelope(otherKey, reEpoched, domain, wireId)).toThrow(AeadError);
  });

  it("rejects a bad nonce length and a key_epoch that is not a u32", async () => {
    const key = await deriveSubkey(vk, "objects");
    expect(() =>
      sealEnvelope(key, 1, domain, wireId, new Uint8Array(1), { nonce: new Uint8Array(12) }),
    ).toThrow(EnvelopeError);
    expect(() => sealEnvelope(key, 2 ** 32, domain, wireId, new Uint8Array(1))).toThrow(EnvelopeError);
    expect(() => sealEnvelope(key, -1, domain, wireId, new Uint8Array(1))).toThrow(EnvelopeError);
  });
});

describe("envelope: version 0x02 round trip (bytes are never compared)", () => {
  const zstdVk = hexToBytes(zstdFixture.vk_hex);

  for (const vector of zstdFixture.cases) {
    it(vector.name, async () => {
      const key = await deriveSubkey(zstdVk, vector.key_subkey as Domain);
      const payload = encoder.encode(vector.payload);
      const nonce = hexToBytes(vector.nonce_hex);

      // No zstd encoder is installed: this client seals 0x01, which the contract allows in
      // any domain, and the round trip still has to hold.
      const raw = sealEnvelope(key, vector.key_epoch, vector.domain, vector.wire_id, payload, { nonce });
      expect(raw[0]).toBe(ENVELOPE_VERSION_RAW);
      const openedRaw = openEnvelope(key, raw, vector.domain, vector.wire_id);
      expect(openedRaw.version).toBe(ENVELOPE_VERSION_RAW);
      expect(openedRaw.keyEpoch).toBe(vector.key_epoch);
      expect(openedRaw.payload).toEqual(payload);

      // The producer's 0x02 form: the same payload compressed before sealing, read back.
      const compressed = sealEnvelope(key, vector.key_epoch, vector.domain, vector.wire_id, rawZstdFrame(payload), {
        nonce,
      });
      compressed[0] = ENVELOPE_VERSION_ZSTD;
      const openedZstd = openEnvelope(key, compressed, vector.domain, vector.wire_id);
      expect(openedZstd.version).toBe(ENVELOPE_VERSION_ZSTD);
      expect(openedZstd.keyEpoch).toBe(vector.key_epoch);
      expect(new TextDecoder().decode(openedZstd.payload)).toBe(vector.payload);
    });
  }
});
