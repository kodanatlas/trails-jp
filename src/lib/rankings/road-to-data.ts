import { normalizeNameKey } from "../name-key";
import { lineStatus, neededForLine, type LineStatus, type Needed, type RoadToScore } from "./road-to";

// public/data/road-to.json の形と、選手ページのカードに出す内容の組み立て。

export type RoadToKey = "ME" | "WE";

/** [JOY 換算の順位, 上位3大会の合計, 期間内の大会数, 上位3大会 [日付, 大会名, 獲得点][]] */
export type CompactEntry = [number, number, number, [string, string, number][]];

export interface RoadToData {
  /** JOY から取り込んだ時刻（ISO）。不明なら null */
  generatedAt: string | null;
  season: number;
  label: string;
  window: { start: string; end: string | null };
  lines: Record<RoadToKey, { rank: number; final: number; current: number | null }>;
  counts: Record<RoadToKey, number>;
  /** キーは normalizeNameKey（空白を除いた氏名）。選手ページの名前と同じ形 */
  athletes: Record<string, Partial<Record<RoadToKey, CompactEntry>>>;
}

/** 取り込みからこの日数を過ぎたら「データが古い」と出す。 */
export const STALE_DAYS = 14;

export interface LineView {
  points: number;
  status: LineStatus;
  /** 線との差（合計 − 線、整数に丸め） */
  diff: number;
  needed: Needed | null;
}

export interface RoadToView {
  key: RoadToKey;
  /** 判定に使うランキングの名前（総合／女子） */
  rankingLabel: string;
  rank: number;
  lineRank: number;
  total: number;
  count: number;
  top: RoadToScore[];
  /** 主: 昨季の最終の線 */
  final: LineView;
  /** 従: 今の暫定の線（線が出せなければ null） */
  current: LineView | null;
  /** 女子の場合の参考: 総合での順位 */
  overallRank: number | null;
}

function lineView(total: number, top: RoadToScore[], line: number): LineView {
  return {
    points: line,
    status: lineStatus(total, line),
    diff: Math.round(total - line),
    needed: neededForLine(top, line),
  };
}

/**
 * 選手 1 人分の表示内容。女子ランキングに載っている人は女子 50 位の線で判定し（規則 2.1.4: 女子ランキングは WE に有効）、
 * 総合の順位は参考に回す。女子ランキングに載っていない人は総合 70 位の線（ME）で判定する。
 */
export function buildRoadToView(data: RoadToData, name: string): RoadToView | null {
  const a = data.athletes[normalizeNameKey(name)];
  if (!a) return null;
  const key: RoadToKey | null = a.WE ? "WE" : a.ME ? "ME" : null;
  if (!key) return null;
  const [rank, total, count, rawTop] = a[key]!;
  const top = rawTop.map(([date, n, points]) => ({ date, name: n, points }));
  const line = data.lines[key];
  return {
    key,
    rankingLabel: key === "WE" ? "女子" : "総合",
    rank,
    lineRank: line.rank,
    total,
    count,
    top,
    final: lineView(total, top, line.final),
    current: line.current === null ? null : lineView(total, top, line.current),
    overallRank: key === "WE" && a.ME ? a.ME[0] : null,
  };
}

/** 取り込みからの日数（JST の日付で数える）。不明なら null。 */
export function daysSince(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const day = (ms: number) => Math.floor((ms + 9 * 3600 * 1000) / 86_400_000);
  return day(now.getTime()) - day(t);
}

/** ISO → JST の「M月D日」。 */
export function formatJstDate(iso: string | null): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const j = new Date(t + 9 * 3600 * 1000);
  return `${j.getUTCMonth() + 1}月${j.getUTCDate()}日`;
}
