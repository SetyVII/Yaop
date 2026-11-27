// The envelope (spec/crypto.md §Envelope): every blob that leaves a YAOP device.
//
//   version(1) | key_epoch(u32 BE) | nonce(24) | ciphertext+tag
//
// - Version 0x01: the payload inside is the data as-is; always valid in any domain.
// - Version 0x02: the payload is a zstd frame (production: level 3, produced before
//   encrypting). Only the consumer side is implemented here: fzstd decodes, it does not
//   compress, so this client seals 0x01 — which the contract allows in any domain — and
//   opens both.
// - The AAD is the exact identity of the blob: "<domain>/<wire_id>", or
//   "assets/<wire_id>/chunk/<n>" for an asset chunk (pass `chunkIndex`). A chunk cannot be
//   sealed under its object's identity by accident: the chunk form requires the option and
//   the "assets" domain.
// - key_epoch travels in clear (the server orders epochs with it) but is protected by the
//   key choice: opening with another epoch's subkey fails authentication. It is not part of
//   the AAD, so the reader must select the key by the declared epoch.
// - Fail closed: a short envelope, an unknown version, a bad tag, or a 0x02 whose plaintext
//   is not a zstd frame all throw. Flipping the version byte only makes the payload parse
//   fail.
//
// Reference: server/internal/simclient/envelope.go.

import { decompress } from "fzstd";
import { NONCE_BYTES, TAG_BYTES, open as openAead, randomNonce, seal as sealAead } from "./aead";

export const ENVELOPE_VERSION_RAW = 0x01;
export const ENVELOPE_VERSION_ZSTD = 0x02;
export type EnvelopeVersion = typeof ENVELOPE_VERSION_RAW | typeof ENVELOPE_VERSION_ZSTD;

/** version(1) + key_epoch(4) + nonce(24). */
export const ENVELOPE_HEADER_BYTES = 1 + 4 + NONCE_BYTES;
const MAX_KEY_EPOCH = 0xffffffff;
const STREAM_DOMAIN = "assets";
const encoder = new TextEncoder();

/** Malformed envelope: too short, unknown version or a payload that is not a zstd frame. */
export class EnvelopeError extends Error {
  constructor(reason: string) {
    super(`envelope: ${reason}`);
    this.name = "EnvelopeError";
  }
}

export interface OpenedEnvelope {
  payload: Uint8Array;
  keyEpoch: number;
  version: EnvelopeVersion;
}

export interface SealOptions {
  /** Fixed 24-byte nonce for byte-exact vectors; production omits it (random). */
  nonce?: Uint8Array;
  /** Seal an asset chunk: the AAD becomes chunkAad(wireId, chunkIndex). */
  chunkIndex?: number;
}

export interface OpenOptions {
  /** The chunk the blob is, when it is an asset chunk. */
  chunkIndex?: number;
}

/** AAD of a domain blob: "<domain>/<wire_id>". */
export function aad(domain: string, wireId: string): string {
  return `${domain}/${wireId}`;
}

/** AAD of an asset chunk: "assets/<wire_id>/chunk/<n>", n in decimal ASCII without padding. */
export function chunkAad(wireId: string, chunkIndex: number): string {
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
    throw new EnvelopeError(`chunk index must be a non-negative integer, has ${chunkIndex}`);
  }
  return `${aad(STREAM_DOMAIN, wireId)}/chunk/${chunkIndex}`;
}

/** Seals one payload into the full envelope bytes under a domain subkey. */
export function sealEnvelope(
  key: Uint8Array,
  keyEpoch: number,
  domain: string,
  wireId: string,
  payload: Uint8Array,
  options: SealOptions = {},
): Uint8Array {
  if (!Number.isInteger(keyEpoch) || keyEpoch < 0 || keyEpoch > MAX_KEY_EPOCH) {
    throw new EnvelopeError(`key_epoch must be a u32, has ${keyEpoch}`);
  }
  const nonce = options.nonce ?? randomNonce();
  if (nonce.length !== NONCE_BYTES) {
    throw new EnvelopeError(`nonce must be ${NONCE_BYTES} bytes, has ${nonce.length}`);
  }
  const blobAad = aadOf(domain, wireId, options.chunkIndex);
  const ciphertext = sealAead(key, nonce, payload, encoder.encode(blobAad));
  const out = new Uint8Array(ENVELOPE_HEADER_BYTES + ciphertext.length);
  out[0] = ENVELOPE_VERSION_RAW; // no zstd encoder: 0x01 is always valid (spec §Envelope)
  new DataView(out.buffer).setUint32(1, keyEpoch, false);
  out.set(nonce, 5);
  out.set(ciphertext, ENVELOPE_HEADER_BYTES);
  return out;
}

/**
 * Authenticates, decrypts and (0x02) decompresses an envelope. The caller picks `key` from
 * the epoch it expects and names the same blob it sealed; anything else fails authentication.
 */
export function openEnvelope(
  key: Uint8Array,
  envelope: Uint8Array,
  domain: string,
  wireId: string,
  options: OpenOptions = {},
): OpenedEnvelope {
  if (envelope.length < ENVELOPE_HEADER_BYTES + TAG_BYTES) {
    throw new EnvelopeError(
      `short (${envelope.length} bytes, minimum ${ENVELOPE_HEADER_BYTES + TAG_BYTES})`,
    );
  }
  const version = envelope[0];
  if (version !== ENVELOPE_VERSION_RAW && version !== ENVELOPE_VERSION_ZSTD) {
    throw new EnvelopeError(`unknown version 0x${(version ?? 0).toString(16).padStart(2, "0")}`);
  }
  const view = new DataView(envelope.buffer, envelope.byteOffset, envelope.byteLength);
  const keyEpoch = view.getUint32(1, false);
  const nonce = envelope.subarray(5, 5 + NONCE_BYTES);
  const ciphertext = envelope.subarray(ENVELOPE_HEADER_BYTES);
  const blobAad = aadOf(domain, wireId, options.chunkIndex);
  const plain = openAead(key, nonce, ciphertext, encoder.encode(blobAad));
  if (version === ENVELOPE_VERSION_ZSTD) {
    return { payload: unzstd(plain), keyEpoch, version };
  }
  return { payload: plain, keyEpoch, version };
}

/** The two AAD forms of the contract, chosen by whether the blob is a chunk. */
function aadOf(domain: string, wireId: string, chunkIndex: number | undefined): string {
  if (chunkIndex === undefined) return aad(domain, wireId);
  if (domain !== STREAM_DOMAIN) {
    throw new EnvelopeError(`chunk AAD belongs to the "${STREAM_DOMAIN}" domain, got "${domain}"`);
  }
  return chunkAad(wireId, chunkIndex);
}

function unzstd(frame: Uint8Array): Uint8Array {
  try {
    return decompress(frame);
  } catch (cause) {
    throw new EnvelopeError(`zstd: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}
