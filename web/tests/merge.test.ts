// spec/fixtures/merge: the pairwise merge contract (spec/merge.md §Merge), in both orders.
//
// The fixture pins the fields the contract defines; the whole converged state (everything but
// the local presentation fields) must additionally be symmetric and idempotent.

import { describe, expect, it } from 'vitest';
import { canonicalJson, Json, JsonObject } from '../src/core/model/wire';
import { readWireObject, WireObject, wireObjectJson } from '../src/core/model/wireobject';
import { blockIds, wireBlocks } from '../src/core/merge/blocks';
import { merge, renderAnchorOrder } from '../src/core/merge/merge';

interface MergeFixture {
  name?: string;
  a: Json;
  b: Json;
  expect: JsonObject;
}

type GlobFn = (
  pattern: string,
  options: { eager: true; import: 'default' },
) => Record<string, unknown>;

const fixtures = (import.meta as unknown as { glob: GlobFn }).glob(
  '../../spec/fixtures/merge/*.json',
  { eager: true, import: 'default' },
) as Record<string, MergeFixture>;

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

/**
 * The converged state (spec/merge.md §Merge algebra): everything the synced object is, minus the
 * local presentation fields (`content`, `updated_at`) that are not part of the guarantee.
 */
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

/**
 * A state a client could have written (spec/merge.md §Stamp): flat blocks, a live stamp and an
 * anchor per live block, no tombstone for a live block, no live stamp for a dead one, and
 * anchors that render as its own sequence (no cycle). The algebra is stated over states like
 * these; hand-made `yaop-sync/1` data (nested groups, no metadata, cyclic anchors) can still be
 * merged, it is just not a fixed point.
 */
function closed(o: WireObject): boolean {
  const raw = o.properties['blocks'];
  if (
    Array.isArray(raw) &&
    raw.some(
      (b) => typeof b === 'object' && b !== null && !Array.isArray(b) && b['type'] === 'group',
    )
  ) {
    return false;
  }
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

describe('merge fixtures', () => {
  it('reads every fixture file of spec/fixtures/merge', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const path of files) {
      const fixture = fixtures[path]!;
      expect(fixture.a, `${label(path)} a`).toBeDefined();
      expect(fixture.b, `${label(path)} b`).toBeDefined();
      expect(typeof fixture.expect, `${label(path)} expect`).toBe('object');
    }
  });

  for (const path of files) {
    const fixture = fixtures[path]!;
    const where = label(path);
    const a = readWireObject(fixture.a);
    const b = readWireObject(fixture.b);
    const sides = [
      ['a', a],
      ['b', b],
    ] as const;

    it(`${where}: merge(a,b) and merge(b,a) match the fixture`, () => {
      check(`${where} merge(a,b)`, merge(a, b), fixture.expect);
      check(`${where} merge(b,a)`, merge(b, a), fixture.expect);
    });

    it(`${where}: commutes, and is idempotent on the states a client writes`, () => {
      expect(converged(merge(a, b)), `${where} commutative`).toBe(converged(merge(b, a)));
      for (const [side, state] of sides) {
        if (!closed(state)) continue;
        expect(converged(merge(state, state)), `${where} idempotent (${side})`).toBe(
          converged(state),
        );
      }
    });
  }

  it('returns a value: editing the result never touches either input', () => {
    const mutateBlocks = (props: JsonObject): void => {
      const blocks = props['blocks'];
      if (!Array.isArray(blocks)) return;
      for (const blk of blocks) {
        if (typeof blk === 'object' && blk !== null && !Array.isArray(blk)) blk['text'] = 'mutado';
      }
      blocks.push({ id: 'zz', type: 'paragraph', text: 'extra' });
    };
    for (const path of files) {
      const fixture = fixtures[path]!;
      const a = readWireObject(fixture.a);
      const b = readWireObject(fixture.b);
      const beforeA = converged(a);
      const beforeB = converged(b);
      const out = merge(a, b);
      mutateBlocks(out.properties);
      out.properties['injected'] = true;
      out.title_runs?.push({ text: 'extra' });
      for (const anchor of Object.values(out.block_anchor)) anchor.after = 'zz';
      expect(converged(a), `${label(path)} a untouched`).toBe(beforeA);
      expect(converged(b), `${label(path)} b untouched`).toBe(beforeB);
    }
  });
});
