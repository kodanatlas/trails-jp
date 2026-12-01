import { describe, expect, it } from "vitest";
import fixture from "./fixtures/roadto2026.json";
import {
  computeRoadTo,
  currentLine,
  hiddenRanks,
  lineStatus,
  neededForLine,
  parseEventName,
  toJoyRank,
  type RankingRow,
} from "../road-to";

type FixtureRow = [number, string, number, [string, number][]];

function toRows(table: FixtureRow[]): RankingRow[] {
  return table.map(([rank, name, total, scores]) => ({
    rank,
    athlete_name: name,
    club: "",
    total_points: total,
    event_scores: scores.map(([header, points]) => ({
      event_name: header.replace(" ", "\n                "),
      points,
    })),
  }));
}

function row(name: string, scores: [string, number][], rank = 1): RankingRow {
  return {
    rank,
    athlete_name: name,
    club: "C",
    total_points: 0,
    event_scores: scores.map(([d, p]) => ({ event_name: `${d}\n                大会${p}`, points: p })),
  };
}

describe("parseEventName", () => {
  it("日付と大会名を分ける（改行と空白を含む JOY の形）", () => {
    expect(parseEventName("2026-10-12\n                トータス50周年Day3")).toEqual({
      date: "2026-10-12",
      name: "トータス50周年Day3",
    });
  });
  it("大会名の中の空白は1つにまとめて残す", () => {
    expect(parseEventName("2026-06-28  関東東北北信越 ロングセレ")).toEqual({
      date: "2026-06-28",
      name: "関東東北北信越 ロングセレ",
    });
  });
  it("日付で始まらない列は date=null", () => {
    expect(parseEventName("補完1")).toEqual({ date: null, name: "補完1" });
  });
});

describe("computeRoadTo", () => {
  const window = { start: "2026-09-03", end: null };

  it("期間内の上位3大会の合計で並べる（期間の前日は入らない・始まりの日は入る）", () => {
    const rows = [
      row("A", [["2026-09-02", 2100], ["2026-09-03", 1800], ["2026-10-01", 1700], ["2026-10-02", 1600], ["2026-10-03", 1500]]),
      row("B", [["2026-09-10", 1750], ["2026-09-11", 1750]]),
    ];
    const res = computeRoadTo(rows, window);
    expect(res.map((e) => [e.name, e.total, e.count, e.position])).toEqual([
      ["A", 5100, 4, 1],
      ["B", 3500, 2, 2],
    ]);
    expect(res[0].top.map((s) => s.points)).toEqual([1800, 1700, 1600]);
  });

  it("終わりの日があれば、その日より後は入らない", () => {
    const res = computeRoadTo([row("A", [["2026-09-05", 1000], ["2027-09-01", 2000]])], {
      start: "2026-09-03",
      end: "2027-08-31",
    });
    expect(res[0].total).toBe(1000);
  });

  it("期間内に大会のない選手は載せない・同点は同順位", () => {
    const res = computeRoadTo(
      [row("A", [["2026-09-05", 1000]]), row("B", [["2026-09-05", 1000]]), row("C", [["2026-01-01", 900]])],
      window,
    );
    expect(res.map((e) => [e.name, e.position])).toEqual([["A", 1], ["B", 1]]);
  });
});

describe("hiddenRanks / toJoyRank", () => {
  it("番号の飛びを名前の出ない選手として扱う（同点は飛びではない）", () => {
    expect(hiddenRanks([{ rank: 1 }, { rank: 2 }, { rank: 2 }, { rank: 4 }, { rank: 7 }])).toEqual([5, 6]);
  });
  it("名前の出ている中の順位を JOY の番号に換算する", () => {
    expect(toJoyRank(13, [14, 15, 31])).toBe(13);
    expect(toJoyRank(14, [14, 15, 31])).toBe(16);
    expect(toJoyRank(28, [14, 15, 31])).toBe(30);
    expect(toJoyRank(29, [14, 15, 31])).toBe(32);
  });
});

describe("線と要る点", () => {
  it("lineStatus: 差 2 点以内は丸めの誤差の範囲", () => {
    expect(lineStatus(5183, 5181)).toBe("near");
    expect(lineStatus(5179, 5181)).toBe("near");
    expect(lineStatus(5178, 5181)).toBe("outside");
    expect(lineStatus(5184, 5181)).toBe("inside");
  });
  it("3番めの大会を入れ替える点（小数は切り上げ）", () => {
    const top = [
      { date: "d", name: "a", points: 1737 },
      { date: "d", name: "b", points: 1713 },
      { date: "d", name: "c", points: 1682 },
    ];
    expect(neededForLine(top, 5317.9)).toEqual({ replaces: top[2], points: 1868 });
    expect(neededForLine(top, 5181)).toEqual({ replaces: top[2], points: 1731 });
    expect(neededForLine(top, 5132)).toBeNull();
  });
  it("3大会そろっていなければ空いている枠に要る点", () => {
    expect(neededForLine([{ date: "d", name: "a", points: 1500 }], 4007)).toEqual({ replaces: null, points: 2507 });
  });
  it("currentLine: JOY の番号で線の内側にいる最後の選手の合計", () => {
    const res = computeRoadTo(
      [row("A", [["2026-09-05", 300]]), row("B", [["2026-09-05", 200]]), row("C", [["2026-09-05", 100]])],
      { start: "2026-09-03", end: null },
      [2],
    );
    expect(res.map((e) => e.rank)).toEqual([1, 3, 4]);
    expect(currentLine(res, 3)).toBe(200);
    expect(currentLine(res, 2)).toBe(300);
  });
});

// JOY の Road to 2026（2026-12-01 取得）と照らし合わせる。
// 合格: 合計の差が ±1.5 点以内／順位の違いは、合計の差が丸めの誤差（2 点）以内の選手どうしの入れ替わりだけ。
describe("照合: JOY の Road to 全日本ミドルロング 2026", () => {
  const window = fixture.window;
  for (const key of ["ME", "WE"] as const) {
    const table = fixture.tables[key] as FixtureRow[];
    const rows = toRows(table);
    const joy = new Map(table.map(([rank, name, total]) => [name, { rank, total }]));
    const res = computeRoadTo(rows, window, hiddenRanks(rows));

    it(`${key}: 合計が ±1.5 点以内`, () => {
      const bad = res.filter((e) => Math.abs(e.total - joy.get(e.name)!.total) > 1.5);
      expect(bad.map((e) => [e.name, e.total, joy.get(e.name)!.total])).toEqual([]);
      expect(res.length).toBe(table.length);
    });

    it(`${key}: 順位の違いは丸めの誤差の範囲の選手どうしだけ`, () => {
      const bad = res.filter((e) => {
        const j = joy.get(e.name)!;
        if (e.rank === j.rank) return false;
        // 自分と JOY の合計の差が 2 点以内の選手が、ずれた分だけいれば入れ替わりとして認める
        const close = table.filter(([, n, t]) => n !== e.name && Math.abs(t - j.total) <= 2).length;
        return Math.abs(e.rank - j.rank) > close;
      });
      expect(bad.map((e) => [e.name, e.rank, joy.get(e.name)!.rank])).toEqual([]);
    });

    it(`${key}: 線の点（JOY の線の選手の合計と ±1.5 点以内）`, () => {
      const lineRank = key === "ME" ? 70 : 50;
      const line = currentLine(res, lineRank)!;
      const final = fixture.lineFinal[key];
      expect(Math.abs(line - final)).toBeLessThanOrEqual(1.5);
    });
  }
});
