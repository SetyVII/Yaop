// Pairing transcript (spec/crypto.md §Pairing) against spec/fixtures/crypto/pairing_transcript.json:
// the whole exchange replayed step by step, every intermediate value byte-exact.

import { describe, expect, it } from "vitest";
import fixture from "../../spec/fixtures/crypto/pairing_transcript.json";
import setupFixture from "../../spec/fixtures/crypto/setup_qr.json";
import { AeadError } from "../src/core/crypto/aead";
import { sealEnvelope } from "../src/core/crypto/envelope";
import {
  PAIRING_QR_VERSION,
  PAIRING_SALT,
  PairingError,
  decodePairingQr,
  decodePublicKey,
  encodePairingQr,
  encodePublicKey,
  newEphemeralPrivateKey,
  newPairingId,
  openPairingVk,
  pairingEnrollKey,
  pairingShortCode,
  pairingVkKey,
  publicKeyFromPrivate,
  sealPairingVk,
  x25519Shared,
} from "../src/core/crypto/pairing";
import { bytesToHex, hexToBytes } from "../src/core/merge/hlc";

type Step = (typeof fixture.steps)[number];
const steps = new Map<number, Step>(fixture.steps.map((step) => [step.n, step]));

function step(n: number): Step {
  const found = steps.get(n);
  if (found === undefined) throw new Error(`pairing_transcript.json: missing step ${n}`);
  return found;
}

function text(value: string | undefined, what: string): string {
  if (value === undefined) throw new Error(`pairing_transcript.json: missing ${what}`);
  return value;
}

const s1 = step(1);
const s2 = step(2);
const s3 = step(3);
const s4 = step(4);
const s5 = step(5);
const s6 = step(6);
const s7 = step(7);
const qrJson = text(s2.qr_json, "step 2 qr_json");

function qrObject(): Record<string, unknown> {
  return JSON.parse(qrJson) as Record<string, unknown>;
}

describe("pairing: the QR payload", () => {
  it("is compact JSON with the keys in contract order", () => {
    expect(Object.keys(qrObject())).toEqual(["v", "server_url", "tls_fp", "eph_pub", "pairing_id"]);
    expect(qrJson).not.toMatch(/ /);
    expect(PAIRING_QR_VERSION).toBe(1);
  });

  it("decodes to the contract fields and re-encodes byte for byte", () => {
    const decoded = decodePairingQr(qrJson);
    expect(decoded.ephPub).toBe(text(s1.pub_a_b64url, "step 1 pub_a_b64url"));
    expect(decoded.pairingId).toBe(text(s6.pairing_id, "step 6 pairing_id"));
    expect(decoded.tlsFp).toBe(text(s2.tls_fp_sha256_of_spki_der, "step 2 tls_fp"));
    expect(decoded.serverUrl.length).toBeGreaterThan(0);
    expect(encodePairingQr(decoded)).toBe(qrJson);
  });

  it("refuses anything that is not exactly this payload", () => {
    expect(() => decodePairingQr("yaop")).toThrow();
    expect(() => decodePairingQr("[]")).toThrow();
    expect(() => decodePairingQr(`{"v":1}`)).toThrow();
    expect(() => decodePairingQr(JSON.stringify({ ...qrObject(), v: 2 }))).toThrow();
    expect(() => decodePairingQr(JSON.stringify({ ...qrObject(), extra: 1 }))).toThrow();
    expect(() => decodePairingQr(JSON.stringify({ ...qrObject(), tls_fp: "" }))).toThrow();
    expect(() => decodePairingQr(JSON.stringify({ ...qrObject(), server_url: "" }))).toThrow();

    const { eph_pub: ephPub, pairing_id: pairingId, tls_fp: tlsFp, ...withoutEph } = qrObject();
    expect(ephPub).toBeDefined();
    expect(() => decodePairingQr(JSON.stringify(withoutEph))).toThrow();
    expect(() => decodePairingQr(JSON.stringify({ ...qrObject(), eph_pub: `${String(ephPub).slice(1)}` }))).toThrow();
    expect(() => decodePairingQr(JSON.stringify({ ...qrObject(), eph_pub: "not-base64url!" }))).toThrow();
    expect(() => decodePairingQr(JSON.stringify({ ...qrObject(), pairing_id: String(pairingId).toUpperCase() }))).toThrow();
    expect(() => decodePairingQr(JSON.stringify({ ...qrObject(), pairing_id: String(pairingId).slice(2) }))).toThrow();
    expect(() => decodePairingQr(JSON.stringify({ ...qrObject(), tls_fp: String(tlsFp).toUpperCase() }))).toThrow();
  });

  it("is not a setup QR, and a setup QR is not a pairing QR", () => {
    expect(() => decodePairingQr(setupFixture.encode.qr_json)).toThrow();
  });
});

