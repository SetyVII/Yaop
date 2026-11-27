// HKDF contract (spec/crypto.md §Subkeys) against spec/fixtures/crypto/hkdf_domains.json.
// subkey(dom) = HKDF-SHA256(ikm = VK, salt = "yaop-vault/1", info = dom), 32 bytes.

import { describe, expect, it } from "vitest";
import fixture from "../../spec/fixtures/crypto/hkdf_domains.json";
import {
  DOMAINS,
  HKDF_SALT,
  SUBKEY_BYTES,
  deriveSubkey,
  hkdfSha256,
  type Domain,
} from "../src/core/crypto/hkdf";
import { bytesToHex, hexToBytes } from "../src/core/merge/hlc";

const vk = hexToBytes(fixture.vk);
const domains = Object.keys(fixture.subkeys).sort();

describe("hkdf: the 7 exact subkeys", () => {
  it("keeps the salt, length and domain list of the contract", () => {
    expect(HKDF_SALT).toBe(fixture.salt);
    expect(SUBKEY_BYTES).toBe(fixture.len);
    expect([...DOMAINS].sort()).toEqual(domains);
    expect(domains.length).toBe(7);
  });

  for (const domain of domains) {
    it(`subkey(${domain}) is byte-exact`, async () => {
      const subkey = await deriveSubkey(vk, domain as Domain);
      expect(subkey.length).toBe(SUBKEY_BYTES);
      expect(bytesToHex(subkey)).toBe(fixture.subkeys[domain as Domain]);
    });
  }

  it("never hands out the vault key itself", async () => {
    for (const domain of DOMAINS) {
      expect(bytesToHex(await deriveSubkey(vk, domain))).not.toBe(fixture.vk);
    }
  });
});

describe("hkdf: fail closed", () => {
  it("refuses a vault key that is not 32 bytes", async () => {
    await expect(deriveSubkey(vk.subarray(0, 16), "objects")).rejects.toThrow("32 bytes");
    await expect(deriveSubkey(new Uint8Array(64), "objects")).rejects.toThrow("32 bytes");
  });

  it("derives exactly the requested length", async () => {
    expect((await hkdfSha256(vk, HKDF_SALT, "objects", 16)).length).toBe(16);
    expect((await deriveSubkey(vk, "objects")).length).toBe(fixture.len);
  });
});
