import { describe, expect, it } from "vitest";
import { findMatchGaps } from "../match-gaps";
import { MANUAL_LC_NO_MATCH, MANUAL_LC_OVERRIDES, type LapCenterEvent } from "../../scraper/lapcenter";

// 2026-12-08・12-09 の sync-lapcenter が warning に出した likely 5 件（cron_log の match_gaps の実データ）。
// MANUAL_LC_OVERRIDES / MANUAL_LC_NO_MATCH への登録で、次回から出なくなることを確かめる。
const NOW = new Date("2026-12-10T03:00:00.000Z");

const joe = [
  { joe_event_id: 2664, name: "北大部内杯併設大会day2", date: "2026-11-08" },
  { joe_event_id: 2730, name: "秋の里山OL体験会併設練習会", date: "2026-11-08" },
  { joe_event_id: 2663, name: "北大部内杯併設大会day1", date: "2026-11-07" },
  { joe_event_id: 2554, name: "第79回板橋区民オリエンテーリング大会", date: "2026-10-18" },
  { joe_event_id: 2713, name: "小倉・加藤・佐々木壮行会兼インカレ対策練", date: "2026-10-17" },
].map((e) => ({ ...e, joe_url: `https://japan-o-entry.com/event/view/${e.joe_event_id}`, tags: [] as string[] }));

const lc: LapCenterEvent[] = [
  { eventId: 10105, date: "2026-11-08", name: "第53回前橋オリエンテーリング大会(グループ)" },
  { eventId: 10106, date: "2026-11-08", name: "北大OLC大将杯Day2" },
  { eventId: 10107, date: "2026-11-08", name: "2026秋の里山OL体験会及び併設練習会" },
  { eventId: 10110, date: "2026-11-08", name: "北大OLC大将杯Day2_リレー" },
  { eventId: 10099, date: "2026-11-07", name: "北大OLC大将杯Day1" },
  { eventId: 10075, date: "2026-10-18", name: "インカレロング合同対策練" },
  { eventId: 10077, date: "2026-10-18", name: "JOA強化合宿Day2" },
  { eventId: 10078, date: "2026-10-18", name: "羊蹄山麓100kウルトラオリエンテーリング2026" },
  { eventId: 10067, date: "2026-10-17", name: "ICS対策練" },
  { eventId: 10073, date: "2026-10-17", name: "全日本リレー練習会" },
  { eventId: 10080, date: "2026-10-17", name: "井川マウンテンマラソン2026" },
];

describe("2026-12 の突合漏れ 5 件の登録", () => {
  it("登録前は突き合わせ側の 3 件が likely の警告になる（前提の確認。結果なしの 2 件は NO_MATCH で外れる）", () => {
    const gaps = findMatchGaps(
      joe.filter((e) => ![2554, 2713].includes(e.joe_event_id)),
      lc,
      { now: NOW, windowDays: 60 },
    );
    expect(gaps.filter((g) => g.tier === "likely").map((g) => g.joe_event_id).sort()).toEqual([2663, 2664, 2730]);
  });

  it("手動の突き合わせ 3 件と、結果なし 2 件が登録されている", () => {
    expect(MANUAL_LC_OVERRIDES[2730]).toBe(10107);
    expect(MANUAL_LC_OVERRIDES[2663]).toBe(10099);
    expect(MANUAL_LC_OVERRIDES[2664]).toBe(10106);
    expect(MANUAL_LC_NO_MATCH[2554]).toBeDefined();
    expect(MANUAL_LC_NO_MATCH[2713]).toBeDefined();
  });

  it("手動の突き合わせを当てたあとは、5 件とも likely の警告に出ない", () => {
    // matchLapCenterEvents は MANUAL_LC_OVERRIDES を最優先で lapcenter_event_id に入れる（同じ処理を再現）
    const matched = joe.map((e) =>
      MANUAL_LC_OVERRIDES[e.joe_event_id] ? { ...e, lapcenter_event_id: MANUAL_LC_OVERRIDES[e.joe_event_id] } : e,
    );
    const gaps = findMatchGaps(matched, lc, { now: NOW, windowDays: 60 });
    expect(gaps.filter((g) => g.tier === "likely")).toEqual([]);
    expect(gaps.map((g) => g.joe_event_id)).toEqual([]);
  });
});