describe("pairing: the X25519 exchange", () => {
  it("derives both ephemeral public keys", () => {
    expect(bytesToHex(publicKeyFromPrivate(hexToBytes(text(s1.priv_a, "step 1 priv_a"))))).toBe(
      text(s1.pub_a, "step 1 pub_a"),
    );
    expect(bytesToHex(publicKeyFromPrivate(hexToBytes(text(s3.priv_b, "step 3 priv_b"))))).toBe(
      text(s3.pub_b, "step 3 pub_b"),
    );
  });

  it("serializes public keys as base64url without padding", () => {
    expect(encodePublicKey(hexToBytes(text(s1.pub_a, "step 1 pub_a")))).toBe(
      text(s1.pub_a_b64url, "step 1 pub_a_b64url"),
    );
    expect(encodePublicKey(hexToBytes(text(s3.pub_b, "step 3 pub_b")))).toBe(
      text(s3.pub_b_b64url, "step 3 pub_b_b64url"),
    );
    for (const step of [s1, s3]) {
      const pub = text(step.pub_a ?? step.pub_b, "public key");
      expect(bytesToHex(decodePublicKey(encodePublicKey(hexToBytes(pub))))).toBe(pub);
    }
  });

  it("gives both devices the same shared secret", () => {
    const pubA = hexToBytes(text(s1.pub_a, "step 1 pub_a"));
    const pubB = hexToBytes(text(s3.pub_b, "step 3 pub_b"));
    const sharedA = x25519Shared(hexToBytes(text(s1.priv_a, "step 1 priv_a")), pubB);
    const sharedB = x25519Shared(hexToBytes(text(s3.priv_b, "step 3 priv_b")), pubA);
    expect(bytesToHex(sharedA)).toBe(text(s4.shared_hex, "step 4 shared_hex"));
    expect(bytesToHex(sharedB)).toBe(text(s4.shared_hex, "step 4 shared_hex"));
  });

  it("generates fresh ephemeral material", () => {
    const first = newEphemeralPrivateKey();
    const second = newEphemeralPrivateKey();
    expect(first.length).toBe(32);
    expect(bytesToHex(first)).not.toBe(bytesToHex(second));
    expect(publicKeyFromPrivate(first).length).toBe(32);

    const pairingId = newPairingId();
    expect(pairingId).toMatch(/^[0-9a-f]{32}$/);
    expect(newPairingId()).not.toBe(pairingId);
  });

  it("refuses keys that are not 32 bytes", () => {
    const pubA = hexToBytes(text(s1.pub_a, "step 1 pub_a"));
    expect(() => x25519Shared(new Uint8Array(16), pubA)).toThrow(PairingError);
    expect(() => x25519Shared(new Uint8Array(32), new Uint8Array(16))).toThrow(PairingError);
    expect(() => decodePublicKey("AAAA")).toThrow(PairingError);
  });
});

describe("pairing: the 6-digit code and the derived keys", () => {
  const shared = hexToBytes(text(s4.shared_hex, "step 4 shared_hex"));

  it("shows the code of the transcript", async () => {
    const code = await pairingShortCode(shared);
    expect(code).toBe(text(s5.short_code, "step 5 short_code"));
    expect(code).toMatch(/^[0-9]{6}$/);
  });

  it("derives the vk transfer key", async () => {
    expect(bytesToHex(await pairingVkKey(shared))).toBe(text(s6.vk_transfer_key, "step 6 vk_transfer_key"));
  });

  it("derives an enroll key independent of the vk transfer key", async () => {
    const enrollKey = await pairingEnrollKey(shared);
    expect(enrollKey).toBe(text(s7.enroll_key, "step 7 enroll_key"));
    expect(enrollKey).toMatch(/^[0-9a-f]{64}$/);
    expect(enrollKey).not.toBe(bytesToHex(await pairingVkKey(shared)));
    expect(PAIRING_SALT).toBe("yaop-pairing/1");
  });
});

describe("pairing: the wrapped VK", () => {
  const shared = hexToBytes(text(s4.shared_hex, "step 4 shared_hex"));
  const pairingId = text(s6.pairing_id, "step 6 pairing_id");
  const vk = hexToBytes(text(s6.vk, "step 6 vk"));
  const envelope = hexToBytes(text(s6.envelope_v1_hex, "step 6 envelope_v1_hex"));

  it("opens the transcript envelope to the vault key of epoch 1", async () => {
    const opened = await openPairingVk(shared, pairingId, envelope);
    expect(bytesToHex(opened.vk)).toBe(text(s6.vk, "step 6 vk"));
    expect(opened.keyEpoch).toBe(1);
  });

  it("seals byte for byte with the fixture nonce, AAD pairing/<pairing_id>", async () => {
    expect(text(s6.aad, "step 6 aad")).toBe(`pairing/${pairingId}`);
    const sealed = await sealPairingVk(shared, pairingId, vk, 1, hexToBytes(text(s6.nonce, "step 6 nonce")));
    expect(bytesToHex(sealed)).toBe(text(s6.envelope_v1_hex, "step 6 envelope_v1_hex"));
    expect(sealed[0]).toBe(0x01);
  });

  it("rejects another pairing id, another secret or a non-VK payload", async () => {
    await expect(openPairingVk(shared, "0".repeat(32), envelope)).rejects.toThrow(AeadError);
    const otherShared = Uint8Array.from(shared);
    otherShared[0] = (otherShared[0] ?? 0) ^ 1;
    await expect(openPairingVk(otherShared, pairingId, envelope)).rejects.toThrow(AeadError);
    // A 16-byte payload under the right key and AAD opens, but is not a vault key.
    const shortVk = sealEnvelope(await pairingVkKey(shared), 1, "pairing", pairingId, vk.subarray(0, 16));
    await expect(openPairingVk(shared, pairingId, shortVk)).rejects.toThrow(PairingError);
    await expect(sealPairingVk(shared, pairingId, vk.subarray(0, 16), 1)).rejects.toThrow(PairingError);
    expect(() => encodePairingQr({ ...decodePairingQr(qrJson), pairingId: "xyz" })).toThrow(PairingError);
  });

  it("keeps the pairing id and the VK on the contract's wire shapes", () => {
    expect(pairingId).toMatch(/^[0-9a-f]{32}$/);
    expect(vk.length).toBe(32);
    expect(envelope[0]).toBe(0x01);
  });
});
