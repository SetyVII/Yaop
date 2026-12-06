// Device-held Vault Key for the web client (product §15.2: "the VK is wrapped by the system
// keystore"). The browser's equivalent of the Android Keystore is a non-extractable WebCrypto
// key kept in IndexedDB: script can use it to unwrap the VK but can never read its bytes, and
// it never leaves this browser profile. Opening YAOP needs no username or password; the
// 24-word phrase stays the only recovery path, and Settings can still add a password lock
// (`keystore.ts`), which removes this record.

const DB_NAME = 'yaop-web-device';
const DB_VERSION = 1;
const STORE = 'vaults';
const AAD = new TextEncoder().encode('yaop-web-device/v1');

interface DeviceVault {
  vaultId: string;
  kek: CryptoKey;
  iv: Uint8Array<ArrayBuffer>;
  wrapped: Uint8Array<ArrayBuffer>;
  updatedAt: number;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('device key request failed'));
  });
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'vaultId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('cannot open device key store'));
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, mode);
    const result = await request(run(tx.objectStore(STORE)));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('device key transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('device key transaction aborted'));
    });
    return result;
  } finally {
    db.close();
  }
}

/** Keeps `vk` in this browser under a fresh non-extractable key. Never mutates `vk`. */
export async function saveDeviceVault(vk: Uint8Array, vaultId: string): Promise<void> {
  if (vk.length !== 32) throw new Error('vault key must be 32 bytes');
  const kek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapped = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AAD }, kek, new Uint8Array(vk)),
  );
  const row: DeviceVault = { vaultId, kek, iv, wrapped, updatedAt: Date.now() };
  await withStore('readwrite', (store) => store.put(row));
}

/** The most recently saved device-held VK, or null when this browser holds none. */
export async function loadDeviceVault(): Promise<Uint8Array | null> {
  const rows = await withStore('readonly', (store) => store.getAll() as IDBRequest<DeviceVault[]>);
  const latest = rows.sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (!latest) return null;
  const vk = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: latest.iv, additionalData: AAD }, latest.kek, latest.wrapped),
  );
  if (vk.length !== 32) throw new Error('device vault key is corrupt');
  return vk;
}

export async function hasDeviceVault(): Promise<boolean> {
  return (await withStore('readonly', (store) => store.count())) > 0;
}

export async function forgetDeviceVault(vaultId: string): Promise<void> {
  await withStore('readwrite', (store) => store.delete(vaultId));
}
