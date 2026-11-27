// Pairing a new device (spec/crypto.md §Pairing): the VK never travels in clear.
//
//   1. device A generates an ephemeral X25519 pair and shows the QR
//   2. the QR is exactly {"v":1,"server_url":…,"tls_fp":…,"eph_pub":…,"pairing_id":…}
//      (UTF-8, compact, keys in that order; eph_pub is base64url without padding)
//   3. device B scans it, generates its own ephemeral pair and answers with its public key
//   4. both derive shared = X25519(own_priv, other_pub)
//   5. both show 6 digits: big-endian u32 of HKDF(shared, "yaop-pairing/1", "short-code")
//      [0:4] mod 10^6, zero padded
//   6. A seals the VK with vk_key = HKDF(…, "vk-transfer") in a version 0x01 envelope,
//      AAD "pairing/<pairing_id>", and B opens it
//   7. both derive enroll_key = HKDF(…, "enroll") as lowercase hex for B's device token
//
// All values are the ones the reference replays in spec/fixtures/crypto/pairing_transcript.
//
// Reference: server/internal/simclient/pairing.go.

import { x25519 } from "@noble/curves/ed25519.js";
import { ENTROPY_BYTES } from "./bip39";
import { ENVELOPE_VERSION_RAW, openEnvelope, sealEnvelope } from "./envelope";
import { hkdfSha256 } from "./hkdf";
import { bytesToHex } from "../merge/hlc";

export const PAIRING_SALT = "yaop-pairing/1";
export const PAIRING_QR_VERSION = 1;
export const PAIRING_DOMAIN = "pairing";
export const PAIRING_ID_HEX_CHARS = 32;
export const PUBLIC_KEY_BYTES = 32;
/** base64url of 32 bytes without padding: 43 chars. */
export const PUBLIC_KEY_CHARS = 43;
export const TLS_FP_HEX_CHARS = 64;

const SHORT_CODE_INFO = "short-code";
const VK_TRANSFER_INFO = "vk-transfer";
const ENROLL_INFO = "enroll";
const SHORT_CODE_MODULUS = 1_000_000;
const QR_KEYS = ["v", "server_url", "tls_fp", "eph_pub", "pairing_id"] as const;

/** Invalid pairing material: bad key, wrong envelope or failed authentication. */
export class PairingError extends Error {
  constructor(reason: string) {
    super(`pairing: ${reason}`);
    this.name = "PairingError";
  }
}

/** The scanned text is not the QR payload the contract defines (shared with the setup QR). */
export class QrError extends Error {
  constructor(reason: string) {
    super(`qr: ${reason}`);
    this.name = "QrError";
  }
}

export interface PairingQrPayload {
  serverUrl: string;
  tlsFp: string;
  ephPub: string;
  pairingId: string;
}

/** The QR content: compact JSON, keys in contract order, `v` always 1. */
export function encodePairingQr(qr: PairingQrPayload): string {
  checkPairingPayload(qr);
  return (
    `{"v":${PAIRING_QR_VERSION}` +
    `,"server_url":${JSON.stringify(qr.serverUrl)}` +
    `,"tls_fp":${JSON.stringify(qr.tlsFp)}` +
    `,"eph_pub":${JSON.stringify(qr.ephPub)}` +
    `,"pairing_id":${JSON.stringify(qr.pairingId)}}`
  );
}

/**
 * Strict decode: version 1, exactly the 5 contract keys, non-empty URL, 64 lowercase hex
 * tls_fp, 32-byte base64url public key, 32 lowercase hex chars pairing_id.
 */
export function decodePairingQr(text: string): PairingQrPayload {
  const obj = parseQrObject(text, QR_KEYS);
  if (obj.v !== PAIRING_QR_VERSION) {
    throw new PairingError(`unsupported QR version ${JSON.stringify(obj.v)}`);
  }
  const payload: PairingQrPayload = {
    serverUrl: requireString(obj.server_url, "server_url"),
    tlsFp: requireString(obj.tls_fp, "tls_fp"),
    ephPub: requireString(obj.eph_pub, "eph_pub"),
    pairingId: requireString(obj.pairing_id, "pairing_id"),
  };
  checkPairingPayload(payload);
  return payload;
}

/** 32-byte X25519 public key → base64url without padding (the QR form). */
export function encodePublicKey(publicKey: Uint8Array): string {
  if (publicKey.length !== PUBLIC_KEY_BYTES) {
    throw new PairingError(`public key must be ${PUBLIC_KEY_BYTES} bytes, has ${publicKey.length}`);
  }
  let binary = "";
  for (const byte of publicKey) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Base64url without padding → 32-byte X25519 public key. */
export function decodePublicKey(text: string): Uint8Array {
  if (text.length !== PUBLIC_KEY_CHARS || !/^[A-Za-z0-9_-]+$/.test(text)) {
    throw new PairingError(`public key must be ${PUBLIC_KEY_CHARS} base64url chars, got "${text}"`);
  }
  let binary: string;
  try {
    binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=");
  } catch {
    throw new PairingError(`public key is not base64url: "${text}"`);
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  if (out.length !== PUBLIC_KEY_BYTES) {
    throw new PairingError(`public key must be ${PUBLIC_KEY_BYTES} bytes, has ${out.length}`);
  }
  return out;
}

/** Step 1: a fresh ephemeral X25519 scalar, never persisted and never reused. */
export function newEphemeralPrivateKey(): Uint8Array {
  return new Uint8Array(x25519.utils.randomSecretKey());
}

/** Step 2: 16 random bytes in lowercase hex, the id of one pairing transaction. */
export function newPairingId(): string {
  return bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(PAIRING_ID_HEX_CHARS / 2)));
}

