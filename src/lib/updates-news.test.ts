import { describe, it, expect } from "vitest";
import {
  FEATURE_ANNOUNCEMENTS,
  markLatestNewsEntry,
  prepareUpdatesNews,
  type FeatureAnnouncement,
  type NewsEntry,
} from "./updates-news";

const jst = (s: string) => new Date(`${s}+09:00`);

const ann = (date: string, label: string): FeatureAnnouncement => ({
  date: jst(date),
  label,
  href: `/${label}`,
});

const newLabels = (entries: ReadonlyArray<{ label: string; isNew: boolean }>) =>
  entries.filter((e) => e.isNew).map((e) => e.label);

describe("markLatestNewsEntry", () => {
  describe("印が最新 1 件だけに付く", () => {
    it("降順の入力で最新の 1 件だけが isNew", () => {
      const out = markLatestNewsEntry([
        ann("2026-12-01T00:00:00", "a"),
        ann("2026-11-27T00:00:00", "b"),
        ann("2026-09-30T00:00:00", "c"),
      ]);
      expect(out.map((e) => e.isNew)).toEqual([true, false, false]);
    });

    it("順不同の入力でも最新の 1 件だけが isNew（並び順は入力のまま）", () => {
      const out = markLatestNewsEntry([
        ann("2026-07-07T00:00:00", "old"),
        ann("2026-12-01T00:00:00", "newest"),
        ann("2026-09-30T00:00:00", "mid"),
      ]);
      expect(out.map((e) => e.label)).toEqual(["old", "newest", "mid"]);
      expect(newLabels(out)).toEqual(["newest"]);
    });
  });

  it("1 件だけのときはその 1 件が isNew", () => {
    const out = markLatestNewsEntry([ann("2026-12-01T00:00:00", "only")]);
    expect(out).toHaveLength(1);
    expect(out[0].isNew).toBe(true);
  });

  describe("日付が同じときの扱い", () => {
    it("最新の時刻が同じ複数件は、入力順で先頭の 1 件だけが isNew", () => {
      const out = markLatestNewsEntry([
        ann("2026-11-27T00:00:00", "older"),
        ann("2026-12-01T00:00:00", "first"),
        ann("2026-12-01T00:00:00", "second"),
        ann("2026-12-01T00:00:00", "third"),
      ]);
      expect(newLabels(out)).toEqual(["first"]);
      expect(out.find((e) => e.label === "older")?.isNew).toBe(false);
    });

    it("同じ JST の日で時刻が違うときは遅い時刻だけが isNew", () => {
      const out = markLatestNewsEntry([
        ann("2026-12-01T09:00:00", "morning"),
        ann("2026-12-01T18:00:00", "evening"),
      ]);
      expect(newLabels(out)).toEqual(["evening"]);
    });

    it("古い側に同日が重なっていても、より新しい 1 件だけが isNew", () => {
      const out = markLatestNewsEntry([
        ann("2026-09-30T00:00:00", "dupA"),
        ann("2026-09-30T00:00:00", "dupB"),
        ann("2026-12-01T00:00:00", "newer"),
      ]);
      expect(newLabels(out)).toEqual(["newer"]);
    });
  });

  it("記事が 0 件のときは空配列を返す（例外にしない）", () => {
    expect(() => markLatestNewsEntry([])).not.toThrow();
    expect(markLatestNewsEntry([])).toEqual([]);
  });

  it("入力を変更せず、古い記事に残った isNew: true は false に上書きする", () => {
    const stale: NewsEntry = { date: jst("2026-07-07T00:00:00"), label: "stale", isNew: true };
    const latest: NewsEntry = { date: jst("2026-12-01T00:00:00"), label: "latest" };
    const input = [stale, latest];
    const snapshot = structuredClone(input);

    const out = markLatestNewsEntry(input);

    expect(input).toEqual(snapshot);
    expect(stale.isNew).toBe(true);
    expect("isNew" in latest).toBe(false);
    expect(out[0]).not.toBe(stale);
    expect(newLabels(out)).toEqual(["latest"]);
    expect(out[0].isNew).toBe(false);
  });

  describe("不正な日付", () => {
    it("Invalid Date は有効な記事から isNew を奪わない", () => {
      const out = markLatestNewsEntry([
        { date: new Date("invalid"), label: "bad" },
        { date: jst("2026-11-27T00:00:00"), label: "good" },
      ]);
      expect(newLabels(out)).toEqual(["good"]);
    });

    it("全件が Invalid Date なら isNew は 1 件も付かない", () => {
      const out = markLatestNewsEntry([
        { date: new Date("invalid"), label: "bad1" },
        { date: new Date("nope"), label: "bad2" },
      ]);
      expect(out).toHaveLength(2);
      expect(out.every((e) => e.isNew === false)).toBe(true);
    });
  });
});

