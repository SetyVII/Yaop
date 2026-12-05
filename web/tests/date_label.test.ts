// Short date pill labels against spec/fixtures/date_label/short.json.
import { describe, expect, it } from "vitest";
import fixture from "../../spec/fixtures/date_label/short.json";
import { localNowIso, shortDateLabel, type DayOrder } from "../src/core/model/dateLabel";

describe("short date label", () => {
  for (const c of fixture.cases) {
    it(c.name, () => {
      expect(shortDateLabel(c.date, c.has_time, c.now, c.order as DayOrder)).toBe(c.label);
    });
  }
  it("local now is wall-clock minutes", () => {
    expect(localNowIso(new Date(2026, 11, 5, 9, 7))).toBe("2026-12-05T09:07");
  });
});
