import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  AUTH_DB_NAME,
  InvalidCredentialsError,
  deleteAccountByVaultId,
  getAccount,
  listAccounts,
  loginWithPassword,
  saveAccount,
  unwrapVaultKey,
  wrapVaultKey,
} from '../src/core/storage/keystore';
import { newVaultKey, openVault, vaultIdOf } from '../src/core/vault';

async function clearAuthDb(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(AUTH_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

describe('keystore: password-wrapped vault key', () => {
  beforeEach(async () => {
    await clearAuthDb();
  });

  it('wraps and unwraps a 32-byte VK with username and password', async () => {
    const vk = newVaultKey();
    const session = await openVault(vk);
    const vaultId = vaultIdOf(session);

    // Low iteration count in unit tests to stay fast; production uses PBKDF2_ITERATIONS.
    const wrapped = await wrapVaultKey(vk, 'Alice', 'secret-pass', vaultId, 1_000);
    expect(wrapped.username).toBe('alice');
    expect(wrapped.displayName).toBe('Alice');
    expect(wrapped.wrappedVk.length).toBe(48); // 32 bytes + 16-byte Poly1305 tag
    // Raw VK bytes must not appear inside the wrapped blob.
    expect(Buffer.from(wrapped.wrappedVk).includes(Buffer.from(vk))).toBe(false);

    const unwrapped = await unwrapVaultKey(wrapped, '  ALICE ', 'secret-pass');
    expect(unwrapped).toEqual(vk);
  });

  it('rejects wrong password, wrong username, or tampered ciphertext', async () => {
    const vk = newVaultKey();
    const wrapped = await wrapVaultKey(vk, 'bob', 'hunter22', 'vault-1', 1_000);

    await expect(unwrapVaultKey(wrapped, 'bob', 'wrong-pass')).rejects.toBeInstanceOf(InvalidCredentialsError);
    await expect(unwrapVaultKey(wrapped, 'alice', 'hunter22')).rejects.toBeInstanceOf(InvalidCredentialsError);

    const tampered = { ...wrapped, wrappedVk: new Uint8Array(wrapped.wrappedVk) };
    tampered.wrappedVk[0]! ^= 0xff;
    await expect(unwrapVaultKey(tampered, 'bob', 'hunter22')).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  it('persists accounts in IndexedDB, replaces old username on rename/reset, and deletes by vaultId', async () => {
    const vk = newVaultKey();
    const first = await wrapVaultKey(vk, 'sety', 'pass-one', 'v1', 1_000);
    await saveAccount(first);

    const loginOk = await loginWithPassword('sety', 'pass-one');
    expect(loginOk.vk).toEqual(vk);
    expect(loginOk.account.displayName).toBe('sety');

    // Password reset / rename for the same vaultId replaces the old username entry.
    const renamed = await wrapVaultKey(vk, 'SetyVII', 'pass-two', 'v1', 1_000);
    await saveAccount(renamed);

    expect(await getAccount('sety')).toBeNull();
    const accounts = await listAccounts();
    expect(accounts).toHaveLength(1);
    expect(accounts[0]!.username).toBe('setyvii');
    expect(accounts[0]!.displayName).toBe('SetyVII');

    await expect(loginWithPassword('SetyVII', 'pass-one')).rejects.toBeInstanceOf(InvalidCredentialsError);
    const loginNew = await loginWithPassword('SetyVII', 'pass-two');
    expect(loginNew.vk).toEqual(vk);

    await deleteAccountByVaultId('v1');
    expect(await listAccounts()).toHaveLength(0);
  });
});
