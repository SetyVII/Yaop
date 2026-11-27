/// <reference types="vite/client" />
// BIP39 contract (spec/crypto.md §BIP39) against spec/fixtures/crypto/bip39.json.
// The phrase IS the VK: 256 bits of entropy, standard SHA-256 checksum, 24 words.

import { describe, expect, it } from "vitest";
import fixture from "../../spec/fixtures/crypto/bip39.json";
import raw from "../../spec/fixtures/crypto/bip39_english.txt?raw";
import {
  Bip39Error,
  ENTROPY_BYTES,
  PHRASE_WORDS,
  bip39Seed,
  createBip39,
  parseWordlist,
} from "../src/core/crypto/bip39";
import { BIP39_WORDLIST, bip39 } from "../src/core/crypto/wordlist";
import { bytesToHex, hexToBytes } from "../src/core/merge/hlc";

const words = parseWordlist(raw);
const encoder = new TextEncoder();

/** `"word not in the list"` -> /word.*not.*in.*the.*list/ (the error may add detail). */
function wordsInOrder(text: string): RegExp {
  return new RegExp(text.split(" ").join(".*"));
}

describe("bip39: the embedded wordlist is the repo file", () => {
  it("has the documented sha256, count and words", async () => {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", encoder.encode(raw));
    expect(bytesToHex(new Uint8Array(digest))).toBe(fixture.wordlist.sha256);
    expect(words.length).toBe(fixture.wordlist.words);
    expect(BIP39_WORDLIST).toEqual(words);
    expect(PHRASE_WORDS).toBe(24);
  });

  it("refuses a broken wordlist instead of garbling keys", () => {
    expect(() => createBip39(words.slice(0, 2047))).toThrow(Bip39Error);
    expect(() => createBip39([])).toThrow(Bip39Error);
    const unsorted = [...words];
    unsorted[0] = words[1] ?? "";
    unsorted[1] = words[0] ?? "";
    expect(() => createBip39(unsorted)).toThrow(Bip39Error);
    const duplicated = [...words.slice(0, 2047), words[2046] ?? ""];
    expect(() => createBip39(duplicated)).toThrow(Bip39Error);
  });
});

describe("bip39: valid vectors (entropy <-> mnemonic, seed)", () => {
  for (const vector of fixture.valid) {
    it(vector.name, async () => {
      const entropy = hexToBytes(vector.entropy_hex);
      expect(entropy.length).toBe(ENTROPY_BYTES);
      expect(await bip39.entropyToMnemonic(entropy)).toBe(vector.mnemonic);
      expect(bytesToHex(await bip39.mnemonicToEntropy(vector.mnemonic))).toBe(vector.entropy_hex);
      // Compatibility only: the vault never derives keys from the BIP39 seed.
      expect(bytesToHex(await bip39Seed(vector.mnemonic))).toBe(vector.seed_no_passphrase_hex);
    });
  }
});

describe("bip39: invalid phrases are errors, never best effort", () => {
  for (const vector of fixture.invalid) {
    it(vector.name, async () => {
      await expect(bip39.mnemonicToEntropy(vector.mnemonic)).rejects.toThrow(Bip39Error);
      // The fixture words the failure ("word not in the list"); the error adds the detail.
      await expect(bip39.mnemonicToEntropy(vector.mnemonic)).rejects.toThrow(
        wordsInOrder(vector.error),
      );
    });
  }

  it("keeps the 24-word rule and any-whitespace separation", async () => {
    const valid = fixture.valid[0];
    if (valid === undefined) throw new Error("bip39.json: no valid vectors");
    // Go's strings.Fields: runs of whitespace separate words, so padding is harmless.
    expect(bytesToHex(await bip39.mnemonicToEntropy(`  ${valid.mnemonic}\n`))).toBe(valid.entropy_hex);
    const short = valid.mnemonic.split(" ").slice(0, 23).join(" ");
    await expect(bip39.mnemonicToEntropy(short)).rejects.toThrow("phrase must have 24 words");
  });

  it("refuses an entropy that is not 32 bytes", async () => {
    const vector = fixture.valid[0];
    if (vector === undefined) throw new Error("bip39.json: no valid vectors");
    await expect(bip39.entropyToMnemonic(hexToBytes(vector.entropy_hex).subarray(0, 31))).rejects.toThrow(
      Bip39Error,
    );
    await expect(
      bip39.entropyToMnemonic(new Uint8Array(ENTROPY_BYTES + 1)),
    ).rejects.toThrow(`entropy must be ${ENTROPY_BYTES} bytes`);
  });
});
