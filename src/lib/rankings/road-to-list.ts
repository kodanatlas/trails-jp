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

/** ボーダーを引く位置（lineRank 位以内の最後の行）。ボーダーの下に行がなければ -1。 */
export function lineIndex(rows: readonly { rank: number }[], lineRank: number): number {
  let last = -1;
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i].rank <= lineRank) last = i;
    else return last;
  }
  return -1;
}

export type BorderInfo =
  /**
   * ボーダーを引ける。rank はボーダーの点に使った行の順位（lineRank より小さいことがある）。
   * hiddenAtLine: lineRank の番号を JOY で名前の出ない選手が使っている（同点で番号が飛んだだけなら false）
   */
  | { kind: "line"; points: number; rank: number; hiddenAtLine: boolean }
  /** 表の全員が lineRank 位以内（まだボーダーの人数に満たない） */
  | { kind: "allInside" }
  /** 表が空 */
  | { kind: "none" };

/** 絞り込む前の表から、今の暫定のボーダーを出す。 */
export function borderInfo(rows: readonly { rank: number; total_points: number }[], lineRank: number): BorderInfo {
  if (rows.length === 0) return { kind: "none" };
  const i = lineIndex(rows, lineRank);
  if (i >= 0) {
    const hiddenAtLine = rows[i].rank < lineRank && hiddenRanks(rows).includes(lineRank);
    return { kind: "line", points: rows[i].total_points, rank: rows[i].rank, hiddenAtLine };
  }
  return rows[rows.length - 1].rank <= lineRank ? { kind: "allInside" } : { kind: "none" };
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

/** 一覧の 1 行に出す、今の暫定のボーダーとの差（大会の点は上位 3 つだけ使う）。 */
export function rowGap(row: RoadToRow, line: number): RowGap {
  const top = [...row.event_scores]
    .sort((a, b) => b.points - a.points)
    .slice(0, 3)
    .map((s) => ({ date: "", name: s.event_name, points: s.points }));
  const n = neededForLine(top, line);
  return {
    top: top.map((s) => s.points),
    status: lineStatus(row.total_points, line),
    diff: Math.round(row.total_points - line),
    needed: n?.points ?? null,
    replaces: n?.replaces != null,
  };
}
