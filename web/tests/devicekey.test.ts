import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { forgetDeviceVault, hasDeviceVault, loadDeviceVault, saveDeviceVault } from '../src/core/storage/devicekey';
import { newVaultKey } from '../src/core/vault';

describe('devicekey: vault key held by this browser', () => {
  it('saves, loads and forgets a VK without any password', async () => {
    expect(await loadDeviceVault()).toBeNull();
    const vk = newVaultKey();
    const copy = new Uint8Array(vk);
    await saveDeviceVault(vk, 'v1');
    expect(vk).toEqual(copy); // not mutated
    expect(await hasDeviceVault()).toBe(true);
    expect(await loadDeviceVault()).toEqual(copy);
    await forgetDeviceVault('v1');
    expect(await hasDeviceVault()).toBe(false);
    expect(await loadDeviceVault()).toBeNull();
  });

  it('opens the most recently saved vault', async () => {
    const a = newVaultKey();
    const b = newVaultKey();
    await saveDeviceVault(a, 'a');
    await new Promise((r) => setTimeout(r, 5));
    await saveDeviceVault(b, 'b');
    expect(await loadDeviceVault()).toEqual(b);
    await forgetDeviceVault('a');
    await forgetDeviceVault('b');
  });
});
