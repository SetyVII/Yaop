// First-device setup QR (spec/crypto.md §First device) against spec/fixtures/crypto/setup_qr.json:
// the exact compact JSON (key order included), the accepted payloads and the rejected ones.

import { describe, expect, it } from "vitest";
import fixture from "../../spec/fixtures/crypto/setup_qr.json";
import pairingFixture from "../../spec/fixtures/crypto/pairing_transcript.json";
import { QrError, decodePairingQr } from "../src/core/crypto/pairing";
import {
  NO_TLS_FINGERPRINT,
  SETUP_QR_VERSION,
  decodeSetupQr,
  encodeSetupQr,
} from "../src/core/crypto/setupqr";

const payload = {
  serverUrl: fixture.encode.server_url,
  tlsFp: fixture.encode.tls_fp,
  token: fixture.encode.token,
};

describe("setup QR: exact encoding", () => {
  it("is compact JSON with the keys in contract order", () => {
    expect(SETUP_QR_VERSION).toBe(1);
    expect(encodeSetupQr(payload)).toBe(fixture.encode.qr_json);
    expect(Object.keys(JSON.parse(fixture.encode.qr_json) as Record<string, unknown>)).toEqual([
      "v",
      "server_url",
      "tls_fp",
      "token",
    ]);
    expect(fixture.encode.qr_json).not.toMatch(/ /);
  });

  it("round trips through the strict decoder", () => {
    const decoded = decodeSetupQr(encodeSetupQr(payload));
    expect(decoded).toEqual(payload);
    expect(encodeSetupQr(decoded)).toBe(fixture.encode.qr_json);
  });

  it("knows the no-pinning fingerprint of a plain http server", () => {
    expect(NO_TLS_FINGERPRINT).toBe("0".repeat(64));
    const plainHttp = fixture.valid[1];
    if (plainHttp === undefined) throw new Error("setup_qr.json: no plain http case");
    const http = decodeSetupQr(plainHttp.qr_json);
    expect(http.tlsFp).toBe(NO_TLS_FINGERPRINT);
    expect(http.serverUrl.startsWith("http://")).toBe(true);
  });

  it("refuses to encode a payload it would not accept back", () => {
    expect(() => encodeSetupQr({ ...payload, serverUrl: "" })).toThrow(QrError);
    expect(() => encodeSetupQr({ ...payload, token: "" })).toThrow(QrError);
    expect(() => encodeSetupQr({ ...payload, tlsFp: fixture.encode.tls_fp.toUpperCase() })).toThrow(QrError);
    expect(() => encodeSetupQr({ ...payload, tlsFp: "abc" })).toThrow(QrError);
  });
});

describe("setup QR: accepted payloads", () => {
  for (const vector of fixture.valid) {
    it(vector.desc, () => {
      const decoded = decodeSetupQr(vector.qr_json);
      expect(decoded.serverUrl.length).toBeGreaterThan(0);
      expect(decoded.token.length).toBeGreaterThan(0);
      expect(decoded.tlsFp).toMatch(/^[0-9a-f]{64}$/);
      expect(encodeSetupQr(decoded)).toBe(vector.qr_json);
    });
  }
});

describe("setup QR: rejected payloads", () => {
  for (const vector of fixture.invalid) {
    it(vector.desc, () => {
      expect(() => decodeSetupQr(vector.qr_json)).toThrow();
    });
  }

  it("rejects a pairing QR (the two payloads are not interchangeable)", () => {
    const pairingQr = pairingFixture.steps.find((step) => step.qr_json !== undefined)?.qr_json ?? "";
    expect(pairingQr.length).toBeGreaterThan(0);
    expect(() => decodeSetupQr(pairingQr)).toThrow(QrError);
    expect(() => decodePairingQr(fixture.encode.qr_json)).toThrow();
  });
});
