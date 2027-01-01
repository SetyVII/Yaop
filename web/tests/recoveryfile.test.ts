import { describe, expect, it } from 'vitest';
import { BIP39_WORDLIST } from '../src/core/crypto/wordlist';
import { extractRecoveryPhrase, formatRecoveryFile } from '../src/core/crypto/recoveryfile';
import { newVaultKey, vaultFromPhrase, vaultPhrase } from '../src/core/vault';

describe('recoveryfile', () => {
  it('round-trips a real 24-word phrase through .txt and .md in es and en', async () => {
    const vk = newVaultKey();
    const phrase = await vaultPhrase(vk);

    for (const format of ['txt', 'md'] as const) {
      for (const lang of ['es', 'en'] as const) {
        const file = formatRecoveryFile(phrase, {
          format,
          lang,
          vaultName: 'Mi Bóveda',
          username: 'sety',
          serverUrl: 'http://localhost:8765',
          createdAt: new Date('2026-01-01T00:00:00Z'),
        });
        expect(file.filename.endsWith(`.${format}`)).toBe(true);
        const extracted = extractRecoveryPhrase(file.content, BIP39_WORDLIST);
        expect(extracted).toBe(phrase);
        const recoveredVk = await vaultFromPhrase(extracted!);
        expect(recoveredVk).toEqual(vk);
      }
    }
  });

  it('extracts a plain 24-word file or handwritten numbered list', async () => {
    const phrase = await vaultPhrase(newVaultKey());
    const words = phrase.split(' ');

    expect(extractRecoveryPhrase(`  ${phrase.toUpperCase()}  \n`, BIP39_WORDLIST)).toBe(phrase);

    const handwritten = [
      'Mis notas personales',
      ...words.map((w, i) => `${i + 1}) ${w}`),
      'fin',
    ].join('\n');
    expect(extractRecoveryPhrase(handwritten, BIP39_WORDLIST)).toBe(phrase);
  });

  it('returns null for files without 24 valid BIP39 words', () => {
    expect(extractRecoveryPhrase('hello world not a recovery phrase', BIP39_WORDLIST)).toBeNull();
    expect(extractRecoveryPhrase('abandon '.repeat(23).trim(), BIP39_WORDLIST)).toBeNull();
  });
});
