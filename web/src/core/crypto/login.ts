// Username + password sign-in (spec/auth.md). The password only authenticates to the server;
// the VK still arrives sealed by an enrolled device (pairing construction) or typed as the
// phrase. The vectors are in spec/fixtures/auth/login.json.
//
// Reference: server/internal/simclient/login.go.

import { argon2id } from "hash-wasm";
import { bytesToHex } from "../merge/hlc";
import { HKDF_SALT, hkdfSha256 } from "./hkdf";

export const LOGIN_SALT = "yaop-login/1";
export const LOGIN_SALT_BYTES = 16;

export interface LoginKdf {
  alg: string;
  m: number; // KiB
  t: number;
  p: number;
}

export const DEFAULT_LOGIN_KDF: LoginKdf = { alg: "argon2id", m: 65536, t: 3, p: 1 };

/** Refuses parameters a malicious server could use to make the password cheap to guess. */
export function kdfOk(k: LoginKdf): boolean {
  return k.alg === "argon2id" && k.m >= DEFAULT_LOGIN_KDF.m && k.t >= DEFAULT_LOGIN_KDF.t && k.p === 1;
}

/** ASCII-lowercased username, or null when it does not match `[a-z0-9._-]{3,32}`. */
export function normalizeUsername(input: string): string | null {
  const lower = input.replace(/[A-Z]/g, (c) => c.toLowerCase());
  return /^[a-z0-9._-]{3,32}$/.test(lower) ? lower : null;
}

/** ≥ 16 code points, ≥ 6 distinct, and it must not contain the username. */
export function passwordOk(password: string, username: string): boolean {
  const points = [...password];
  if (points.length < 16 || new Set(points).size < 6) return false;
  const lower = password.replace(/[A-Z]/g, (c) => c.toLowerCase());
  return username === "" || !lower.includes(username);
}

/** 9 random bytes → 6 BIP39 words joined with "-" (the first 66 bits, 11 per word). */
export function passphraseFrom(random: Uint8Array, words: readonly string[]): string {
  if (random.length !== 9) throw new Error(`login: passphrase needs 9 random bytes, has ${random.length}`);
  const out: string[] = [];
  for (let i = 0; i < 6; i++) {
    let index = 0;
    for (let k = 0; k < 11; k++) {
      const bit = i * 11 + k;
      if ((random[bit >> 3] ?? 0) & (1 << (7 - (bit % 8)))) index |= 1 << (10 - k);
    }
    out.push(words[index] ?? "");
  }
  return out.join("-");
}

export function newPassphrase(words: readonly string[]): string {
  return passphraseFrom(globalThis.crypto.getRandomValues(new Uint8Array(9)), words);
}

/** Argon2id(password, salt) with the account parameters (64 MiB: a second or two in a browser). */
export async function loginStretch(password: string, salt: Uint8Array, kdf: LoginKdf): Promise<Uint8Array> {
  if (!kdfOk(kdf)) throw new Error(`login: weak or unknown kdf ${JSON.stringify(kdf)}`);
  if (salt.length !== LOGIN_SALT_BYTES) throw new Error(`login: salt must be 16 bytes, has ${salt.length}`);
  return argon2id({
    password: new TextEncoder().encode(password),
    salt,
    iterations: kdf.t,
    memorySize: kdf.m,
    parallelism: kdf.p,
    hashLength: 32,
    outputType: "binary",
  });
}

/** The 64-hex auth_key the server verifies. */
export async function loginAuthKey(stretched: Uint8Array): Promise<string> {
  return bytesToHex(await hkdfSha256(stretched, LOGIN_SALT, "auth", 32));
}

/** Proves to the server that the device typed the phrase (vault subkey "login"). */
export async function loginRecoveryKey(vk: Uint8Array): Promise<string> {
  return bytesToHex(await hkdfSha256(vk, HKDF_SALT, "login", 32));
}

/** base64url without padding, the wire form of the salt. */
export function b64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
