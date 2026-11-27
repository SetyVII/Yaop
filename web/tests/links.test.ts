// spec/fixtures/links: `tagKey`, `links` and `property_links` (spec/object.md).

import { describe, expect, it } from 'vitest';
import { compareCodePoints, Json, JsonObject } from '../src/core/model/wire';
import { readWireObject } from '../src/core/model/wireobject';
import { deriveLinks, filterPresent, tagKey } from '../src/core/merge/blocks';

interface TagCase {
  name: string;
  key: string;
}

interface TagFixture {
  cases: TagCase[];
}

interface LinkFixture {
  object: Json;
  expect_links: string[];
  expect_property_links: string[];
}

type GlobFn = (
  pattern: string,
  options: { eager: true; import: 'default' },
) => Record<string, unknown>;

const fixtures = (import.meta as unknown as { glob: GlobFn }).glob(
  '../../spec/fixtures/links/*.json',
  { eager: true, import: 'default' },
) as Record<string, JsonObject>;

const files = Object.keys(fixtures).sort();
const exercised: string[] = [];

function label(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

describe('links fixtures', () => {
  it('reads every fixture file of spec/fixtures/links', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const path of files) {
      const fixture = fixtures[path]!;
      const isTagFile = Array.isArray(fixture['cases']);
      const isLinkFile = fixture['object'] !== undefined;
      expect(isTagFile || isLinkFile, `${label(path)} shape`).toBe(true);
    }
  });

  for (const path of files) {
    const where = label(path);
    const fixture = fixtures[path]!;

    if (Array.isArray(fixture['cases'])) {
      it(`${where}: tagKey is tag_ + lowercase word characters`, () => {
        const tagFixture = fixture as unknown as TagFixture;
        expect(tagFixture.cases.length).toBeGreaterThan(0);
        for (const c of tagFixture.cases) {
          expect(tagKey(c.name), `${where} tagKey(${JSON.stringify(c.name)})`).toBe(c.key);
        }
        exercised.push(where);
      });
      continue;
    }

    it(`${where}: links and property_links are derived, not unioned`, () => {
      const linkFixture = fixture as unknown as LinkFixture;
      const o = readWireObject(linkFixture.object);
      const links = deriveLinks(o);
      expect(links, `${where} links`).toEqual(linkFixture.expect_links);
      // spec/object.md: an ordered set without duplicates, without the object's own id.
      expect(new Set(links).size, `${where} links are unique`).toBe(links.length);
      expect([...links].sort(compareCodePoints), `${where} links are sorted`).toEqual(links);
      expect(links.includes(o.id), `${where} own id excluded`).toBe(false);

      const kept = filterPresent(o.property_links, o.properties);
      expect(kept, `${where} property_links`).toEqual(linkFixture.expect_property_links);
      for (const id of kept) {
        expect(o.property_links, `${where} ${id} came from the input`).toContain(id);
      }
      exercised.push(where);
    });
  }

  it('exercises every fixture file', () => {
    expect([...exercised].sort()).toEqual(files.map(label));
  });
});
