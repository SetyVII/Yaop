// spec/fixtures/schema: changing an object's type never loses data (spec/schema.md).

import { describe, expect, it } from 'vitest';
import { canonicalJson, JsonObject } from '../src/core/model/wire';
import { changeType } from '../src/core/merge/merge';

interface SchemaCase {
  name?: string;
  object: { type_id: string; properties?: JsonObject };
  to: string;
  to_keys?: string[];
  expect: {
    type_id?: string;
    loose?: string[];
    error?: string;
    properties?: JsonObject;
  };
}

interface SchemaFixture {
  cases: SchemaCase[];
}

type GlobFn = (
  pattern: string,
  options: { eager: true; import: 'default' },
) => Record<string, unknown>;

const fixtures = (import.meta as unknown as { glob: GlobFn }).glob(
  '../../spec/fixtures/schema/*.json',
  { eager: true, import: 'default' },
) as Record<string, SchemaFixture>;

const files = Object.keys(fixtures).sort();

function label(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

describe('schema fixtures', () => {
  it('reads every fixture file of spec/fixtures/schema', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const path of files) expect(Array.isArray(fixtures[path]?.cases)).toBe(true);
  });

  for (const path of files) {
    const cases = fixtures[path]!.cases;

    it(`${label(path)}: changeType(${cases.length} cases)`, () => {
      expect(cases.length).toBeGreaterThan(0);
      for (const c of cases) {
        const where = `${label(path)}/${c.name ?? ''}`;
        const properties = c.object.properties ?? {};
        const result = changeType(c.object.type_id, properties, c.to, c.to_keys ?? []);

        // Nothing is ever renamed, converted or removed (spec/schema.md §3-4).
        expect(canonicalJson(result.properties), `${where} properties are untouched`).toBe(
          canonicalJson(properties),
        );

        if (c.expect.error !== undefined) {
          expect(result.error, `${where} error`).toBe(c.expect.error);
          expect(result.typeId, `${where} type stays`).toBe(c.object.type_id);
          expect(result.loose, `${where} no loose keys`).toEqual([]);
          continue;
        }
        expect(result.error, `${where} error`).toBe('');
        if (c.expect.type_id !== undefined) {
          expect(result.typeId, `${where} type_id`).toBe(c.expect.type_id);
        }
        if (c.expect.loose !== undefined) {
          expect(result.loose, `${where} loose`).toEqual(c.expect.loose);
        }
        if (c.expect.properties !== undefined) {
          expect(canonicalJson(result.properties), `${where} expected properties`).toBe(
            canonicalJson(c.expect.properties),
          );
        }
      }
    });
  }
});
