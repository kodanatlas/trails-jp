import { describe, expect, it } from "vitest";
import { sprintKeyFor, toSprintRows } from "../road-to-sprint";

describe("sprintKeyFor", () => {
  it("エリートスプリントの総合・女子だけ対象", () => {
    expect(sprintKeyFor("elite_sprint", "S_Open")).toBe("SO");
    expect(sprintKeyFor("elite_sprint", "S_W")).toBe("SW");
    expect(sprintKeyFor("elite_forest", "M21E")).toBeNull();
    expect(sprintKeyFor("age_sprint", "S_無差別")).toBeNull();
  });
});

describe("toSprintRows", () => {
  it("大会の点を高い順の上位3つにし、順位と合計は JOY の値のまま", () => {
    const rows = [{
      rank: 60, athlete_name: "A", club: "C", total_points: 6118.5, is_active: true,
      event_scores: [1900, 2100, 1800, 2000].map((p, i) => ({ event_name: `e${i}`, points: p })),
    }];
    const [r] = toSprintRows(rows);
    expect(r.rank).toBe(60);
    expect(r.total_points).toBe(6118.5);
    expect(r.event_scores.map((s) => s.points)).toEqual([2100, 2000, 1900]);
    expect(rows[0].event_scores).toHaveLength(4);
  });
});
