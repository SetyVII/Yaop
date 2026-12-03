// spec/fixtures/types/custom_type_ops.json: a custom type reads the same whichever client wrote it.
import { describe, expect, it } from 'vitest';
import fixture from '../../spec/fixtures/types/custom_type_ops.json';
import { readTypeDef, typeDefWire } from '../src/core/model/typedef';
import { tagColorName } from '../src/core/model/tagcolor';

describe('custom type ops', () => {
  for (const c of fixture.cases) {
    it(`reads the ${c.from} shape`, () => {
      const def = readTypeDef(c.wire)!;
      expect(def.labels['es']).toBe(c.expect.name);
      expect(def.icon ?? '').toBe(c.expect.icon);
      expect(tagColorName(def.color ?? '')).toBe(c.expect.color);
      expect(def.properties.map((p) => ({ key: p.key, name: p.labels['es'], kind: p.kind }))).toEqual(c.expect.properties);
    });
    it(`writes the ${c.from} shape back with name, icon, colour and kind`, () => {
      const wire = typeDefWire(readTypeDef(c.wire)!);
      expect(wire['name']).toBe(c.expect.name);
      expect(wire['icon'] ?? '').toBe(c.expect.icon);
      const props = wire['properties'] as Array<Record<string, unknown>>;
      expect(props.map((p) => [p['key'], p['name'], p['kind'], p['type']])).toEqual(
        c.expect.properties.map((p) => [p.key, p.name, p.kind, undefined]),
      );
      expect(readTypeDef(wire)).toEqual(readTypeDef(c.wire));
    });
  }
});
