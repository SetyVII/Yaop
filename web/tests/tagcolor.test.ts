// spec/fixtures/tags/colors.json: the same tag colour on every client.
import { describe, expect, it } from 'vitest';
import fixture from '../../spec/fixtures/tags/colors.json';
import { tagColorHex, tagColorName, tagDefaultColor } from '../src/core/model/tagcolor';
import { tagKey } from '../src/core/model/spans';

describe('tag colours', () => {
  it('canonical hex per palette name', () => {
    for (const [name, hex] of Object.entries(fixture.palette)) expect(tagColorHex(name)).toBe(hex);
  });
  it('reads every stored value as the same name', () => {
    for (const c of fixture.read) expect(tagColorName(c.value), c.value).toBe(c.name ?? '');
  });
  it('default colour from the tag key', () => {
    for (const c of fixture.default) {
      expect(tagKey(c.tag)).toBe(c.key);
      expect(tagDefaultColor(c.tag), c.tag).toBe(c.name);
    }
  });
});
