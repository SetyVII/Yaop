// Pairing transport and orchestration (spec/crypto.md §Pairing and §First device).
//
// The crypto is `core/crypto/pairing.ts` and `core/crypto/setupqr.ts`; this file only moves the
// opaque values between the two devices through the server, in the order of the contract, and
// gives the UI failures it can explain:
//
//   A (has the vault)                         B (joins)
//   create pairing_id + ephemeral X25519 ───► QR {pairing_id, eph_pub, server_url, tls_fp}
//                                             decode QR, own ephemeral pair, POST join {b_pub}
//   GET answer → b_pub, shared, 6 digits      shared, the same 6 digits
//   POST transfer <sealed VK> + enroll key ─► GET transfer, open the VK with the code checked
//                                             POST enroll {device_id, name, enroll_key} → token
//
// Why the wire calls live here and not in `core/sync/client.ts`: the pairing endpoints are
// unauthenticated (the 16-byte pairing_id is the capability), take and return raw
// application/octet-stream bodies and are not part of the blind sync protocol that `SyncClient`
// owns. Nothing here decrypts by itself; a browser cannot pin a TLS SPKI (the Certificate
// API/`subtle` does not expose it), so the one check that is possible is enforced below: a
// plain-http URL must declare the all-zero `tls_fp`, never a pinned fingerprint.

import {
  decodePairingQr,
  decodePublicKey,
  encodePairingQr,
  encodePublicKey,
  newEphemeralPrivateKey,
  newPairingId,
  openPairingVk,
  pairingEnrollKey,
  pairingShortCode,
  publicKeyFromPrivate,
  sealPairingVk,
  x25519Shared,
  type PairingQrPayload,
} from "../core/crypto/pairing";
import { NO_TLS_FINGERPRINT } from "../core/crypto/setupqr";
import { SyncError, enrollDevice } from "../core/sync/client";
import { saveSyncSettings } from "../state/sync";
import type { Workspace } from "../state/workspace";

/** How much of an unexpected answer is kept in an error detail (never shown to the user). */
const DETAIL_CHARS = 200;
/** Polling cadence of the two sides, and how long one waits (the server TTL is 10 minutes). */
const POLL_MS = 1200;
const PAIRING_TTL_MS = 10 * 60_000;

export type PairingFailure =
  | "network"
  | "qr"
  | "tls"
  | "code"
  | "expired"
  | "transfer"
  | "enroll"
  | "server";

/** A pairing step that failed; the UI maps `failure` to one translated message. */
export class PairingFlowError extends Error {
  constructor(
    readonly failure: PairingFailure,
    readonly detail = "",
  ) {
    super(detail === "" ? `pairing: ${failure}` : `pairing: ${failure} (${detail})`);
    this.name = "PairingFlowError";
  }
}

// ── The QR holder (a device that already has the vault) ──────────────────────────

export interface PairingOffer {
  /** Compact JSON exactly as it goes into the QR. */
  qrText: string;
  qr: PairingQrPayload;
  serverUrl: string;
  privateKey: Uint8Array;
  publicKey: Uint8Array;
}

/** Step 1 + 2: fresh ephemeral pair, register it and build the QR. */
export async function createPairing(serverUrl: string): Promise<PairingOffer> {
  const base = checkServerUrl(serverUrl);
  const privateKey = newEphemeralPrivateKey();
  const publicKey = publicKeyFromPrivate(privateKey);
  const pairingId = newPairingId();
  const ephPub = encodePublicKey(publicKey);
  const qr: PairingQrPayload = {
    serverUrl: base,
    // A browser cannot read the certificate SPKI, so the web client never claims a fingerprint
    // it cannot verify: it declares "nothing to pin" (spec §First device) and relies on the
    // browser's own PKI for https.
    tlsFp: NO_TLS_FINGERPRINT,
    ephPub,
    pairingId,
  };
  const qrText = encodePairingQr(qr);
  await request(base, "/v1/pairing", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pairing_id: pairingId, eph_pub: ephPub }),
  });
  return { qrText, qr, serverUrl: base, privateKey, publicKey };
}

