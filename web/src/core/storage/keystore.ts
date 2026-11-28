// Password-wrapped Vault Key storage for the web client.
//
// The 32-byte Vault Key (VK) is never stored in plaintext: it is sealed with a 32-byte Key
// Encryption Key derived from the user's password via PBKDF2-SHA256 (600,000 iterations,
// random 16-byte salt) and XChaCha20-Poly1305 (random 24-byte nonce, AAD bound to the
// normalized username). The wrapped record lives in a dedicated IndexedDB store
// (`yaop-web-auth`), so localStorage stays preferences-only and the 24-word recovery phrase
// is only needed to recover a forgotten password or restore on another device.

import { AeadError, open, randomNonce, seal } from '../crypto/aead';

export const AUTH_DB_NAME = 'yaop-web-auth';
const AUTH_DB_VERSION = 1;
const STORE_ACCOUNTS = 'accounts';

export const PBKDF2_ITERATIONS = 600_000;
export const SALT_BYTES = 16;
export const MIN_PASSWORD_LENGTH = 6;
const AAD_PREFIX = 'yaop-web-wrap/v1:';

const encoder = new TextEncoder();

export class InvalidCredentialsError extends Error {
  constructor(message = 'invalid username or password') {
    super(message);
    this.name = 'InvalidCredentialsError';
  }
}

export interface StoredAccount {
  version: 1;
  /** Normalized login identifier (trimmed, lowercased). */
  username: string;
  /** Username as typed by the user, for display in the header and settings. */
  displayName: string;
  /** Non-secret 16-hex-char fingerprint matching `vaultIdOf(session)`. */
  vaultId: string;
  iterations: number;
  salt: Uint8Array;
  nonce: Uint8Array;
  wrappedVk: Uint8Array;
  updatedAt: number;
}

export interface AccountSummary {
  username: string;
  displayName: string;
  vaultId: string;
  updatedAt: number;
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

function aadFor(normalizedUsername: string): Uint8Array {
  return encoder.encode(`${AAD_PREFIX}${normalizedUsername}`);
}

async function deriveKek(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const base = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  // Copy into a fresh ArrayBuffer-backed view so WebCrypto never rejects a shared view.
  const saltCopy = new Uint8Array(salt);
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltCopy, iterations },
    base,
    256,
  );
  return new Uint8Array(bits);
}

/** Wraps a 32-byte Vault Key under `(username, password)`. Never mutates `vk`. */
export async function wrapVaultKey(
  vk: Uint8Array,
  username: string,
  password: string,
  vaultId: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<StoredAccount> {
  if (vk.length !== 32) throw new Error('vault key must be 32 bytes');
  const normalized = normalizeUsername(username);
  if (normalized === '') throw new Error('username is required');
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const nonce = randomNonce();
  const kek = await deriveKek(password, salt, iterations);
  try {
    const wrappedVk = seal(kek, nonce, vk, aadFor(normalized));
    return {
      version: 1,
      username: normalized,
      displayName: username.trim(),
      vaultId,
      iterations,
      salt,
      nonce,
      wrappedVk,
      updatedAt: Date.now(),
    };
  } finally {
    kek.fill(0);
  }
}

/** Unwraps a stored account back into its 32-byte Vault Key; throws `InvalidCredentialsError`. */
export async function unwrapVaultKey(
  account: StoredAccount,
  username: string,
  password: string,
): Promise<Uint8Array> {
  const normalized = normalizeUsername(username);
  if (normalized === '' || normalized !== account.username || password === '') {
    throw new InvalidCredentialsError();
  }
  const kek = await deriveKek(password, account.salt, account.iterations);
  try {
    const vk = open(kek, account.nonce, account.wrappedVk, aadFor(account.username));
    if (vk.length !== 32) throw new InvalidCredentialsError();
    return vk;
  } catch (cause) {
    if (cause instanceof AeadError || cause instanceof InvalidCredentialsError) {
      throw new InvalidCredentialsError();
    }
    throw cause;
  } finally {
    kek.fill(0);
  }
}

function summaryOf(account: StoredAccount): AccountSummary {
  return {
    username: account.username,
    displayName: account.displayName,
    vaultId: account.vaultId,
    updatedAt: account.updatedAt,
  };
}

// ── IndexedDB persistence (`yaop-web-auth`) ──────────────────────────────────

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('auth store request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('auth store transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('auth store transaction aborted'));
  });
}

function openAuthDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(AUTH_DB_NAME, AUTH_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ACCOUNTS)) {
        db.createObjectStore(STORE_ACCOUNTS, { keyPath: 'username' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('cannot open auth store'));
  });
}

/**
 * Saves an account and removes any older login entry pointing to the same `vaultId`, so
 * renaming a user or resetting a password never leaves stale credentials behind.
 */
export async function saveAccount(account: StoredAccount): Promise<void> {
  const db = await openAuthDb();
  try {
    const tx = db.transaction(STORE_ACCOUNTS, 'readwrite');
    const store = tx.objectStore(STORE_ACCOUNTS);
    const existing = await request(store.getAll() as IDBRequest<StoredAccount[]>);
    for (const row of existing) {
      if (row.vaultId === account.vaultId && row.username !== account.username) {
        store.delete(row.username);
      }
    }
    store.put(account);
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function getAccount(username: string): Promise<StoredAccount | null> {
  const normalized = normalizeUsername(username);
  if (normalized === '') return null;
  const db = await openAuthDb();
  try {
    const tx = db.transaction(STORE_ACCOUNTS, 'readonly');
    const row = await request(tx.objectStore(STORE_ACCOUNTS).get(normalized) as IDBRequest<StoredAccount | undefined>);
    return row ?? null;
  } finally {
    db.close();
  }
}

/** Lists known local accounts, most recently updated first (no key material returned). */
export async function listAccounts(): Promise<AccountSummary[]> {
  const db = await openAuthDb();
  try {
    const tx = db.transaction(STORE_ACCOUNTS, 'readonly');
    const rows = await request(tx.objectStore(STORE_ACCOUNTS).getAll() as IDBRequest<StoredAccount[]>);
    return rows.map(summaryOf).sort((a, b) => b.updatedAt - a.updatedAt);
  } finally {
    db.close();
  }
}

export async function deleteAccountByVaultId(vaultId: string): Promise<void> {
  const db = await openAuthDb();
  try {
    const tx = db.transaction(STORE_ACCOUNTS, 'readwrite');
    const store = tx.objectStore(STORE_ACCOUNTS);
    const rows = await request(store.getAll() as IDBRequest<StoredAccount[]>);
    for (const row of rows) {
      if (row.vaultId === vaultId) store.delete(row.username);
    }
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

/** Verifies `(username, password)` against the local auth store and returns the unwrapped VK. */
export async function loginWithPassword(
  username: string,
  password: string,
): Promise<{ vk: Uint8Array; account: AccountSummary }> {
  const stored = await getAccount(username);
  if (!stored) throw new InvalidCredentialsError();
  const vk = await unwrapVaultKey(stored, username, password);
  return { vk, account: summaryOf(stored) };
}
