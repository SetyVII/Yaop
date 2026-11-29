// Username + password sign-in over /v1/auth/* (spec/auth.md).
//
//   N (this browser, new)                    A (an enrolled device)
//   prelogin → salt, kdf; Argon2id → auth_key
//   POST login {auth_key, eph_pub} ─────────► login_request (stream / GET /v1/auth/logins)
//                                            POST answer {a_pub}
//   GET login/{id} → a_pub → the 6 digits    the same 6 digits, Approve / Deny
//                                            POST approve <sealed VK> + enroll key
//   GET transfer → VK; POST enroll → token
//
// The crypto is `core/crypto/login.ts` + `core/crypto/pairing.ts`; this file only moves the
// values and gives the UI failures it can explain. The password never leaves the browser.

import {
  DEFAULT_LOGIN_KDF,
  b64url,
  fromB64url,
  kdfOk,
  loginAuthKey,
  loginRecoveryKey,
  loginStretch,
  normalizeUsername,
  type LoginKdf,
} from "../core/crypto/login";
import {
  decodePublicKey,
  encodePublicKey,
  newEphemeralPrivateKey,
  openPairingVk,
  pairingEnrollKey,
  pairingShortCode,
  publicKeyFromPrivate,
  sealPairingVk,
  x25519Shared,
} from "../core/crypto/pairing";
import { checkServerUrl, errorDetail, isAbort, send, wait } from "./pairingflow";

const POLL_MS = 1500;
const LOGIN_TTL_MS = 5 * 60_000;

export type LoginFailure = "network" | "username" | "credentials" | "rate" | "denied" | "expired" | "kdf" | "transfer" | "server";

export class LoginFlowError extends Error {
  constructor(
    readonly failure: LoginFailure,
    readonly retryAfter = 0,
    detail = "",
  ) {
    super(detail === "" ? `login: ${failure}` : `login: ${failure} (${detail})`);
    this.name = "LoginFlowError";
  }
}

async function call<T>(serverUrl: string, path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await send(serverUrl, path, init);
  } catch (cause) {
    if (isAbort(cause)) throw cause;
    throw new LoginFlowError("network");
  }
  if (!response.ok) throw await toFailure(response);
  if (response.status === 204) return undefined as T;
  return (await response.json().catch(() => ({}))) as T;
}

