import { describe, expect, it } from "vitest";
import { jstMonthKeys, momLabel } from "../snapshot-keys";

describe("jstMonthKeys", () => {
  it("UTC で 11/30 でも JST で 12/1 なら 12 月", () => {
    expect(jstMonthKeys(new Date("2026-11-30T16:00:00Z"))).toEqual({
      currentMonth: "2026-12", prevMonth: "2026-11", prevYear: "2025-12", momFloor: "2026-09",
    });
  });
  it("1 月の前月は前年 12 月", () => {
    expect(jstMonthKeys(new Date("2027-01-15T03:00:00Z")).prevMonth).toBe("2026-12");
  });
  it("JST で 11/30 23:59 は 11 月", () => {
    expect(jstMonthKeys(new Date("2026-11-30T14:59:00Z")).currentMonth).toBe("2026-11");
  });
});

describe("momLabel", () => {
  it("比較元が無い・前月そのものなら『前月』", () => {
    expect(momLabel(undefined)).toBe("前月");
    expect(momLabel("2026-11", "2026-11")).toBe("前月");
  });
  it("前月の行が無く前の月と比べたときは『10月』のように月を出す", () => {
    expect(momLabel("2026-10")).toBe("10月");
    expect(momLabel("2026-03", "2026-11")).toBe("3月");
  });
  it("形が崩れた値は『前月』に戻す", () => {
    expect(momLabel("bad")).toBe("前月");
  });
});

describe("jstMonthKeys の momFloor", () => {
  it("当月の 3 か月前（年をまたぐときも正しく繰り下げる）", () => {
    expect(jstMonthKeys(new Date("2026-12-09T03:00:00Z")).momFloor).toBe("2026-09");
    expect(jstMonthKeys(new Date("2027-01-15T03:00:00Z")).momFloor).toBe("2026-10");
  });
});
