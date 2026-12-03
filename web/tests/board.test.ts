// spec/fixtures/whiteboard/board.json: the same board on every client.
import { describe, expect, it } from 'vitest';
import fixture from '../../spec/fixtures/whiteboard/board.json';
import { boardElementIds, boardFromLegacy } from '../src/core/model/board';

describe('whiteboard contract', () => {
  for (const c of fixture.legacy) {
    it(`reads the old ${c.from} canvas`, () => {
      expect(boardFromLegacy(c.canvas_data as Record<string, unknown>)).toEqual(c.expect);
    });
  }
  it('orders elements on screen', () => {
    expect(boardElementIds(fixture.elements.properties as Record<string, unknown>)).toEqual(fixture.elements.expect_ids);
  });
});
