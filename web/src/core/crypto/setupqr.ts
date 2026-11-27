// The first-device setup QR (spec/crypto.md §First device). With no enrolled device there is
// nobody to pair with, so the server operator shows:
//
//   {"v":1,"server_url":"https://…","tls_fp":"<sha256-hex-32B>","token":"<master token>"}
//
// UTF-8, compact, keys in that order. `tls_fp` is the lowercase hex SHA-256 of the server's
// SPKI (DER), or "0" x 64 when the server is plain http (no certificate to pin: the check is
// skipped). Strict decoding: version 1, exactly these keys, non-empty URL and token, 64
// lowercase hex chars for tls_fp. The token is the master token: the device exchanges it for
// its own and forgets it.
//
// Reference: server/internal/simclient/setup.go.

import { QrError, TLS_FP_HEX_CHARS, isLowerHex, parseQrObject, requireString } from "./pairing";

export const SETUP_QR_VERSION = 1;
/** tls_fp of a plain-http server: nothing to pin. */
export const NO_TLS_FINGERPRINT = "0".repeat(TLS_FP_HEX_CHARS);

const QR_KEYS = ["v", "server_url", "tls_fp", "token"] as const;

export interface SetupQrPayload {
  serverUrl: string;
  tlsFp: string;
  token: string;
}

/** The QR content: compact JSON, keys in contract order, `v` always 1. */
export function encodeSetupQr(qr: SetupQrPayload): string {
  if (qr.serverUrl.length === 0) throw new QrError('"server_url" must not be empty');
  checkTlsFingerprint(qr.tlsFp);
  if (qr.token.length === 0) throw new QrError('"token" must not be empty');
  return (
    `{"v":${SETUP_QR_VERSION}` +
    `,"server_url":${JSON.stringify(qr.serverUrl)}` +
    `,"tls_fp":${JSON.stringify(qr.tlsFp)}` +
    `,"token":${JSON.stringify(qr.token)}}`
  );
}

/** Strict decode: version 1, exactly these 4 keys, non-empty URL and token, lowercase hex tls_fp. */
export function decodeSetupQr(text: string): SetupQrPayload {
  const obj = parseQrObject(text, QR_KEYS);
  if (obj.v !== SETUP_QR_VERSION) {
    throw new QrError(`unsupported version ${JSON.stringify(obj.v)}`);
  }
  const serverUrl = requireString(obj.server_url, "server_url");
  const tlsFp = requireString(obj.tls_fp, "tls_fp");
  checkTlsFingerprint(tlsFp);
  const token = requireString(obj.token, "token");
  return { serverUrl, tlsFp, token };
}

function checkTlsFingerprint(tlsFp: string): void {
  if (!isLowerHex(tlsFp, TLS_FP_HEX_CHARS)) {
    throw new QrError(`tls_fp must be ${TLS_FP_HEX_CHARS} lowercase hex chars`);
  }
}