async function toFailure(response: Response): Promise<LoginFlowError> {
  const detail = await errorDetail(response);
  const retry = Number(response.headers.get("Retry-After") ?? "0") || 0;
  if (response.status === 401) return new LoginFlowError("credentials", 0, detail);
  if (response.status === 429) return new LoginFlowError("rate", retry, detail);
  if (response.status === 404 || response.status === 409) return new LoginFlowError("expired", 0, detail);
  return new LoginFlowError("server", 0, detail);
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const bearer = (token: string): Record<string, string> => ({ Authorization: `Bearer ${token}` });

// ── The new device ───────────────────────────────────────────────────────────────

export interface LoginStart {
  serverUrl: string;
  username: string;
  authKey: string;
}

/** Prelogin + Argon2id: everything before the request leaves the browser. */
export async function prepareLogin(serverUrl: string, username: string, password: string): Promise<LoginStart> {
  const base = checkServerUrl(serverUrl);
  const user = normalizeUsername(username.trim());
  if (user === null) throw new LoginFlowError("username");
  const pre = await call<{ salt?: string; kdf?: LoginKdf }>(base, `/v1/auth/prelogin?username=${encodeURIComponent(user)}`);
  const kdf = pre.kdf ?? DEFAULT_LOGIN_KDF;
  if (!kdfOk(kdf) || typeof pre.salt !== "string") throw new LoginFlowError("kdf");
  const stretched = await loginStretch(password, fromB64url(pre.salt), kdf);
  const authKey = await loginAuthKey(stretched);
  stretched.fill(0);
  return { serverUrl: base, username: user, authKey };
}

export interface PendingLogin {
  start: LoginStart;
  loginId: string;
  privateKey: Uint8Array;
}

/** POST /v1/auth/login with a fresh ephemeral key: the enrolled devices get "is it you?". */
export async function requestLogin(start: LoginStart, name: string): Promise<PendingLogin> {
  const privateKey = newEphemeralPrivateKey();
  const answer = await call<{ login_id?: string }>(
    start.serverUrl,
    "/v1/auth/login",
    json({
      username: start.username,
      auth_key: start.authKey,
      eph_pub: encodePublicKey(publicKeyFromPrivate(privateKey)),
      name,
      platform: "web",
    }),
  );
  if (typeof answer.login_id !== "string") throw new LoginFlowError("server", 0, "no login_id");
  return { start, loginId: answer.login_id, privateKey };
}

/** Waits for an enrolled device to answer; returns the shared secret and the digits to show. */
export async function awaitAnswer(
  pending: PendingLogin,
  signal?: AbortSignal,
): Promise<{ shared: Uint8Array; code: string }> {
  const aPub = await pollState(pending, (state) => (typeof state.a_pub === "string" ? state.a_pub : null), signal);
  const shared = x25519Shared(pending.privateKey, decodePublicKey(aPub));
  return { shared, code: await pairingShortCode(shared) };
}

/** Waits for the approval, opens the VK and redeems this device's own token. */
export async function awaitApproval(
  pending: PendingLogin,
  shared: Uint8Array,
  deviceIdFor: (vk: Uint8Array) => Promise<string>,
  name: string,
  signal?: AbortSignal,
): Promise<{ vk: Uint8Array; token: string }> {
  await pollState(pending, (state) => (state.has_transfer === true ? true : null), signal);
  const base = pending.start.serverUrl;
  const response = await send(base, `/v1/auth/login/${pending.loginId}/transfer`, { signal });
  if (!response.ok) throw await toFailure(response);
  let vk: Uint8Array;
  try {
    vk = (await openPairingVk(shared, pending.loginId, new Uint8Array(await response.arrayBuffer()))).vk;
  } catch {
    throw new LoginFlowError("transfer");
  }
  const deviceId = await deviceIdFor(vk);
  const enrolled = await call<{ token?: string }>(
    base,
    `/v1/auth/login/${pending.loginId}/enroll`,
    json({ device_id: deviceId, name, enroll_key: await pairingEnrollKey(shared) }),
  );
  if (typeof enrolled.token !== "string") throw new LoginFlowError("server", 0, "no token");
  return { vk, token: enrolled.token };
}

/** No device at hand: username + password + the phrase give a token at once. */
export async function loginWithPhrase(
  start: LoginStart,
  vk: Uint8Array,
  deviceId: string,
  name: string,
): Promise<string> {
  const answer = await call<{ token?: string }>(
    start.serverUrl,
    "/v1/auth/login",
    json({
      username: start.username,
      auth_key: start.authKey,
      recovery_key: await loginRecoveryKey(vk),
      device_id: deviceId,
      name,
      platform: "web",
    }),
  );
  if (typeof answer.token !== "string") throw new LoginFlowError("server", 0, "no token");
  return answer.token;
}

async function pollState<T>(
  pending: PendingLogin,
  pick: (state: { state?: string; a_pub?: string | null; has_transfer?: boolean }) => T | null,
  signal?: AbortSignal,
): Promise<T> {
  const deadline = Date.now() + LOGIN_TTL_MS;
  for (;;) {
    const state = await call<{ state?: string; a_pub?: string | null; has_transfer?: boolean }>(
      pending.start.serverUrl,
      `/v1/auth/login/${pending.loginId}`,
      { signal },
    );
    if (state.state === "denied") throw new LoginFlowError("denied");
    const value = pick(state);
    if (value !== null) return value;
    if (Date.now() > deadline) throw new LoginFlowError("expired");
    await wait(POLL_MS, signal);
  }
}

// ── The approving device ─────────────────────────────────────────────────────────

export interface LoginRequest {
  loginId: string;
  name: string;
  platform: string;
  ephPub: string;
  createdAt: string;
}

export async function listLoginRequests(serverUrl: string, token: string): Promise<LoginRequest[]> {
  const answer = await call<{
    logins?: Array<{ login_id?: string; name?: string; platform?: string; eph_pub?: string; created_at?: string }>;
  }>(serverUrl, "/v1/auth/logins", { headers: bearer(token) });
  return (answer.logins ?? [])
    .filter((l) => typeof l.login_id === "string" && typeof l.eph_pub === "string")
    .map((l) => ({
      loginId: l.login_id as string,
      name: l.name ?? "",
      platform: l.platform ?? "",
      ephPub: l.eph_pub as string,
      createdAt: l.created_at ?? "",
    }));
}

export interface LoginAnswer {
  request: LoginRequest;
  shared: Uint8Array;
  code: string;
  enrollKey: string;
}

/** Opening the request answers it: both screens can now show the same digits. */
export async function answerLogin(serverUrl: string, token: string, request: LoginRequest): Promise<LoginAnswer> {
  const privateKey = newEphemeralPrivateKey();
  await call(serverUrl, `/v1/auth/login/${request.loginId}/answer`, {
    ...json({ a_pub: encodePublicKey(publicKeyFromPrivate(privateKey)) }),
    headers: { "Content-Type": "application/json", ...bearer(token) },
  });
  const shared = x25519Shared(privateKey, decodePublicKey(request.ephPub));
  privateKey.fill(0);
  return { request, shared, code: await pairingShortCode(shared), enrollKey: await pairingEnrollKey(shared) };
}

export async function approveLogin(
  serverUrl: string,
  token: string,
  answer: LoginAnswer,
  vk: Uint8Array,
  keyEpoch: number,
): Promise<void> {
  const envelope = await sealPairingVk(answer.shared, answer.request.loginId, vk, keyEpoch);
  await call(serverUrl, `/v1/auth/login/${answer.request.loginId}/approve`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream", "X-YAOP-Enroll-Key": answer.enrollKey, ...bearer(token) },
    body: envelope as unknown as BodyInit,
  });
}

