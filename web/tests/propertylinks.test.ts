// spec/fixtures/property_links/derive.json: the property_links a client writes on save.
import { describe, expect, it } from 'vitest';
import fixture from '../../spec/fixtures/property_links/derive.json';
import { derivePropertyLinks } from '../src/core/merge/blocks';
import type { JsonObject } from '../src/core/model/wire';

describe('spec/fixtures/property_links', () => {
  for (const c of fixture.cases) {
    it(c.name, () => {
      expect(derivePropertyLinks(c.id, c.properties as unknown as JsonObject)).toEqual(c.expect);
    });
  }
});
