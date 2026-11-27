/// <reference types="vite/client" />
// The official BIP-0039 English wordlist, embedded in the bundle at BUILD time from the
// repo file (spec/fixtures/crypto/bip39_english.txt, sha256 2f5eed53…3b24dbda). Never
// fetched at runtime, never downloaded: spec/crypto.md §BIP39 requires it embedded.
//
// Kept apart from `bip39.ts` so the codec stays a pure function of its wordlist and tests
// can load both the build-time path and a deliberately broken list.

import raw from "../../../../spec/fixtures/crypto/bip39_english.txt?raw";
import { createBip39, parseWordlist, type Bip39Codec } from "./bip39";

export const BIP39_WORDLIST: readonly string[] = parseWordlist(raw);
export const bip39: Bip39Codec = createBip39(BIP39_WORDLIST);
