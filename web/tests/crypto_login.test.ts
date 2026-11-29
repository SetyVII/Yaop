// Sign-in crypto (spec/auth.md) against spec/fixtures/auth/login.json.

import { describe, expect, it } from "vitest";
import fixture from "../../spec/fixtures/auth/login.json";
import {
  b64url,
  fromB64url,
  kdfOk,
  loginAuthKey,
  loginRecoveryKey,
  loginStretch,
  normalizeUsername,
  passphraseFrom,
  passwordOk,
} from "../src/core/crypto/login";
import {
  decodePublicKey,
  openPairingVk,
  pairingEnrollKey,
  pairingShortCode,
  sealPairingVk,
  x25519Shared,
} from "../src/core/crypto/pairing";
import { BIP39_WORDLIST } from "../src/core/crypto/wordlist";
import { bytesToHex, hexToBytes } from "../src/core/merge/hlc";

describe("login: rules", () => {
  it("normalizes usernames", () => {
    for (const c of fixture.username.accepted) expect(normalizeUsername(c.in)).toBe(c.out);
    for (const u of fixture.username.rejected) expect(normalizeUsername(u)).toBeNull();
  });
  it("applies the password rule", () => {
    const u = fixture.password_rule.username;
    for (const p of fixture.password_rule.accepted) expect(passwordOk(p, u)).toBe(true);
    for (const c of fixture.password_rule.rejected) expect(passwordOk(c.password, u), c.why).toBe(false);
  });
  it("builds the passphrase", () => {
    for (const c of fixture.passphrase) expect(passphraseFrom(hexToBytes(c.random), BIP39_WORDLIST)).toBe(c.passphrase);
  });
  it("rejects weak kdf", () => {
    expect(kdfOk(fixture.kdf.params)).toBe(true);
    for (const k of fixture.kdf.rejected_params) expect(kdfOk(k)).toBe(false);
  });
  it("encodes the salt", () => {
    expect(b64url(hexToBytes(fixture.kdf.salt))).toBe(fixture.kdf.salt_b64url);
    expect(bytesToHex(fromB64url(fixture.kdf.salt_b64url))).toBe(fixture.kdf.salt);
  });
});

describe("login: derivation", () => {
  it("stretches with Argon2id and derives auth_key", async () => {
    for (const v of fixture.kdf.vectors) {
      const st = await loginStretch(v.password, hexToBytes(fixture.kdf.salt), fixture.kdf.params);
      expect(bytesToHex(st)).toBe(v.stretched);
      expect(await loginAuthKey(st)).toBe(v.auth_key);
    }
  }, 30_000);
  it("derives the recovery key", async () => {
    expect(await loginRecoveryKey(hexToBytes(fixture.recovery_key.vk))).toBe(fixture.recovery_key.recovery_key);
  });
  it("replays the approval transcript", async () => {
    const tr = fixture.transcript;
    const sharedN = x25519Shared(hexToBytes(tr.priv_n), decodePublicKey(tr.pub_a_b64url));
    const sharedA = x25519Shared(hexToBytes(tr.priv_a), decodePublicKey(tr.pub_n_b64url));
    expect(bytesToHex(sharedN)).toBe(tr.shared_hex);
    expect(bytesToHex(sharedA)).toBe(tr.shared_hex);
    expect(await pairingShortCode(sharedN)).toBe(tr.code);
    expect(await pairingEnrollKey(sharedN)).toBe(tr.enroll_key);
    const env = await sealPairingVk(sharedA, tr.login_id, hexToBytes(tr.vk), tr.key_epoch, hexToBytes(tr.nonce));
    expect(bytesToHex(env)).toBe(tr.envelope_v1_hex);
    const opened = await openPairingVk(sharedN, tr.login_id, env);
    expect(bytesToHex(opened.vk)).toBe(tr.vk);
  });
});