export async function denyLogin(serverUrl: string, token: string, loginId: string): Promise<void> {
  await call(serverUrl, `/v1/auth/login/${loginId}/deny`, { method: "POST", headers: bearer(token) });
}

// ── The account (Settings) ───────────────────────────────────────────────────────

export async function getAccount(serverUrl: string, token: string): Promise<{ username: string } | null> {
  try {
    const answer = await call<{ username?: string }>(serverUrl, "/v1/auth/account", { headers: bearer(token) });
    return typeof answer.username === "string" ? { username: answer.username } : null;
  } catch (cause) {
    if (cause instanceof LoginFlowError && cause.failure === "expired") return null; // 404: off
    throw cause;
  }
}

/** Creates or replaces the account: new salt, Argon2id here, only keys go to the server. */
export async function putAccount(
  serverUrl: string,
  token: string,
  username: string,
  password: string,
  vk: Uint8Array,
): Promise<void> {
  const user = normalizeUsername(username.trim());
  if (user === null) throw new LoginFlowError("username");
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const stretched = await loginStretch(password, salt, DEFAULT_LOGIN_KDF);
  const authKey = await loginAuthKey(stretched);
  stretched.fill(0);
  await call(serverUrl, "/v1/auth/account", {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...bearer(token) },
    body: JSON.stringify({
      username: user,
      salt: b64url(salt),
      kdf: DEFAULT_LOGIN_KDF,
      auth_key: authKey,
      recovery_key: await loginRecoveryKey(vk),
    }),
  });
}

export async function deleteAccount(serverUrl: string, token: string): Promise<void> {
  await call(serverUrl, "/v1/auth/account", { method: "DELETE", headers: bearer(token) });
}

/** A readable name for this browser, sent as the device name ("Firefox on Linux"). */
export function browserName(): string {
  const ua = navigator.userAgent;
  const browser = /Firefox\//.test(ua) ? "Firefox" : /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os === "" ? browser : `${browser} · ${os}`;
}