export interface PairingPeer {
  shared: Uint8Array;
  /** The 6 digits both screens show. */
  code: string;
  enrollKey: string;
}

/** Step 3–5 from A's side: wait for B's public key, then derive the secret and the code. */
export async function awaitPeer(offer: PairingOffer, signal?: AbortSignal): Promise<PairingPeer> {
  const peer = await poll(
    async () => {
      const answer = await request<{ b_pub?: string | null }>(
        offer.serverUrl,
        `/v1/pairing/${offer.qr.pairingId}/answer`,
        { signal },
      );
      return typeof answer.b_pub === "string" && answer.b_pub !== "" ? answer.b_pub : null;
    },
    signal,
  );
  const shared = x25519Shared(offer.privateKey, decodePublicKey(peer));
  return {
    shared,
    code: await pairingShortCode(shared),
    enrollKey: await pairingEnrollKey(shared),
  };
}

/**
 * Step 6 + 7: seal the VK with the transfer key and leave it for B, authorized with A's own
 * server token so B can mint its device token. Without a token the transfer still relays and
 * B pastes its token by hand (server README).
 */
export async function sendVaultKey(
  offer: PairingOffer,
  peer: PairingPeer,
  vk: Uint8Array,
  keyEpoch: number,
  token: string,
): Promise<void> {
  const envelope = await sealPairingVk(peer.shared, offer.qr.pairingId, vk, keyEpoch);
  const headers: Record<string, string> = { "Content-Type": "application/octet-stream" };
  if (token !== "") {
    headers["Authorization"] = `Bearer ${token}`;
    headers["X-YAOP-Enroll-Key"] = peer.enrollKey;
  }
  await request(offer.serverUrl, `/v1/pairing/${offer.qr.pairingId}/transfer`, {
    method: "POST",
    headers,
    body: envelope as unknown as BodyInit,
  });
}

// ── The joining device (B) ───────────────────────────────────────────────────────

export interface PairingJoin {
  qr: PairingQrPayload;
  serverUrl: string;
  privateKey: Uint8Array;
  publicKey: Uint8Array;
  shared: Uint8Array;
  /** The digits B derived; the human compares them with A's screen. */
  code: string;
  enrollKey: string;
}

