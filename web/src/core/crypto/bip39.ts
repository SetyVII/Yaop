// BIP39 (spec/crypto.md §BIP39): the 24-word phrase IS the Vault Key.
//
// 256 bits of entropy + 8 checksum bits (the first byte of SHA-256(entropy)) = 264 bits =
// 24 indices of 11 bits over the official 2048-word English list. The VK is the entropy
// itself: the standard seed (PBKDF2-HMAC-SHA512) only exists for compatibility and never
// keys the vault.
//
// Strict by contract: exactly 24 words, every word in the list, checksum must match — an
// unknown word or a bad checksum is an error, never "best effort". The wordlist is a
// parameter here (see `wordlist.ts` for the build-time load of the repo file) so the codec
// never fetches anything at runtime.
//
// Reference: server/internal/simclient/bip39.go.

export const PHRASE_WORDS = 24;
export const ENTROPY_BYTES = 32;
export const WORDLIST_WORDS = 2048;
export const SEED_BYTES = 64;

/** 24 words x 11 bits = 264 bits = 32 entropy bytes + 1 checksum byte. */
const PHRASE_BYTES = ENTROPY_BYTES + 1;
const BITS_PER_WORD = 11;

/** Invalid recovery phrase: bad word count, word not in the list, or checksum mismatch. */
export class Bip39Error extends Error {
  constructor(readonly reason: string) {
    super(`bip39: ${reason}`);
    this.name = "Bip39Error";
  }
}

export interface Bip39Codec {
  /** 32 bytes (the VK) → its 24-word phrase. */
  entropyToMnemonic(entropy: Uint8Array): Promise<string>;
  /** 24-word phrase → its 32 bytes (the VK), checksum validated. */
  mnemonicToEntropy(phrase: string): Promise<Uint8Array>;
}

/** One word per line; the repo file ends with a newline. CRLF is tolerated. */
export function parseWordlist(text: string): string[] {
  return text
    .split("\n")
    .map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line))
    .filter((line) => line.length > 0);
}

/**
 * Builds the codec from the official list. Any deviation (count, order, duplicates) is
 * rejected so a broken wordlist can never silently garble keys.
 */
export function createBip39(words: readonly string[]): Bip39Codec {
  if (words.length !== WORDLIST_WORDS) {
    throw new Bip39Error(`wordlist must have ${WORDLIST_WORDS} words, has ${words.length}`);
  }
  const index = new Map<string, number>();
  for (let i = 0; i < words.length; i++) {
    const word = words[i] ?? "";
    if (i > 0 && (words[i - 1] ?? "") >= word) {
      throw new Bip39Error("wordlist must be sorted and unique");
    }
    index.set(word, i);
  }
  const wordAt = (i: number): string => {
    const word = words[i];
    if (word === undefined) throw new Bip39Error(`index ${i} out of the wordlist`);
    return word;
  };

  return {
    async entropyToMnemonic(entropy: Uint8Array): Promise<string> {
      if (entropy.length !== ENTROPY_BYTES) {
        throw new Bip39Error(`entropy must be ${ENTROPY_BYTES} bytes, has ${entropy.length}`);
      }
      const payload = new Uint8Array(PHRASE_BYTES);
      payload.set(entropy, 0);
      payload[ENTROPY_BYTES] = (await sha256(entropy))[0] ?? 0;
      const parts: string[] = [];
      for (let i = 0; i < PHRASE_WORDS; i++) {
        parts.push(wordAt(readBits(payload, i * BITS_PER_WORD, BITS_PER_WORD)));
      }
      return parts.join(" ");
    },

    async mnemonicToEntropy(phrase: string): Promise<Uint8Array> {
      // Go's strings.Fields: any whitespace run separates words.
      const parts = phrase.split(/\s+/).filter((part) => part.length > 0);
      if (parts.length !== PHRASE_WORDS) {
        throw new Bip39Error(`phrase must have ${PHRASE_WORDS} words, has ${parts.length}`);
      }
      const payload = new Uint8Array(PHRASE_BYTES);
      for (let i = 0; i < parts.length; i++) {
        const word = parts[i] ?? "";
        const at = index.get(word);
        if (at === undefined) throw new Bip39Error(`word ${i + 1} ("${word}") not in the list`);
        writeBits(payload, i * BITS_PER_WORD, BITS_PER_WORD, at);
      }
      const entropy = payload.slice(0, ENTROPY_BYTES);
      const want = (await sha256(entropy))[0] ?? 0;
      const got = payload[ENTROPY_BYTES] ?? 0;
      if (got !== want) {
        throw new Bip39Error(`checksum mismatch: got ${hexByte(got)} want ${hexByte(want)}`);
      }
      return entropy;
    },
  };
}

/**
 * Standard BIP39 seed (PBKDF2-HMAC-SHA512, 2048 iterations, salt "mnemonic", no
 * passphrase). Compatibility only: the vault does not use it as key material.
 */
export async function bip39Seed(phrase: string): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const base = await globalThis.crypto.subtle.importKey("raw", encoder.encode(phrase), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-512", salt: encoder.encode("mnemonic"), iterations: 2048 },
    base,
    SEED_BYTES * 8,
  );
  return new Uint8Array(bits);
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  // The copy hands WebCrypto an ArrayBuffer-backed view (it rejects views over any
  // other ArrayBufferLike).
  return new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
}

/** `count` bits starting at `start`, big-endian inside the byte array. */
function readBits(bytes: Uint8Array, start: number, count: number): number {
  let value = 0;
  for (let i = 0; i < count; i++) value = (value << 1) | bitAt(bytes, start + i);
  return value;
}

function writeBits(bytes: Uint8Array, start: number, count: number, value: number): void {
  for (let i = 0; i < count; i++) {
    const bit = (value >> (count - 1 - i)) & 1;
    if (bit === 0) continue;
    const pos = start + i;
    bytes[pos >> 3] = (bytes[pos >> 3] ?? 0) | (0x80 >> (pos & 7));
  }
}

function bitAt(bytes: Uint8Array, pos: number): number {
  return ((bytes[pos >> 3] ?? 0) >> (7 - (pos & 7))) & 1;
}

function hexByte(value: number): string {
  return value.toString(16).padStart(2, "0");
}
