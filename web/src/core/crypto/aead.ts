// AEAD XChaCha20-Poly1305 (spec/crypto.md §AEAD, draft-irtf-cfrg-xchacha-03):
//
//   subkey = HChaCha20(key, nonce[0:16])
//   ChaCha20-Poly1305 (RFC 8439) with key = subkey and nonce = 0x00000000 || nonce[16:24]
//
// The key is always a domain subkey (never the VK, never a passphrase). The nonce is 24
// random bytes per envelope: reusing one with the same key breaks Poly1305, so production
// always calls `randomNonce()`. `seal`/`open` take the nonce explicitly so the vectors of
// spec/fixtures/crypto stay reproducible byte for byte.
//
// Both halves come from @noble/ciphers (audited): `hchacha` for the subkey and
// `chacha20poly1305` for RFC 8439. Composing them here is what libsodium's
// crypto_aead_xchacha20poly1305_ietf does, and it keeps the HChaCha20 step testable on its
// own against the draft's §2.2.1 vector.
//
// Reference: server/internal/simclient/aead.go.

import { chacha20poly1305, hchacha } from "@noble/ciphers/chacha.js";

export const KEY_BYTES = 32;
export const NONCE_BYTES = 24;
export const TAG_BYTES = 16;
const HCHACHA_NONCE_BYTES = 16;

/** Authentication failed: wrong key/nonce/AAD, tampered bytes or another key epoch. */
export class AeadError extends Error {
  constructor(reason = "authentication failed") {
    super(`aead: ${reason}`);
    this.name = "AeadError";
  }
}

/** The "expand 32-byte k" constants as 32-bit words (as the ChaCha state wants them). */
const SIGMA = new Uint32Array([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]);

/**
 * HChaCha20 subkey: the "X" of XChaCha20 (draft-irtf-cfrg-xchacha-03 §2.2). Key and nonce
 * travel as words, and @noble/ciphers normalises the word order, so a machine-endian
 * `Uint32Array` view of an aligned copy is the portable way in and out.
 */
export function hchacha20(key: Uint8Array, noncePrefix: Uint8Array): Uint8Array {
  checkLength(key, KEY_BYTES, "key");
  checkLength(noncePrefix, HCHACHA_NONCE_BYTES, "HChaCha20 nonce");
  const out = new Uint32Array(KEY_BYTES / 4);
  hchacha(SIGMA, wordsOf(key), wordsOf(noncePrefix), out);
  return new Uint8Array(out.buffer, 0, KEY_BYTES);
}

/** Encrypts `plaintext`, returning ciphertext || tag (16-byte Poly1305 tag appended). */
export function seal(
  key: Uint8Array,
  nonce: Uint8Array,
  plaintext: Uint8Array,
  aad: Uint8Array,
): Uint8Array {
  checkLength(key, KEY_BYTES, "key");
  checkLength(nonce, NONCE_BYTES, "nonce");
  return aead(key, nonce, aad).encrypt(plaintext);
}

/** Authenticates and decrypts `ciphertext` (ciphertext || tag); throws `AeadError`. */
export function open(
  key: Uint8Array,
  nonce: Uint8Array,
  ciphertext: Uint8Array,
  aad: Uint8Array,
): Uint8Array {
  checkLength(key, KEY_BYTES, "key");
  checkLength(nonce, NONCE_BYTES, "nonce");
  if (ciphertext.length < TAG_BYTES) {
    throw new AeadError(`ciphertext shorter than the ${TAG_BYTES}-byte tag`);
  }
  try {
    return aead(key, nonce, aad).decrypt(ciphertext);
  } catch {
    throw new AeadError("authentication failed (key, nonce, AAD or tampered bytes)");
  }
}

/** A fresh 24-byte nonce. Never a counter: 192 bits make collisions negligible. */
export function randomNonce(): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
}

function aead(
  key: Uint8Array,
  nonce: Uint8Array,
  aad: Uint8Array,
): ReturnType<typeof chacha20poly1305> {
  const nonce12 = new Uint8Array(12); // 0x00000000 || nonce[16:24]
  nonce12.set(nonce.subarray(HCHACHA_NONCE_BYTES), 4);
  return chacha20poly1305(hchacha20(key, nonce.subarray(0, HCHACHA_NONCE_BYTES)), nonce12, aad);
}

function wordsOf(bytes: Uint8Array): Uint32Array {
  const aligned = new Uint8Array(bytes); // copy: the view needs a 4-byte-aligned buffer
  return new Uint32Array(aligned.buffer, 0, bytes.length / 4);
}

function checkLength(bytes: Uint8Array, want: number, what: string): void {
  if (bytes.length !== want) throw new AeadError(`${what} must be ${want} bytes, has ${bytes.length}`);
}
