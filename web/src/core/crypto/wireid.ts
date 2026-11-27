// Blind ids (spec/crypto.md §Blind ids). The server must not see meaningful ids
// (`daily-2026-11-09`, `tag_mi_tema`, `media_<asset>`), so on the wire each real id travels as
//
//   wire_id = hex(HMAC-SHA256(key = subkey "ids", msg = real_id_utf8))[0:32]
//
// i.e. the first 16 bytes of the HMAC as 32 lowercase hex chars. Deterministic: two offline
// devices that create the same daily note agree on the wire_id, and merge reconciles them.
// The `ids` subkey belongs to the same epoch as the rest, so rotating the VK re-blinds.
//
// Derived artifacts blind the composite key itself (`derived/<objectId>/<kind>`), so neither
// the object nor the kind is visible.
//
// Reference: server/internal/simclient/blindid.go.

import { bytesToHex } from "../merge/hlc";

export const WIRE_ID_HEX_CHARS = 32;
const WIRE_ID_BYTES = WIRE_ID_HEX_CHARS / 2;

/** Blinds one real id under the `ids` subkey of the current epoch. */
export async function wireId(idsKey: Uint8Array, realId: string): Promise<string> {
  const mac = await hmacSha256(idsKey, new TextEncoder().encode(realId));
  return bytesToHex(mac.subarray(0, WIRE_ID_BYTES));
}

/** The HMAC message of a derived artifact: `derived/<objectId>/<kind>`. */
export function derivedBlindInput(objectId: string, kind: string): string {
  return `derived/${objectId}/${kind}`;
}

/** Blinds the pair (objectId, kind) of a `derived/…` artifact. */
export function derivedWireId(idsKey: Uint8Array, objectId: string, kind: string): Promise<string> {
  return wireId(idsKey, derivedBlindInput(objectId, kind));
}

async function hmacSha256(key: Uint8Array, message: Uint8Array): Promise<Uint8Array> {
  // The copies hand WebCrypto ArrayBuffer-backed views (it rejects views over any other
  // ArrayBufferLike).
  const base = await globalThis.crypto.subtle.importKey(
    "raw",
    new Uint8Array(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await globalThis.crypto.subtle.sign("HMAC", base, new Uint8Array(message));
  return new Uint8Array(mac);
}
