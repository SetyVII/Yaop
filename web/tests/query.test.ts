// Conformance of the web query engine with spec/query.md (yaop-query/1).
//
// Every fixture of spec/fixtures/query is read as-is (the same vault, the same `today`) and each
// case must produce exactly the fixture's `expect`: ids, group keys, group order, or the explicit
// error code. Nothing here restates the expected values — the fixtures are the contract.

import { describe, expect, it } from 'vitest';
import { canonicalJson, isJsonObject, type Json, type JsonObject } from '../src/core/model/wire';
import { evaluate } from '../src/core/query/query';
import { sha256Hex } from '../src/core/query/sha256';

import basics from '../../spec/fixtures/query/basics.json';
import dates from '../../spec/fixtures/query/dates.json';
import errors from '../../spec/fixtures/query/errors.json';
import filters from '../../spec/fixtures/query/filters.json';
import group from '../../spec/fixtures/query/group.json';
import sort from '../../spec/fixtures/query/sort.json';

/** One file of spec/fixtures/query, as a client receives it: wire JSON. */
type FixtureCase = { readonly name: string; readonly query: unknown; readonly expect: unknown };
type FixtureFile = {
  readonly name: string;
  readonly today: string;
  readonly objects: readonly unknown[];
  readonly cases: readonly FixtureCase[];
};

const FIXTURES: readonly { readonly file: string; readonly fixture: FixtureFile }[] = [
  { file: 'basics.json', fixture: basics },
  { file: 'dates.json', fixture: dates },
  { file: 'errors.json', fixture: errors },
  { file: 'filters.json', fixture: filters },
  { file: 'group.json', fixture: group },
  { file: 'sort.json', fixture: sort },
];

// The JSON modules type absent keys as `undefined`; the contract works on wire JSON, so the
// fixtures are decoded through text exactly like the objects a client pulls from the server.

function decode(value: unknown): Json {
  return JSON.parse(JSON.stringify(value)) as Json;
}

function decodeQuery(value: unknown): JsonObject {
  const query = decode(value);
  if (!isJsonObject(query)) throw new Error('fixture: a query is not an object');
  return query;
}

function decodeObjects(values: readonly unknown[]): JsonObject[] {
  const decoded = decode(values);
  if (!Array.isArray(decoded)) throw new Error('fixture: the objects are not a list');
  const objects: JsonObject[] = [];
  for (const object of decoded) {
    if (!isJsonObject(object)) throw new Error('fixture: an object is not an object');
    objects.push(object);
  }
  return objects;
}

describe('query: spec/fixtures/query', () => {
  for (const { file, fixture } of FIXTURES) {
    describe(`${file} (today ${fixture.today})`, () => {
      const objects = decodeObjects(fixture.objects);

      it('is the fixture of the same name', () => {
        expect(fixture.name).toBe(file.replace(/\.json$/, ''));
        expect(fixture.cases.length).toBeGreaterThan(0);
      });

      for (const testCase of fixture.cases) {
        it(testCase.name, () => {
          const query = decodeQuery(testCase.query);
          const objectsBefore = canonicalJson(objects);
          const queryBefore = canonicalJson(query);

          const got = evaluate(query, objects, fixture.today);

          expect(canonicalJson(got)).toBe(canonicalJson(decode(testCase.expect)));
          // A query is pure: it never rearranges the vault it reads.
          expect(canonicalJson(objects)).toBe(objectsBefore);
          expect(canonicalJson(query)).toBe(queryBefore);
        });
      }
    });
  }
});

describe('query: sha256 of the random order', () => {
  // Standard SHA-256 vectors (FIPS 180-4), cross-checked against Node's crypto.
  const vectors: readonly (readonly [string, string])[] = [
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    [
      'The quick brown fox jumps over the lazy dog',
      'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592',
    ],
    ['a'.repeat(1000), '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3'],
    ['ñandú:𝔘nicode', '0ea1c3c14ff210e612c4c924f1060fb82c3efd03518a6596a94e229a3a5ebb33'],
  ];

  for (const [input, hex] of vectors) {
    const label = input.length > 20 ? `${input.slice(0, 20)}…` : input;
    it(`hashes ${JSON.stringify(label)}`, () => {
      expect(sha256Hex(input)).toBe(hex);
    });
  }
});
