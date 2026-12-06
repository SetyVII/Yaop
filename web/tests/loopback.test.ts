import { describe, expect, it } from 'vitest';
import { isLoopbackUrl } from '../src/views/pairingflow';

describe('isLoopbackUrl', () => {
  it('flags addresses only this machine can use', () => {
    for (const u of ['http://localhost:8765', 'http://127.0.0.1:8765', 'http://[::1]:8765']) expect(isLoopbackUrl(u)).toBe(true);
    for (const u of ['http://192.168.1.20:8765', 'https://yaop.example.net', 'not a url']) expect(isLoopbackUrl(u)).toBe(false);
  });
});
