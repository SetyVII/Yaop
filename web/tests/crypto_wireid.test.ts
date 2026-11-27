// Blind ids (spec/crypto.md §Blind ids) against spec/fixtures/crypto/wire_id.json.
// wire_id = hex(HMAC-SHA256(ids subkey, real id))[0:32]: 16 bytes, lowercase hex.

import { describe, expect, it } from "vitest";
import fixture from "../../spec/fixtures/crypto/wire_id.json";
import { deriveSubkey } from "../src/core/crypto/hkdf";
import {
  WIRE_ID_HEX_CHARS,
  derivedBlindInput,
  derivedWireId,
  wireId,
} from "../src/core/crypto/wireid";
import { bytesToHex, hexToBytes } from "../src/core/merge/hlc";

const vk = hexToBytes(fixture.vk);

describe("wire_id: deterministic blind ids", () => {
  it("blinds under the ids subkey of the fixture VK", async () => {
    expect(bytesToHex(await deriveSubkey(vk, "ids"))).toBe(fixture.ids_subkey);
    const idsKey = hexToBytes(fixture.ids_subkey);
    for (const vector of fixture.cases) {
      const id = await wireId(idsKey, vector.id);
      expect(id).toBe(vector.wire_id);
      expect(id).toMatch(/^[0-9a-f]{32}$/);
      expect(id.length).toBe(WIRE_ID_HEX_CHARS);
    }
  });

  it("is stable for the same id on two devices (the duplicated fixture case)", async () => {
    const idsKey = hexToBytes(fixture.ids_subkey);
    const byId = new Map<string, string>();
    for (const vector of fixture.cases) {
      const id = await wireId(idsKey, vector.id);
      const seen = byId.get(vector.id);
      if (seen !== undefined) expect(seen).toBe(id);
      byId.set(vector.id, id);
    }
    // different real ids never collide in the fixture
    expect(new Set(byId.values()).size).toBe(byId.size);
  });
});

describe("wire_id: derived artifacts blind the composite id", () => {
  it("uses the exact HMAC input derived/<objectId>/<kind>", async () => {
    const idsKey = hexToBytes(fixture.ids_subkey);
    for (const vector of fixture.derived_cases) {
      expect(derivedBlindInput(vector.object_id, vector.kind)).toBe(vector.input);
      expect(await wireId(idsKey, vector.input)).toBe(vector.wire_id);
      expect(await derivedWireId(idsKey, vector.object_id, vector.kind)).toBe(vector.wire_id);
    }
  });

  it("gives each kind of an object its own id", async () => {
    const idsKey = hexToBytes(fixture.ids_subkey);
    const kindsOfObject = new Map<string, string[]>();
    for (const vector of fixture.derived_cases) {
      const ids = kindsOfObject.get(vector.object_id) ?? [];
      ids.push(await derivedWireId(idsKey, vector.object_id, vector.kind));
      kindsOfObject.set(vector.object_id, ids);
    }
    for (const ids of kindsOfObject.values()) expect(new Set(ids).size).toBe(ids.length);
    const all = [...kindsOfObject.values()].flat();
    expect(new Set(all).size).toBe(fixture.derived_cases.length);
  });
});
