// Short date pill labels against spec/fixtures/date_label/short.json.
import { describe, expect, it } from "vitest";
import fixture from "../../spec/fixtures/date_label/short.json";
import { chipText, localeDayOrder, localNowIso, shortDateLabel, type DayOrder } from "../src/core/model/dateLabel";

describe("short date label", () => {
  for (const c of fixture.cases) {
    it(c.name, () => {
      expect(shortDateLabel(c.date, c.has_time, c.now, c.order as DayOrder)).toBe(c.label);
    });
  }
  it("local now is wall-clock minutes", () => {
    expect(localNowIso(new Date(2026, 11, 5, 9, 7))).toBe("2026-12-05T09:07");
  });
  it("the chip text keeps the full value's length", () => {
    expect(chipText("2026-12-06T09:00", true, 16, "2026-12-05T14:10", "dmy")).toBe("06/12 09:00" + "\u2060".repeat(5));
    expect(chipText("bad", false, 3, "2026-12-05T14:10", "dmy")).toBe("bad");
  });
  it("day order from the locale", () => {
    expect(localeDayOrder("es-ES")).toBe("dmy");
    expect(localeDayOrder("en-US")).toBe("mdy");
  });
});
