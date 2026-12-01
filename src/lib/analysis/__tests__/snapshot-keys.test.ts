import { describe, expect, it } from "vitest";
import { jstMonthKeys } from "../snapshot-keys";

describe("jstMonthKeys", () => {
  it("UTC で 11/30 でも JST で 12/1 なら 12 月", () => {
    expect(jstMonthKeys(new Date("2026-11-30T16:00:00Z"))).toEqual({
      currentMonth: "2026-12", prevMonth: "2026-11", prevYear: "2025-12",
    });
  });
  it("1 月の前月は前年 12 月", () => {
    expect(jstMonthKeys(new Date("2027-01-15T03:00:00Z")).prevMonth).toBe("2026-12");
  });
  it("JST で 11/30 23:59 は 11 月", () => {
    expect(jstMonthKeys(new Date("2026-11-30T14:59:00Z")).currentMonth).toBe("2026-11");
  });
});
