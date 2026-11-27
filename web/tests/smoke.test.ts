import { describe, expect, it } from "vitest";
import { compareHlc } from "../src/core/merge/hlc";
describe("hlc", () => { it("orders", () => { expect(compareHlc("0000000000001-0000-aaaaaaaa","0000000000002-0000-aaaaaaaa")).toBe(-1); }); });
