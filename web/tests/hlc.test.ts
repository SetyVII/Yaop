// spec/fixtures/hlc: the total order of stamps and the node of a device (spec/merge.md §HLC).

import { describe, expect, it } from 'vitest';
import { compareHlc, hlcNodeFor, HybridLogicalClock, maxHlc } from '../src/core/merge/hlc';

interface HlcCase {
  name?: string;
  a: string;
  b: string;
  cmp: number;
}

interface NodeCase {
  device_id: string;
  node: string;
}

interface HlcFixture {
  cases: HlcCase[];
  nodes?: NodeCase[];
}

type GlobFn = (
  pattern: string,
  options: { eager: true; import: 'default' },
) => Record<string, unknown>;

const fixtures = (import.meta as unknown as { glob: GlobFn }).glob(
  '../../spec/fixtures/hlc/*.json',
  { eager: true, import: 'default' },
) as Record<string, HlcFixture>;

const files = Object.keys(fixtures).sort();

/** `hlc/compare.json` for error messages. */
function label(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function sign(n: number): number {
  return n === 0 ? 0 : n < 0 ? -1 : 1;
}

describe('hlc fixtures', () => {
  it('reads every fixture file of spec/fixtures/hlc', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const path of files) expect(Array.isArray(fixtures[path]?.cases)).toBe(true);
  });

  for (const path of files) {
    const fixture = fixtures[path]!;

    it(`${label(path)}: compare matches the fixture, both ways`, () => {
      for (const c of fixture.cases) {
        const name = `${label(path)}/${c.name ?? ''} compare(${c.a},${c.b})`;
        const want = sign(c.cmp);
        expect(compareHlc(c.a, c.b), name).toBe(want);
        expect(compareHlc(c.b, c.a), `${name} reversed`).toBe(sign(-want));
        expect(compareHlc(c.a, c.a), `${name} reflexive`).toBe(0);
        expect(maxHlc(c.a, c.b), `${name} max`).toBe(want >= 0 ? c.a : c.b);
      }
    });

    it(`${label(path)}: the stamps of the fixture form a total order`, () => {
      const stamps = [...new Set(fixture.cases.flatMap((c) => [c.a, c.b]))].sort(compareHlc);
      for (const x of stamps) {
        for (const y of stamps) {
          for (const z of stamps) {
            if (compareHlc(x, y) <= 0 && compareHlc(y, z) <= 0) {
              expect(compareHlc(x, z), `transitive ${x} <= ${y} <= ${z}`).toBeLessThanOrEqual(0);
            }
          }
        }
      }
    });

    if (fixture.nodes !== undefined) {
      it(`${label(path)}: node is the first 8 hex of SHA-256(device_id)`, async () => {
        for (const n of fixture.nodes ?? []) {
          expect(await hlcNodeFor(n.device_id), `node(${n.device_id})`).toBe(n.node);
        }
      });
    }
  }

  it('a clock is strictly increasing and greater than everything it received', () => {
    const stamps = [
      ...new Set(files.flatMap((path) => fixtures[path]!.cases.flatMap((c) => [c.a, c.b]))),
    ]
      .filter((s) => s !== '')
      .sort(compareHlc);
    const clock = new HybridLogicalClock('aaaaaaaa', () => 0);
    for (const stamp of stamps) clock.receive(stamp);
    let previous = '';
    for (let i = 0; i < 5; i++) {
      const next = clock.next();
      expect(compareHlc(previous, next), `next ${i}`).toBeLessThan(0);
      for (const stamp of stamps) expect(compareHlc(stamp, next)).toBeLessThan(0);
      previous = next;
    }
  });
});
