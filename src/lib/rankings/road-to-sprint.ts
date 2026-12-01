import type { JOERankingEntry } from "../scraper/rankings";
import { normalizeNameKey } from "../name-key";
import { lineStatus, neededForLine, parseEventName, type RoadToScore } from "./road-to";
import type { LineView } from "./road-to-data";
import { borderInfo } from "./road-to-list";

// 全日本スプリントの E クラス出場権の目安（JOY の RoadTo全日本スプリントの表をそのまま使う）。
// 規則: 全日本大会エリートクラス出場資格規則 3.1.4（総合 60 位以内=ME・女子 30 位以内=WE）。

/** SO=総合（ME に有効）・SW=女子（WE に有効） */
export type SprintKey = "SO" | "SW";

export interface RoadToSprintData {
  generatedAt: string;
  label: string;
  window: { start: string; end: string | null };
  tables: Record<SprintKey, JOERankingEntry[]>;
}

/** エリートスプリントの表のクラス名 → Road to の表のキー */
export function sprintKeyFor(type: string, className: string): SprintKey | null {
  if (type !== "elite_sprint") return null;
  if (className === "S_Open") return "SO";
  if (className === "S_W") return "SW";
  return null;
}

export interface SprintView {
  key: SprintKey;
  /** 判定に使う表の名前（総合／女子） */
  rankingLabel: string;
  rank: number;
  lineRank: number;
  /** JOY の合計（小数） */
  total: number;
  /** 期間内で点のある大会の数 */
  count: number;
  top: RoadToScore[];
  /** 今の暫定のボーダーとの位置（ボーダーが出せないとき null） */
  current: LineView | null;
  /** ボーダーの人数に満たず、全員が内側 */
  allInside: boolean;
  /** 女子の場合の参考: 総合での順位 */
  overallRank: number | null;
}

/**
 * 選手 1 人分のスプリントの表示内容。女子の表に載っている人は女子 30 位のボーダーで判定し（規則 3.1.4: 女子ランキングは WE に有効）、
 * 総合の順位は参考に回す。女子の表に載っていない人は総合 60 位のボーダー（ME）で判定する。
 */
export function buildSprintView(
  data: RoadToSprintData,
  name: string,
  lineRanks: Record<SprintKey, number>,
): SprintView | null {
  const key = normalizeNameKey(name);
  const find = (k: SprintKey) => data.tables[k]?.find((r) => normalizeNameKey(r.athlete_name) === key) ?? null;
  const sw = find("SW");
  const so = find("SO");
  const k: SprintKey | null = sw ? "SW" : so ? "SO" : null;
  const row = sw ?? so;
  if (!k || !row) return null;
  const lineRank = lineRanks[k];
  const top = [...row.event_scores]
    .sort((a, b) => b.points - a.points)
    .slice(0, 3)
    .map((s) => {
      const { date, name: n } = parseEventName(s.event_name);
      return { date: date ?? "", name: n, points: s.points };
    });
  const border = borderInfo(data.tables[k], lineRank);
  const current: LineView | null =
    border.kind === "line"
      ? {
          points: border.points,
          status: lineStatus(row.total_points, border.points),
          diff: Math.round(row.total_points - border.points),
          needed: neededForLine(top, border.points),
        }
      : null;
  return {
    key: k,
    rankingLabel: k === "SW" ? "女子" : "総合",
    rank: row.rank,
    lineRank,
    total: row.total_points,
    count: row.event_scores.length,
    top,
    current,
    allInside: border.kind === "allInside",
    overallRank: k === "SW" && so ? so.rank : null,
  };
}

/** JST の今日が集計の終わりの日を過ぎたか（終わりの日が未定なら false） */
export function isWindowClosed(end: string | null, now: Date): boolean {
  if (end === null) return false;
  const today = new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  return today > end;
}
