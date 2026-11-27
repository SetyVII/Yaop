// spec/fixtures/stamp: the 8 steps of spec/merge.md §Stamp, plus the invariants every client
// must keep (the anchors cover the saved sequence and are causal).

import { describe, expect, it } from 'vitest';
import { canonicalJson, Json, JsonObject } from '../src/core/model/wire';
import {
  emptyMeta,
  metaOf,
  ObjectMeta,
  readWireObject,
  wireObjectJson,
} from '../src/core/model/wireobject';
import { blockIds, wireBlocks } from '../src/core/merge/blocks';
import { compareHlc } from '../src/core/merge/hlc';
import { renderAnchorOrder } from '../src/core/merge/merge';
import { stamp } from '../src/core/merge/stamp';

interface StampFixture {
  name?: string;
  prev: Json | null;
  next: Json;
  /** Optional: the metadata of `prev` as stored, when it is not the one inside `prev`. */
  prev_meta?: Json;
  now: string;
  expect_meta: JsonObject;
  expect_hlc: string;
}

type GlobFn = (
  pattern: string,
  options: { eager: true; import: 'default' },
) => Record<string, unknown>;

const fixtures = (import.meta as unknown as { glob: GlobFn }).glob(
  '../../spec/fixtures/stamp/*.json',
  { eager: true, import: 'default' },
) as Record<string, StampFixture>;

const files = Object.keys(fixtures).sort();

function label(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

describe('stamp fixtures', () => {
  it('reads every fixture file of spec/fixtures/stamp', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const path of files) {
      const fixture = fixtures[path]!;
      expect(typeof fixture.now, `${label(path)} now`).toBe('string');
      expect(typeof fixture.expect_meta, `${label(path)} expect_meta`).toBe('object');
      expect(typeof fixture.expect_hlc, `${label(path)} expect_hlc`).toBe('string');
    }
  });

  for (const path of files) {
    const fixture = fixtures[path]!;
    const where = label(path);
    const prev = fixture.prev === null ? null : readWireObject(fixture.prev);
    const next = readWireObject(fixture.next);
    const prevMeta: ObjectMeta =
      fixture.prev_meta !== undefined
        ? metaOf(readWireObject(fixture.prev_meta))
        : prev === null
          ? emptyMeta()
          : metaOf(prev);
    const meta = stamp(prev, next, prevMeta, fixture.now);
    const saved = wireObjectJson({ ...next, ...meta });
    const ids = blockIds(wireBlocks(next.properties));

    it(`${where}: stamps exactly what changed`, () => {
      const expectMeta = fixture.expect_meta;
      for (const key of ['field_hlc', 'block_hlc', 'deleted_blocks']) {
        expect(canonicalJson(saved[key] ?? {}), `${where} ${key}`).toBe(
          canonicalJson(expectMeta[key] ?? {}),
        );
      }
      // The fixtures only pin the anchors of the saves that re-anchor (spec/merge.md §Fixtures).
      if (expectMeta['block_anchor'] !== undefined) {
        expect(canonicalJson(saved['block_anchor'] ?? {}), `${where} block_anchor`).toBe(
          canonicalJson(expectMeta['block_anchor']),
        );
      }
      expect(meta.hlc, `${where} hlc`).toBe(fixture.expect_hlc);
    });

    it(`${where}: the anchors reproduce the saved sequence and are causal`, () => {
      // spec/merge.md §Stamp invariants. A fixture whose `prev` carries no anchors (legacy data
      // that did not change) cannot be rendered from them; every save that anchors must be.
      const anchored = ids.every((id) =>
        Object.prototype.hasOwnProperty.call(meta.block_anchor, id),
      );
      if (anchored) {
        expect(renderAnchorOrder(meta.block_anchor, ids), `${where} rendered order`).toEqual(ids);
      }
      for (const [id, anchor] of Object.entries(meta.block_anchor)) {
        const causal = compareHlc(anchor.hlc, meta.hlc);
        expect(causal, `${where} anchor ${id} is not newer than its object`).toBeLessThanOrEqual(0);
      }
    });
  }
});
