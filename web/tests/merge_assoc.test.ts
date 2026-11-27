// spec/fixtures/merge_assoc: the merge algebra over three devices (spec/merge.md §Merge algebra).
//
// Idempotency, commutativity and associativity must hold for every permutation and every
// grouping, and every final state must be exactly the fixture's `expect`.

import { describe, expect, it } from 'vitest';
import { canonicalJson, Json, JsonObject } from '../src/core/model/wire';
import { readWireObject, WireObject, wireObjectJson } from '../src/core/model/wireobject';
import { blockIds, wireBlocks } from '../src/core/merge/blocks';
import { merge, renderAnchorOrder } from '../src/core/merge/merge';

interface AssocFixture {
  name?: string;
  ancestor?: Json;
  a: Json;
  b: Json;
  c: Json;
  expect: JsonObject;
}

type GlobFn = (
  pattern: string,
  options: { eager: true; import: 'default' },
) => Record<string, unknown>;

const fixtures = (import.meta as unknown as { glob: GlobFn }).glob(
  '../../spec/fixtures/merge_assoc/*.json',
  { eager: true, import: 'default' },
) as Record<string, AssocFixture>;

const files = Object.keys(fixtures).sort();

function label(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function hasOwn(o: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, key);
}

/** Every key the fixture pins, compared as canonical JSON (a missing map is an empty one). */
function check(where: string, got: WireObject, expectValues: JsonObject): void {
  const json = wireObjectJson(got);
  for (const [key, want] of Object.entries(expectValues)) {
    expect(canonicalJson(json[key] ?? {}), `${where} ${key}`).toBe(canonicalJson(want));
  }
}

/** The converged state, minus the local presentation fields (spec/merge.md §Merge 6). */
function converged(o: WireObject): string {
  return canonicalJson([
    o.id,
    o.title,
    o.title_runs,
    o.type_id,
    o.properties,
    o.links,
    o.property_links,
    o.created_at,
    o.hlc,
    o.trashed_at,
    o.schema_version,
    o.field_hlc,
    o.block_hlc,
    o.deleted_blocks,
    wireObjectJson(o)['block_anchor'] ?? null,
  ]);
}

/** A state a client could have written, so `merge(x,x) == x` must hold for it. */
function closed(o: WireObject): boolean {
  const ids = blockIds(wireBlocks(o.properties));
  const live = new Set(ids);
  for (const id of ids) {
    if (!hasOwn(o.block_hlc, id) || !hasOwn(o.block_anchor, id)) return false;
    if (hasOwn(o.deleted_blocks, id)) return false;
  }
  for (const id of Object.keys(o.block_hlc)) {
    if (!live.has(id)) return false;
  }
  return canonicalJson(renderAnchorOrder(o.block_anchor, ids)) === canonicalJson(ids);
}

/** The 6 permutations of the three devices. */
const PERMUTATIONS = [
  ['a', 'b', 'c'],
  ['a', 'c', 'b'],
  ['b', 'a', 'c'],
  ['b', 'c', 'a'],
  ['c', 'a', 'b'],
  ['c', 'b', 'a'],
] as const;

describe('merge_assoc fixtures', () => {
  it('reads every fixture file of spec/fixtures/merge_assoc', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const path of files) {
      const fixture = fixtures[path]!;
      for (const side of ['a', 'b', 'c'] as const) {
        expect(fixture[side], `${label(path)} ${side}`).toBeDefined();
      }
      expect(typeof fixture.expect, `${label(path)} expect`).toBe('object');
    }
  });

  for (const path of files) {
    const fixture = fixtures[path]!;
    const where = label(path);
    const states = {
      a: readWireObject(fixture.a),
      b: readWireObject(fixture.b),
      c: readWireObject(fixture.c),
    } as const;

    it(`${where}: every device state is a fixed point (idempotency)`, () => {
      for (const [side, state] of Object.entries(states)) {
        expect(closed(state), `${where}/${side} is a closed state`).toBe(true);
        expect(converged(merge(state, state)), `${where}/${side} merge(x,x)`).toBe(
          converged(state),
        );
      }
      // Commutativity, pairwise, for every pair of the three devices.
      for (const one of ['a', 'b', 'c'] as const) {
        for (const other of ['a', 'b', 'c'] as const) {
          const forward = converged(merge(states[one], states[other]));
          const backward = converged(merge(states[other], states[one]));
          expect(forward, `${where} merge(${one},${other})`).toBe(backward);
        }
      }
    });

    it(`${where}: all 6 permutations and both groupings give exactly the fixture`, () => {
      const results: string[] = [];
      for (const [first, second, third] of PERMUTATIONS) {
        const x = states[first];
        const y = states[second];
        const z = states[third];
        const grouping = `${first}${second}${third}`;
        const left = merge(merge(x, y), z);
        const right = merge(x, merge(y, z));
        const swapped = merge(z, merge(y, x));
        expect(converged(left), `${where}/${grouping} (xy)z == x(yz)`).toBe(converged(right));
        expect(converged(left), `${where}/${grouping} (xy)z == z(yx)`).toBe(converged(swapped));
        check(`${where}/${grouping} (xy)z`, left, fixture.expect);
        check(`${where}/${grouping} x(yz)`, right, fixture.expect);
        check(`${where}/${grouping} z(yx)`, swapped, fixture.expect);
        results.push(converged(left), converged(right), converged(swapped));
      }
      // Every one of the 18 folds lands on the same bytes.
      expect(new Set(results).size, `${where} all folds converge`).toBe(1);
    });

    if (fixture.ancestor !== undefined) {
      it(`${where}: the ancestor is a closed state too`, () => {
        expect(closed(readWireObject(fixture.ancestor))).toBe(true);
      });
    }
  }
});