describe("prepareUpdatesNews", () => {
  it("データ更新もアナウンスも 0 件なら空配列", () => {
    expect(prepareUpdatesNews([], [])).toEqual([]);
  });

  it("データ更新がアナウンスより新しくても、NEW はアナウンスの最新 1 件だけ", () => {
    const autoEntries: NewsEntry[] = [
      { date: jst("2026-12-09T19:07:00"), label: "イベント情報を更新", isNew: true },
      { date: jst("2026-11-30T12:00:00"), label: "ランキングを更新" },
    ];
    const announcements = [
      ann("2026-11-27T00:00:00", "rookie"),
      ann("2026-12-01T00:00:00", "border"),
    ];

    const out = prepareUpdatesNews(autoEntries, announcements);

    expect(out.map((e) => e.label)).toEqual([
      "イベント情報を更新",
      "border",
      "ランキングを更新",
      "rookie",
    ]);
    expect(newLabels(out)).toEqual(["border"]);
    expect(out[0].isNew).toBe(false);
  });

  it("データ更新とアナウンスが同時刻ならデータ更新が先に並ぶ", () => {
    const out = prepareUpdatesNews(
      [{ date: jst("2026-12-01T00:00:00"), label: "auto" }],
      [ann("2026-12-01T00:00:00", "announce")],
    );
    expect(out.map((e) => e.label)).toEqual(["auto", "announce"]);
    expect(newLabels(out)).toEqual(["announce"]);
  });

  it("入力の配列とオブジェクトを変更しない", () => {
    const autoEntries: NewsEntry[] = [{ date: jst("2026-06-01T00:00:00"), label: "auto" }];
    const announcements = [ann("2026-07-01T00:00:00", "x"), ann("2026-08-01T00:00:00", "y")];
    const snapAuto = structuredClone(autoEntries);
    const snapAnn = structuredClone(announcements);

    prepareUpdatesNews(autoEntries, announcements);

    expect(autoEntries).toEqual(snapAuto);
    expect(announcements).toEqual(snapAnn);
  });
});

describe("FEATURE_ANNOUNCEMENTS", () => {
  it("全件の日付が有効で、手書きの isNew を持たない", () => {
    expect(FEATURE_ANNOUNCEMENTS.length).toBeGreaterThan(0);
    for (const a of FEATURE_ANNOUNCEMENTS) {
      expect(Number.isNaN(a.date.getTime())).toBe(false);
      expect("isNew" in a).toBe(false);
    }
  });

  it("既定のアナウンスでは最新の『E クラス出場権のボーダー』（2026-12-01）だけが NEW", () => {
    const out = prepareUpdatesNews([], FEATURE_ANNOUNCEMENTS);
    const marked = out.filter((e) => e.isNew);
    expect(marked).toHaveLength(1);
    expect(marked[0].date.getTime()).toBe(jst("2026-12-01T00:00:00").getTime());
    expect(marked[0].label).toContain("E クラス出場権のボーダー");
    expect(out[0]).toBe(marked[0]);
  });

  it("引数を省略すると FEATURE_ANNOUNCEMENTS を使う", () => {
    expect(prepareUpdatesNews([])).toEqual(prepareUpdatesNews([], FEATURE_ANNOUNCEMENTS));
  });
});
