import { describe, expect, it } from "vitest";
import { buildSprintView, isWindowClosed, sprintKeyFor, type RoadToSprintData } from "../road-to-sprint";

describe("sprintKeyFor", () => {
  it("エリートスプリントの総合・女子だけ対象", () => {
    expect(sprintKeyFor("elite_sprint", "S_Open")).toBe("SO");
    expect(sprintKeyFor("elite_sprint", "S_W")).toBe("SW");
    expect(sprintKeyFor("elite_forest", "M21E")).toBeNull();
    expect(sprintKeyFor("age_sprint", "S_無差別")).toBeNull();
  });
});


const entry = (rank: number, name: string, total: number, pts: number[]) => ({
  rank,
  athlete_name: name,
  club: "C",
  total_points: total,
  is_active: true,
  event_scores: pts.map((p, i) => ({ event_name: `2026-0${i + 1}-01\n        大会${i + 1}`, points: p })),
});

const data: RoadToSprintData = {
  generatedAt: "2026-12-01T07:39:59Z",
  label: "Road to 全日本スプリント2026",
  window: { start: "2025-12-12", end: "2026-12-11" },
  tables: {
    SO: [
      entry(1, "上位 太郎", 6300, [2100, 2100, 2100]),
      entry(2, "女子 花子", 6200, [2070, 2066, 2064]),
      entry(3, "境目 次郎", 6118.5, [2057, 2050, 2012]),
      entry(4, "外側 三郎", 6096.5, [2026, 2043, 2028, 1500]),
    ],
    SW: [entry(1, "女子 花子", 6200, [2070, 2066, 2064])],
  },
};
const ranks = { SO: 3, SW: 30 };

describe("buildSprintView", () => {
  it("総合の表だけの人は総合のボーダーで判定し、上位3大会の日付と大会名を分ける", () => {
    const v = buildSprintView(data, "外側三郎", ranks)!;
    expect(v).toMatchObject({ key: "SO", rankingLabel: "総合", rank: 4, lineRank: 3, count: 4, allInside: false, overallRank: null });
    expect(v.top).toEqual([
      { date: "2026-02-01", name: "大会2", points: 2043 },
      { date: "2026-03-01", name: "大会3", points: 2028 },
      { date: "2026-01-01", name: "大会1", points: 2026 },
    ]);
    expect(v.current).toMatchObject({ points: 6118.5, status: "outside", diff: -22 });
    expect(v.current!.needed).toMatchObject({ points: 2048 });
  });

  it("女子の表に載っている人は女子のボーダーで判定し、総合の順位は参考に回す", () => {
    const v = buildSprintView(data, "女子 花子", ranks)!;
    expect(v).toMatchObject({ key: "SW", rankingLabel: "女子", rank: 1, overallRank: 2, allInside: true, current: null });
  });

  it("表にいない人は null", () => {
    expect(buildSprintView(data, "いない 人", ranks)).toBeNull();
  });
});

describe("isWindowClosed", () => {
  it("JST の日付で終わりの日を過ぎたら true（終わりの日の当日は false）", () => {
    expect(isWindowClosed("2026-12-11", new Date("2026-12-11T14:59:00Z"))).toBe(false); // JST 12-11 23:59
    expect(isWindowClosed("2026-12-11", new Date("2026-12-11T15:00:00Z"))).toBe(true); // JST 12-12 00:00
    expect(isWindowClosed(null, new Date())).toBe(false);
  });
});
