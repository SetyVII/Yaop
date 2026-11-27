// AEAD contract (spec/crypto.md §AEAD) against spec/fixtures/crypto/aead_xchacha20poly1305.json:
// HChaCha20 subkey (draft-irtf-cfrg-xchacha-03 §2.2.1) and the official §A.1 vector, plus the
// negatives: one changed byte in ciphertext, tag, AAD or key must fail authentication.

import { describe, expect, it } from "vitest";
import fixture from "../../spec/fixtures/crypto/aead_xchacha20poly1305.json";
import {
  AeadError,
  KEY_BYTES,
  NONCE_BYTES,
  TAG_BYTES,
  hchacha20,
  open,
  randomNonce,
  seal,
} from "../src/core/crypto/aead";
import { bytesToHex, hexToBytes } from "../src/core/merge/hlc";

const encoder = new TextEncoder();
const [vector] = fixture.cases;
if (vector === undefined) throw new Error("aead_xchacha20poly1305.json: no cases");

describe("hchacha20: the X of XChaCha20", () => {
  it("derives the official §2.2.1 subkey", () => {
    const subkey = hchacha20(hexToBytes(fixture.hchacha20.key_hex), hexToBytes(fixture.hchacha20.nonce_hex));
    expect(subkey.length).toBe(KEY_BYTES);
    expect(bytesToHex(subkey)).toBe(fixture.hchacha20.subkey_hex);
  });

  it("refuses a bad key or nonce length", () => {
    const key = hexToBytes(fixture.hchacha20.key_hex);
    const nonce = hexToBytes(fixture.hchacha20.nonce_hex);
    expect(() => hchacha20(key.subarray(0, 16), nonce)).toThrow(AeadError);
    expect(() => hchacha20(key, nonce.subarray(0, 8))).toThrow(AeadError);
  });
});

describe("xchacha20poly1305: the official draft §A.1 vector", () => {
  const key = hexToBytes(vector.key_hex);
  const nonce = hexToBytes(vector.nonce_hex);
  const aad = hexToBytes(vector.aad_hex);
  const plaintext = encoder.encode(vector.plaintext_ascii);
  const ciphertext = hexToBytes(vector.ciphertext_plus_tag_hex);

  it("encrypts to the exact ciphertext+tag", () => {
    expect(NONCE_BYTES).toBe(nonce.length);
    expect(ciphertext.length).toBe(plaintext.length + TAG_BYTES);
    expect(bytesToHex(seal(key, nonce, plaintext, aad))).toBe(vector.ciphertext_plus_tag_hex);
  });

  it("decrypts the vector back to the plaintext", () => {
    expect(new TextDecoder().decode(open(key, nonce, ciphertext, aad))).toBe(vector.plaintext_ascii);
  });
});

describe("xchacha20poly1305: negatives fail closed", () => {
  const key = hexToBytes(vector.key_hex);
  const nonce = hexToBytes(vector.nonce_hex);
  const aad = hexToBytes(vector.aad_hex);
  const ciphertext = hexToBytes(vector.ciphertext_plus_tag_hex);

  it("rejects a changed ciphertext byte", () => {
    const tampered = Uint8Array.from(ciphertext);
    tampered[3] = (tampered[3] ?? 0) ^ 0xff;
    expect(() => open(key, nonce, tampered, aad)).toThrow(AeadError);
  });

  it("rejects a changed tag byte", () => {
    const tampered = Uint8Array.from(ciphertext);
    const last = tampered.length - 1;
    tampered[last] = (tampered[last] ?? 0) ^ 0x01;
    expect(() => open(key, nonce, tampered, aad)).toThrow(AeadError);
  });

  it("rejects a changed AAD byte", () => {
    const tampered = Uint8Array.from(aad);
    tampered[0] = (tampered[0] ?? 0) ^ 0x01;
    expect(() => open(key, nonce, ciphertext, tampered)).toThrow(AeadError);
    expect(() => open(key, nonce, ciphertext, encoder.encode("other-aad"))).toThrow(AeadError);
  });

  it("rejects a changed key byte", () => {
    const tampered = Uint8Array.from(key);
    tampered[0] = (tampered[0] ?? 0) ^ 0x01;
    expect(() => open(tampered, nonce, ciphertext, aad)).toThrow(AeadError);
  });

  it("rejects a ciphertext shorter than the tag and bad key/nonce sizes", () => {
    expect(() => open(key, nonce, ciphertext.subarray(0, TAG_BYTES - 1), aad)).toThrow(AeadError);
    expect(() => open(key.subarray(0, 16), nonce, ciphertext, aad)).toThrow(AeadError);
    expect(() => seal(key, nonce.subarray(0, 12), new Uint8Array(1), aad)).toThrow(AeadError);
  });
});

describe("xchacha20poly1305: production nonces are random", () => {
  it("never repeats a nonce and round-trips", () => {
    const key = hexToBytes(vector.key_hex);
    const aad = encoder.encode("objects/wireid");
    const plaintext = encoder.encode("payload de producción");
    const first = randomNonce();
    const second = randomNonce();
    expect(first.length).toBe(NONCE_BYTES);
    expect(bytesToHex(first)).not.toBe(bytesToHex(second));
    const sealed = seal(key, first, plaintext, aad);
    expect(bytesToHex(open(key, first, sealed, aad))).toBe(bytesToHex(plaintext));
    expect(bytesToHex(seal(key, first, plaintext, aad))).toBe(bytesToHex(sealed));
  });
});
