import {
  computeRoadTo,
  hiddenRanks,
  lineStatus,
  neededForLine,
  type LineStatus,
  type RankingRow,
  type RoadToWindow,
} from "./road-to";
import type { RoadToKey } from "./road-to-data";

// ランキングのページの「Road to（暫定）」表示用。最新（365 日）の表を期間内の上位3大会で並べ直す。
// 設計: docs/plans/2026-12-01_e-class-qualification.md 4-2

/** Road to の切り替えを出すランキング（全日本ミドル・ロングの E クラスの判定に使う表）。 */
export function roadToKeyFor(type: string, className: string): RoadToKey | null {
  if (type !== "elite_forest") return null;
  if (className === "M21E") return "ME";
  if (className === "W21E") return "WE";
  return null;
}

export interface RoadToRow {
  rank: number;
  athlete_name: string;
  club: string;
  total_points: number;
  is_active: boolean;
  event_scores: { event_name: string; points: number }[];
}

/** 最新の表 → Road to の暫定の表（順位は JOY の番号に換算済み）。 */
export function toRoadToRows(rows: readonly RankingRow[], window: RoadToWindow): RoadToRow[] {
  return computeRoadTo(rows, window, hiddenRanks(rows)).map((e) => ({
    rank: e.rank,
    athlete_name: e.name,
    club: e.club,
    total_points: e.total,
    is_active: true,
    event_scores: e.top.map((s) => ({ event_name: `${s.date} ${s.name}`, points: s.points })),
  }));
}

/** 区切り線を引く位置（lineRank 位以内の最後の行）。線の下に行がなければ -1。 */
export function lineIndex(rows: readonly { rank: number }[], lineRank: number): number {
  let last = -1;
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i].rank <= lineRank) last = i;
    else return last;
  }
  return -1;
}

export interface RowGap {
  /** 上位3大会の点（高い順） */
  top: number[];
  status: LineStatus;
  /** 合計 − 線（整数に丸め） */
  diff: number;
  /** 線に並ぶのに要る獲得点（外側の人だけ） */
  needed: number | null;
  /** 3 大会そろっていて入れ替えになるか（false=空いている枠に入る） */
  replaces: boolean;
}

/** 一覧の 1 行に出す、今の暫定の線との差。 */
export function rowGap(row: RoadToRow, line: number): RowGap {
  const top = row.event_scores.map((s) => ({ date: "", name: s.event_name, points: s.points }));
  const n = neededForLine(top, line);
  return {
    top: top.map((s) => s.points),
    status: lineStatus(row.total_points, line),
    diff: Math.round(row.total_points - line),
    needed: n?.points ?? null,
    replaces: n?.replaces != null,
  };
}