/** Step 3–5 from B's side: read the pasted QR, answer with its own key and derive the secret. */
export async function joinPairing(qrText: string): Promise<PairingJoin> {
  const qr = decodeQrText(qrText);
  const serverUrl = checkServerUrl(qr.serverUrl);
  checkPinnedFingerprint(serverUrl, qr.tlsFp);
  const privateKey = newEphemeralPrivateKey();
  const publicKey = publicKeyFromPrivate(privateKey);
  await request(serverUrl, `/v1/pairing/${qr.pairingId}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ b_pub: encodePublicKey(publicKey) }),
  });
  const shared = x25519Shared(privateKey, decodePublicKey(qr.ephPub));
  return {
    qr,
    serverUrl,
    privateKey,
    publicKey,
    shared,
    code: await pairingShortCode(shared),
    enrollKey: await pairingEnrollKey(shared),
  };
}

/** Step 6: wait for the wrapped VK and open it (AAD "pairing/<pairing_id>"). */
export async function waitForVaultKey(
  join: PairingJoin,
  signal?: AbortSignal,
): Promise<{ vk: Uint8Array; keyEpoch: number }> {
  const envelope = await poll(
    async () => {
      const response = await send(join.serverUrl, `/v1/pairing/${join.qr.pairingId}/transfer`, {
        signal,
      });
      // 404 is the normal "A has not left the transfer yet" state (server README).
      if (response.status === 404) return null;
      if (!response.ok) throw new PairingFlowError(failureOf(response.status), await errorDetail(response));
      return new Uint8Array(await response.arrayBuffer());
    },
    signal,
  );
  try {
    return await openPairingVk(join.shared, join.qr.pairingId, envelope);
  } catch (cause) {
    throw new PairingFlowError("transfer", message(cause));
  }
}

/** What B needs to mint its token; it survives the pairing object itself (see `flushSetup`). */
export interface PairingTarget {
  serverUrl: string;
  pairingId: string;
  enrollKey: string;
}

export function pairingTarget(join: PairingJoin): PairingTarget {
  return { serverUrl: join.serverUrl, pairingId: join.qr.pairingId, enrollKey: join.enrollKey };
}

/** Step 7: redeem the enroll key for this device's own token, once. */
export async function redeemDeviceToken(
  target: PairingTarget,
  deviceId: string,
  name: string,
): Promise<string> {
  const answer = await request<{ device_id?: string; token?: string }>(
    target.serverUrl,
    `/v1/pairing/${target.pairingId}/enroll`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device_id: deviceId, name, enroll_key: target.enrollKey }),
    },
  );
  if (typeof answer.token !== "string" || answer.token === "") {
    throw new PairingFlowError("enroll", "the server returned no token");
  }
  return answer.token;
}

// ── Devices (GET /v1/devices) ────────────────────────────────────────────────────

export interface DeviceInfo {
  deviceId: string;
  name: string;
  createdAt: string;
  lastSeen: string;
  revoked: boolean;
  /** True for the token that made the request. */
  you: boolean;
}

/** The list the settings panel shows; `token` is this device's own token, never the master. */
export async function listDevices(serverUrl: string, token: string): Promise<DeviceInfo[]> {
  const answer = await request<{
    devices?: Array<{ device_id?: string; name?: string; created_at?: string; last_seen?: string; revoked?: boolean }>;
    you?: string;
  }>(serverUrl, "/v1/devices", { headers: { Authorization: `Bearer ${token}` } });
  return (answer.devices ?? []).map((device) => ({
    deviceId: device.device_id ?? "",
    name: device.name ?? "",
    createdAt: device.created_at ?? "",
    lastSeen: device.last_seen ?? "",
    revoked: device.revoked === true,
    you: device.device_id === answer.you,
  }));
}

/** Revokes another enrolled device (DELETE /v1/devices/{id}); returns once revoked. */
export async function revokeDevice(serverUrl: string, token: string, deviceId: string): Promise<void> {
  const base = checkServerUrl(serverUrl);
  await request(base, `/v1/devices/${encodeURIComponent(deviceId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

// ── First device: local first-run bootstrap & setup QR ───────────────────────────

/**
 * Local bundled-web first-run enrollment (POST /v1/devices/bootstrap): works once when the
 * server has zero enrolled devices and no account yet, returning this browser's own device token.
 */
export async function bootstrapLocalDevice(options: {
  serverUrl: string;
  deviceId: string;
  name: string;
}): Promise<{ serverUrl: string; token: string }> {
  const serverUrl = checkServerUrl(options.serverUrl);
  const answer = await request<{ device_id?: string; token?: string }>(serverUrl, "/v1/devices/bootstrap", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ device_id: options.deviceId, name: options.name }),
  });
  if (typeof answer.token !== "string" || answer.token === "") {
    throw new PairingFlowError("enroll", "the server returned no token");
  }
  return { serverUrl, token: answer.token };
}

/**
 * The operator's setup QR holds the *master* token; the device trades it for its own and
 * forgets it (spec §First device). Returns this device's token, already enrolled.
 */
export async function enrollFromMaster(options: {
  serverUrl: string;
  masterToken: string;
  deviceId: string;
  name: string;
}): Promise<{ serverUrl: string; token: string }> {
  const serverUrl = checkServerUrl(options.serverUrl);
  try {
    const answer = await enrollDevice({
      baseUrl: serverUrl,
      masterToken: options.masterToken,
      deviceId: options.deviceId,
      name: options.name,
    });
    return { serverUrl, token: answer.token };
  } catch (cause) {
    const code = cause instanceof SyncError ? cause.code : "";
    throw new PairingFlowError(
      code === "unauthorized" ? "enroll" : code === "network" ? "network" : "server",
      message(cause),
    );
  }
}

// ── Bootstrap values the onboarding cannot persist itself ────────────────────────

/**
 * Onboarding unmounts the moment the vault opens (the shell takes over), so the server token
 * and the vault name it collected would be lost. They are queued here and the first view that
 * has a `Workspace` — the settings modal, mounted with the shell — flushes them. Nothing secret
 * is kept: the token is a server credential, the name is a title. Both are prepared before the
 * vault opens (the device id is seeded in the vault's meta), so the queue is only the write.
 */
export interface PendingSetup {
  serverUrl?: string;
  token?: string;
  vaultName?: string;
}

let pending: PendingSetup | null = null;

export function queueSetup(setup: PendingSetup): void {
  pending = { ...pending, ...setup };
}

export function takeSetup(): PendingSetup | null {
  const current = pending;
  pending = null;
  return current;
}

/** Writes the queued values through the workspace (sync settings are sealed by state/sync). */
export async function flushSetup(ws: Workspace, setup: PendingSetup): Promise<void> {
  if (setup.vaultName !== undefined && setup.vaultName !== "") {
    await ws.setMeta("vault_name", setup.vaultName);
  }
  if (setup.serverUrl !== undefined && setup.token !== undefined && setup.token !== "") {
    await saveSyncSettings(ws, { url: setup.serverUrl, token: setup.token });
  }
}

// ── Transport ───────────────────────────────────────────────────────────────────

/** A device id of the shape the workspace mints, for a device that has no workspace yet. */
export function newDeviceId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return `dev_${hex}`;
}

