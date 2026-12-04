// spec/fixtures/types/extend_standard.json: a synced type extends a standard one the same way on
// every client (spec/types.md rule 5).
import { describe, expect, it } from 'vitest';
import fixture from '../../spec/fixtures/types/extend_standard.json';
import { mergeTypeDef, readTypeDef, standardType } from '../src/core/model/typedef';

interface Expect {
  keys: string[];
  kinds: Record<string, string>;
  options: Record<string, string[]>;
}

describe('spec/fixtures/types/extend_standard', () => {
  for (const c of fixture.cases) {
    it(c.name, () => {
      const merged = mergeTypeDef(standardType(c.type_id), readTypeDef(c.synced) ?? undefined);
      const want = c.expect as unknown as Expect;
      expect(merged.properties.map((p) => p.key)).toEqual(want.keys);
      for (const p of merged.properties) {
        if (want.kinds[p.key] !== undefined) expect([p.key, p.kind]).toEqual([p.key, want.kinds[p.key]]);
        if (want.options[p.key] !== undefined) {
          expect([p.key, (p.options ?? []).map((o) => o.id)]).toEqual([p.key, want.options[p.key]]);
        }
      }
    });
  }
});
