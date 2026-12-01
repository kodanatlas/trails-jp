import { describe, expect, it } from "vitest";
import { lineIndex, roadToKeyFor, toRoadToRows } from "../road-to-list";
import type { RankingRow } from "../road-to";

const row = (rank: number, name: string, scores: [string, number][]): RankingRow & { is_active: boolean } => ({
  rank,
  athlete_name: name,
  club: "C",
  total_points: 0,
  is_active: true,
  event_scores: scores.map(([d, p]) => ({ event_name: `${d}\n        大会${p}`, points: p })),
});

const window = { start: "2026-09-03", end: null };

describe("roadToKeyFor", () => {
  it("エリートフォレストの男女だけ対象", () => {
    expect(roadToKeyFor("elite_forest", "M21E")).toBe("ME");
    expect(roadToKeyFor("elite_forest", "W21E")).toBe("WE");
    expect(roadToKeyFor("elite_sprint", "M21E")).toBeNull();
    expect(roadToKeyFor("age_forest", "M21")).toBeNull();
  });
});

describe("toRoadToRows", () => {
  it("期間内の上位3大会で並べ直し、期間外だけの人は外す", () => {
    const rows = [
      row(1, "A", [["2026-05-01", 2000], ["2026-10-01", 1500]]),
      row(2, "B", [["2026-09-10", 1800], ["2026-10-01", 1700], ["2026-11-01", 1600], ["2026-11-02", 1000]]),
      row(3, "C", [["2026-08-01", 1900]]),
    ];
    const out = toRoadToRows(rows, window);
    expect(out.map((r) => r.athlete_name)).toEqual(["B", "A"]);
    expect(out[0]).toMatchObject({ rank: 1, total_points: 5100, is_active: true });
    expect(out[0].event_scores).toHaveLength(3);
    expect(out[0].event_scores[0].event_name).toBe("2026-09-10 大会1800");
    expect(out[1]).toMatchObject({ rank: 2, total_points: 1500 });
  });

  it("JOY の番号の飛び（名前の出ない選手）を順位に反映する", () => {
    const rows = [
      row(1, "A", [["2026-10-01", 2000]]),
      row(3, "B", [["2026-10-01", 1900]]),
    ];
    expect(toRoadToRows(rows, window).map((r) => r.rank)).toEqual([1, 3]);
  });
});

describe("lineIndex", () => {
  it("線の順位以内の最後の行の位置を返す", () => {
    expect(lineIndex([{ rank: 1 }, { rank: 2 }, { rank: 4 }], 3)).toBe(1);
    expect(lineIndex([{ rank: 1 }, { rank: 3 }, { rank: 4 }], 3)).toBe(1);
  });
  it("線の下に誰もいなければ -1（線を引かない）", () => {
    expect(lineIndex([{ rank: 1 }, { rank: 2 }], 3)).toBe(-1);
    expect(lineIndex([{ rank: 5 }], 3)).toBe(-1);
  });
});