/**
 * One request to the pairing/devices surface. `send` only converts transport failures; `request`
 * additionally rejects a non-2xx answer and parses the JSON body.
 */
export async function send(serverUrl: string, path: string, init: RequestInit = {}): Promise<Response> {
  const url = `${serverUrl.replace(/\/+$/, "")}${path}`;
  try {
    return await fetch(url, { ...init, cache: "no-store", credentials: "omit" });
  } catch (cause) {
    if (isAbort(cause)) throw cause;
    throw new PairingFlowError("network", message(cause));
  }
}

export async function request<T>(serverUrl: string, path: string, init: RequestInit = {}): Promise<T> {
  const response = await send(serverUrl, path, init);
  if (!response.ok) {
    throw new PairingFlowError(failureOf(response.status), await errorDetail(response));
  }
  return (await response.json().catch(() => ({}))) as T;
}

export function failureOf(status: number): PairingFailure {
  if (status === 404 || status === 409 || status === 410) return "expired";
  if (status === 401 || status === 403) return "enroll";
  return "server";
}

export async function errorDetail(response: Response): Promise<string> {
  const text = await response.text().catch(() => "");
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } };
    return parsed.error?.message ?? `${response.status}`;
  } catch {
    return `${response.status} ${text.slice(0, DETAIL_CHARS)}`.trim();
  }
}

/**
 * Polls `read` until it answers non-null: the two sides wait for each other by design. A
 * pairing row expires server-side after `PAIRING_TTL_MS` and every later poll answers 404, so
 * the wait stops there instead of spinning forever.
 */
async function poll<T>(read: () => Promise<T | null>, signal?: AbortSignal): Promise<T> {
  const deadline = Date.now() + PAIRING_TTL_MS;
  for (;;) {
    const value = await read();
    if (value !== null) return value;
    if (Date.now() > deadline) throw new PairingFlowError("expired", "the pairing expired");
    await wait(POLL_MS, signal);
  }
}

export function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** The pasted text is the QR JSON exactly as the other device shows it (spec §Pairing). */
function decodeQrText(text: string): PairingQrPayload {
  try {
    return decodePairingQr(text.trim());
  } catch (cause) {
    throw new PairingFlowError("qr", message(cause));
  }
}

export function checkServerUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new PairingFlowError("qr", "server_url is not a URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new PairingFlowError("qr", `unsupported scheme ${url.protocol}`);
  }
  const path = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${path === "/" ? "" : path}`;
}

/** A plain-http URL cannot carry a real pinned fingerprint: that QR is a lie, do not use it. */
function checkPinnedFingerprint(serverUrl: string, tlsFp: string): void {
  if (serverUrl.startsWith("http:") && tlsFp !== NO_TLS_FINGERPRINT) {
    throw new PairingFlowError("tls", "http server with a pinned fingerprint");
  }
}

export function isAbort(cause: unknown): boolean {
  return cause instanceof DOMException
    ? cause.name === "AbortError"
    : cause instanceof Error && cause.name === "AbortError";
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
