// Synced options come in several shapes; the web must normalise them (a bad one blanked the editor).

import { describe, expect, it } from 'vitest';
import { paletteName, readOptions, readTypeDef } from '../src/core/model/typedef';

describe('readOptions', () => {
  it('accepts spec, type-op and plain-string shapes', () => {
    expect(
      readOptions([
        { id: 'a', labels: { en: 'A', es: 'A' }, color: 'blue' },
        { id: 'b', label: 'Bee', color: '#7B91AE' },
        'c',
        { label: 'Only label' },
        null,
        { color: 'red' },
      ]),
    ).toEqual([
      { id: 'a', labels: { en: 'A', es: 'A' }, color: 'blue' },
      { id: 'b', labels: { en: 'Bee' }, color: '#7B91AE' },
      { id: 'c', labels: { en: 'c', es: 'c' }, color: 'gray' },
      { id: 'Only label', labels: { en: 'Only label' }, color: 'gray' },
    ]);
  });

  it('is applied by readTypeDef', () => {
    const def = readTypeDef({ id: 'weblink', properties: [{ key: 'topics', kind: 'multi_select', options: ['x'] }] });
    expect(def?.properties[0]?.options?.[0]?.labels).toEqual({ en: 'x', es: 'x' });
  });

  it('paletteName tolerates a missing color', () => {
    expect(paletteName(undefined)).toBe('gray');
  });
});
