import { describe, expect, it } from "vitest";
import { borderInfo, lineIndex, roadToKeyFor, rowGap, toRoadToRows } from "../road-to-list";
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

describe("rowGap", () => {
  const r = (pts: number[]) => ({
    rank: 1, athlete_name: "A", club: "C", is_active: true,
    total_points: pts.reduce((a, b) => a + b, 0),
    event_scores: pts.map((p) => ({ event_name: "x", points: p })),
  });
  it("外側: 3 番めを入れ替えるのに要る点（切り上げ）", () => {
    expect(rowGap(r([1737, 1713, 1682]), 5188)).toMatchObject({ status: "outside", diff: -56, needed: 1738, replaces: true });
  });
  it("2 大会だけなら空いている枠に要る点", () => {
    expect(rowGap(r([2000, 1900]), 5188)).toMatchObject({ needed: 1288, replaces: false });
  });
  it("内側と丸めの範囲", () => {
    expect(rowGap(r([2000, 2000, 1300]), 5188)).toMatchObject({ status: "inside", diff: 112, needed: null });
    expect(rowGap(r([1730, 1730, 1727]), 5188)).toMatchObject({ status: "near", diff: -1 });
  });
});

describe("lineIndex（境目の扱い）", () => {
  it("同点がボーダーをまたぐときは同点の人を全員内側に入れる", () => {
    expect(lineIndex([{ rank: 69 }, { rank: 70 }, { rank: 70 }, { rank: 72 }], 70)).toBe(2);
  });
  it("ボーダーの位置が名前の出ない選手なら、その上の行で止まる", () => {
    expect(lineIndex([{ rank: 68 }, { rank: 71 }], 70)).toBe(0);
  });
});

describe("borderInfo", () => {
  const rows = (ranks: number[]) => ranks.map((rank, i) => ({ rank, total_points: 1000 - i }));
  it("ボーダーの点と、その点を使った行の順位", () => {
    expect(borderInfo(rows([69, 70, 71]), 70)).toEqual({ kind: "line", points: 999, rank: 70, hiddenAtLine: false });
    expect(borderInfo(rows([68, 71]), 70)).toEqual({ kind: "line", points: 1000, rank: 68, hiddenAtLine: true });
  });
  it("同点で 70 位の番号が飛んだだけなら名前の出ない選手ではない", () => {
    // 69 位が 2 人いて次が 71 位
    expect(borderInfo(rows([69, 69, 71]), 70)).toMatchObject({ kind: "line", rank: 69, hiddenAtLine: false });
  });
  it("全員がボーダー以内なら allInside、空なら none", () => {
    expect(borderInfo(rows([1, 2, 3]), 50)).toEqual({ kind: "allInside" });
    expect(borderInfo([], 50)).toEqual({ kind: "none" });
  });
});

describe("rowGap（大会が 4 つ以上）", () => {
  it("並べ替えて上位 3 つだけ使う", () => {
    const g = rowGap({
      rank: 61, athlete_name: "A", club: "C", is_active: true, total_points: 6096.5,
      event_scores: [2026, 1500, 2043, 2028].map((p) => ({ event_name: "x", points: p })),
    }, 6118.5);
    expect(g.top).toEqual([2043, 2028, 2026]);
    expect(g.needed).toBe(2048);
  });
});