/** The public half of an ephemeral X25519 scalar. */
export function publicKeyFromPrivate(privateKey: Uint8Array): Uint8Array {
  checkPrivateKey(privateKey);
  return new Uint8Array(x25519.getPublicKey(privateKey));
}

/** shared = X25519(own private, peer public): 32 bytes, never leaves the pair. */
export function x25519Shared(privateKey: Uint8Array, peerPublicKey: Uint8Array): Uint8Array {
  checkPrivateKey(privateKey);
  if (peerPublicKey.length !== PUBLIC_KEY_BYTES) {
    throw new PairingError(`peer public key must be ${PUBLIC_KEY_BYTES} bytes, has ${peerPublicKey.length}`);
  }
  try {
    return new Uint8Array(x25519.getSharedSecret(privateKey, peerPublicKey));
  } catch (cause) {
    throw new PairingError(`x25519: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

/** The 6 digits both devices show for the human to compare. */
export async function pairingShortCode(shared: Uint8Array): Promise<string> {
  const head = await hkdfSha256(shared, PAIRING_SALT, SHORT_CODE_INFO, 4);
  const value = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(0, false);
  return String(value % SHORT_CODE_MODULUS).padStart(6, "0");
}

/** The 32-byte key that wraps the VK for transfer. */
export function pairingVkKey(shared: Uint8Array): Promise<Uint8Array> {
  return hkdfSha256(shared, PAIRING_SALT, VK_TRANSFER_INFO, 32);
}

/**
 * The key B redeems for its own server token, as lowercase hex. Independent of the vk key,
 * so showing it to the server reveals nothing about the VK.
 */
export async function pairingEnrollKey(shared: Uint8Array): Promise<string> {
  return bytesToHex(await hkdfSha256(shared, PAIRING_SALT, ENROLL_INFO, 32));
}

/** Wraps the VK of the given epoch: envelope 0x01, AAD "pairing/<pairing_id>". */
export async function sealPairingVk(
  shared: Uint8Array,
  pairingId: string,
  vk: Uint8Array,
  keyEpoch: number,
  nonce?: Uint8Array,
): Promise<Uint8Array> {
  if (!isLowerHex(pairingId, PAIRING_ID_HEX_CHARS)) {
    throw new PairingError(`pairing_id must be ${PAIRING_ID_HEX_CHARS} lowercase hex chars`);
  }
  if (vk.length !== ENTROPY_BYTES) {
    throw new PairingError(`vk must be ${ENTROPY_BYTES} bytes, has ${vk.length}`);
  }
  return sealEnvelope(await pairingVkKey(shared), keyEpoch, PAIRING_DOMAIN, pairingId, vk, { nonce });
}

/** Unwraps the transferred VK; throws if the envelope is not a raw 0x01 or the VK is not 32 bytes. */
export async function openPairingVk(
  shared: Uint8Array,
  pairingId: string,
  envelope: Uint8Array,
): Promise<{ vk: Uint8Array; keyEpoch: number }> {
  const opened = openEnvelope(await pairingVkKey(shared), envelope, PAIRING_DOMAIN, pairingId);
  if (opened.version !== ENVELOPE_VERSION_RAW) {
    throw new PairingError(`vk envelope must be version 0x01, got 0x${opened.version.toString(16)}`);
  }
  if (opened.payload.length !== ENTROPY_BYTES) {
    throw new PairingError(`vk must be ${ENTROPY_BYTES} bytes, has ${opened.payload.length}`);
  }
  return { vk: opened.payload, keyEpoch: opened.keyEpoch };
}

/** `chars` lowercase hex chars (the tls_fp and pairing_id rules, shared with the setup QR). */
export function isLowerHex(value: string, chars: number): boolean {
  return value.length === chars && /^[0-9a-f]+$/.test(value);
}

/** Parses a QR payload that must be a JSON object carrying exactly `keys`. */
export function parseQrObject(text: string, keys: readonly string[]): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new QrError("not JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new QrError("must be a JSON object");
  }
  const obj = parsed as Record<string, unknown>;
  const present = Object.keys(obj);
  if (present.length !== keys.length) {
    throw new QrError(`must have exactly ${keys.length} keys (${keys.join(",")}), has ${present.length}`);
  }
  for (const key of keys) {
    if (!Object.hasOwn(obj, key)) throw new QrError(`missing "${key}"`);
  }
  return obj;
}

/** A required non-empty string field of a QR payload. */
export function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new QrError(`"${field}" must be a non-empty string`);
  }
  return value;
}

/** The field rules of the pairing QR, on encode and on decode. */
function checkPairingPayload(qr: PairingQrPayload): void {
  if (qr.serverUrl.length === 0) throw new PairingError("server_url must not be empty");
  if (!isLowerHex(qr.tlsFp, TLS_FP_HEX_CHARS)) {
    throw new PairingError(`tls_fp must be ${TLS_FP_HEX_CHARS} lowercase hex chars`);
  }
  decodePublicKey(qr.ephPub);
  if (!isLowerHex(qr.pairingId, PAIRING_ID_HEX_CHARS)) {
    throw new PairingError(`pairing_id must be ${PAIRING_ID_HEX_CHARS} lowercase hex chars`);
  }
}

function checkPrivateKey(privateKey: Uint8Array): void {
  if (privateKey.length !== PUBLIC_KEY_BYTES) {
    throw new PairingError(`private key must be ${PUBLIC_KEY_BYTES} bytes, has ${privateKey.length}`);
  }
}
