// Per-domain subkeys (spec/crypto.md §Subkeys):
//
//   subkey(dom) = HKDF-SHA256(ikm = VK of the epoch, salt = "yaop-vault/1", info = dom)
//
// 32 bytes, 7 domains. Each payload type is sealed with its own subkey so a compromise in
// one domain never crosses into another; `ids` is a MAC key (see `wireid.ts`), it encrypts
// nothing. The vectors are exact (spec/fixtures/crypto/hkdf_domains.json): the salt, the
// info and the length are contract, not tunables.
//
// WebCrypto only: no hash implementation lives here.
//
// Reference: server/internal/simclient/hkdf.go.

export const HKDF_SALT = "yaop-vault/1";
export const SUBKEY_BYTES = 32;

/** The 7 domains of spec/crypto.md §Subkeys. */
export const DOMAINS = ["objects", "ops", "snapshots", "assets", "thumbs", "derived", "ids"] as const;
export type Domain = (typeof DOMAINS)[number];

/** HKDF-SHA256 with an ASCII salt/info, `length` bytes out. */
export async function hkdfSha256(
  ikm: Uint8Array,
  salt: string,
  info: string,
  length: number,
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  // The copy hands WebCrypto an ArrayBuffer-backed view (it rejects views over any
  // other ArrayBufferLike).
  const raw = new Uint8Array(ikm);
  const base = await globalThis.crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveBits"]);
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode(salt), info: encoder.encode(info) },
    base,
    length * 8,
  );
  return new Uint8Array(bits);
}

/** The 32-byte domain key of a vault key (or of any epoch's VK). */
export async function deriveSubkey(vk: Uint8Array, domain: Domain): Promise<Uint8Array> {
  if (vk.length !== SUBKEY_BYTES) {
    throw new Error(`hkdf: vault key must be ${SUBKEY_BYTES} bytes, has ${vk.length}`);
  }
  return hkdfSha256(vk, HKDF_SALT, domain, SUBKEY_BYTES);
}
