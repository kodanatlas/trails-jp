import { describe, expect, it } from "vitest";
import { buildRoadToView, daysSince, formatJstDate, type RoadToData } from "../road-to-data";

const data: RoadToData = {
  generatedAt: "2026-11-29T10:46:04Z",
  season: 2027,
  label: "Road to 2027",
  window: { start: "2026-09-03", end: null },
  lines: {
    ME: { rank: 70, final: 5317.9, current: 5188 },
    WE: { rank: 50, final: 4007.0, current: 3785 },
  },
  counts: { ME: 3, WE: 1 },
  athletes: {
    渡辺: { ME: [79, 5132, 6, [["2026-10-12", "a", 1737], ["2026-10-11", "b", 1713], ["2026-09-23", "c", 1682]]] },
    森: {
      ME: [365, 3625, 6, [["2026-10-31", "a", 1244], ["2026-09-05", "b", 1241], ["2026-09-27", "c", 1140]]],
      WE: [61, 3625, 6, [["2026-10-31", "a", 1244], ["2026-09-05", "b", 1241], ["2026-09-27", "c", 1140]]],
    },
    線上: { ME: [70, 5317, 3, [["2026-10-01", "a", 1800], ["2026-10-02", "b", 1800], ["2026-10-03", "c", 1717]]] },
  },
};

describe("buildRoadToView", () => {
  it("男子は総合 70 位の線。主は昨季の最終の線、要る点は切り上げ", () => {
    const v = buildRoadToView(data, "渡辺")!;
    expect(v.key).toBe("ME");
    expect(v.rank).toBe(79);
    expect(v.final).toMatchObject({ status: "outside", diff: -186, needed: { points: 1868 } });
    expect(v.current).toMatchObject({ points: 5188, diff: -56, needed: { points: 1738 } });
  });
  it("女子は女子 50 位の線で判定し、総合の順位は参考", () => {
    const v = buildRoadToView(data, "森")!;
    expect(v.key).toBe("WE");
    expect(v.rankingLabel).toBe("女子");
    expect(v.lineRank).toBe(50);
    expect(v.final).toMatchObject({ points: 4007, needed: { points: 1522 } });
    expect(v.overallRank).toBe(365);
  });
  it("線との差が 2 点以内は丸めの誤差の範囲（near）", () => {
    expect(buildRoadToView(data, "線上")!.final.status).toBe("near");
  });
  it("名前の空白の有無にかかわらず引ける（選手ページは空白なしの名前）", () => {
    expect(buildRoadToView(data, "渡 辺")?.rank).toBe(79);
  });
  it("期間内に大会のない選手は null", () => {
    expect(buildRoadToView(data, "いない人")).toBeNull();
  });
});

describe("鮮度", () => {
  it("JST の日付で日数を数える", () => {
    expect(daysSince("2026-11-29T10:46:04Z", new Date("2026-12-01T01:00:00Z"))).toBe(2);
    expect(daysSince(null, new Date())).toBeNull();
  });
  it("JST の M月D日", () => {
    expect(formatJstDate("2026-11-29T16:00:00Z")).toBe("11月30日");
  });
});
