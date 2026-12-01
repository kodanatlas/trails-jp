import { normalizeHeader } from "./event-headers";

// 全日本 E クラス出場権（日本ランキングによる資格）の目安を出す計算。
// 規則: 全日本大会エリートクラス出場資格規則 2.1.4（総合 70 位以内=ME・女子 50 位以内=WE）、
//       日本ランキング規則 第13版 2章（RoadTo20XX の集計期間）・4章（上位3大会の獲得点の合計）。
// 設計: docs/plans/2026-12-01_e-class-qualification.md

/** JOY ランキング JSON（public/data/rankings/*.json）の1行。 */
export interface RankingRow {
  rank: number;
  athlete_name: string;
  club: string;
  total_points: number;
  event_scores: { event_name: string; points: number }[];
}

export interface RoadToWindow {
  /** 集計の始まり（この日を含む）YYYY-MM-DD */
  start: string;
  /** 集計の終わり（この日を含む）。日程未定なら null */
  end: string | null;
}

export interface RoadToScore {
  date: string;
  name: string;
  points: number;
}

export interface RoadToEntry {
  name: string;
  club: string;
  /** 上位3大会の獲得点の合計（JOY の大会ごとの整数点の和） */
  total: number;
  /** 上位3大会（点の高い順） */
  top: RoadToScore[];
  /** 期間内で点のある大会の数 */
  count: number;
  /** 名前の出ている選手の中での順位（同点は同順位） */
  position: number;
  /** JOY の順位の番号に換算した推定順位（名前の出ない選手の分を足したもの） */
  rank: number;
}

/** 合計を整数点から出し直すときの丸めの誤差の幅（JOY の合計は小数、大会ごとの点は整数）。 */
export const ROUNDING_TOLERANCE = 2;

const DATE_RE = /^(\d{4}-\d{2}-\d{2})(?:\s+(.*))?$/;

/** "2026-10-12\n        トータス50周年Day3" → { date, name }。日付で始まらなければ date は null。 */
export function parseEventName(raw: string): { date: string | null; name: string } {
  const text = normalizeHeader(raw);
  const m = DATE_RE.exec(text);
  if (!m) return { date: null, name: text };
  return { date: m[1], name: m[2] ?? "" };
}

function inWindow(date: string, window: RoadToWindow): boolean {
  if (date < window.start) return false;
  return window.end === null || date <= window.end;
}

/** 期間内の大会だけで上位3大会の合計を出し、合計の高い順に並べる。 */
export function computeRoadTo(
  rows: readonly RankingRow[],
  window: RoadToWindow,
  hidden: readonly number[] = [],
): RoadToEntry[] {
  const seen = new Set<string>();
  const base = rows.flatMap((row) => {
    if (seen.has(row.athlete_name)) return [];
    seen.add(row.athlete_name);
    const scores = row.event_scores.flatMap((s) => {
      const { date, name } = parseEventName(s.event_name);
      return date !== null && inWindow(date, window) ? [{ date, name, points: s.points }] : [];
    });
    if (scores.length === 0) return [];
    const sorted = [...scores].sort((a, b) => b.points - a.points || a.date.localeCompare(b.date));
    const top = sorted.slice(0, 3);
    const total = top.reduce((sum, s) => sum + s.points, 0);
    return [{ name: row.athlete_name, club: row.club, total, top, count: scores.length }];
  });
  const ordered = [...base].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "ja"));
  return ordered.map((e, i) => {
    const position = i > 0 && ordered[i - 1].total === e.total ? positionOf(ordered, i) : i + 1;
    return { ...e, position, rank: toJoyRank(position, hidden) };
  });
}

function positionOf(ordered: readonly { total: number }[], i: number): number {
  let j = i;
  while (j > 0 && ordered[j - 1].total === ordered[i].total) j -= 1;
  return j + 1;
}

/**
 * JOY の表で使われていない順位の番号（名前の出ない選手が使っている番号）。
 * 例: 13 位の次が 16 位なら 14・15 を返す。同点（同じ番号が並ぶ）は番号の飛びではない。
 */
export function hiddenRanks(rows: readonly { rank: number }[]): number[] {
  const ranks = [...new Set(rows.map((r) => r.rank))].sort((a, b) => a - b);
  const counts = new Map<number, number>();
  for (const r of rows) counts.set(r.rank, (counts.get(r.rank) ?? 0) + 1);
  const hidden: number[] = [];
  let expected = 1;
  for (const r of ranks) {
    for (let k = expected; k < r; k += 1) hidden.push(k);
    expected = r + (counts.get(r) ?? 1);
  }
  return hidden;
}

/** 名前の出ている選手の中での順位を、JOY の番号に換算する（名前の出ない選手の番号を飛ばす）。 */
export function toJoyRank(position: number, hidden: readonly number[]): number {
  let rank = position;
  for (const h of [...hidden].sort((a, b) => a - b)) {
    if (h <= rank) rank += 1;
    else break;
  }
  return rank;
}

/** JOY の番号で lineRank 位以内に入る、いちばん下の選手の合計（=今の線）。足りなければ null。 */
export function currentLine(entries: readonly RoadToEntry[], lineRank: number): number | null {
  const inside = entries.filter((e) => e.rank <= lineRank);
  return inside.length === 0 ? null : inside[inside.length - 1].total;
}

export type LineStatus = "inside" | "near" | "outside";

/** 線との位置。差が丸めの誤差（±2 点）以内なら near。 */
export function lineStatus(total: number, line: number): LineStatus {
  const diff = total - line;
  if (Math.abs(diff) <= ROUNDING_TOLERANCE) return "near";
  return diff > 0 ? "inside" : "outside";
}

export interface Needed {
  /** 入れ替える大会（3大会そろっていなければ null＝空いている枠に入る） */
  replaces: RoadToScore | null;
  /** 線に並ぶのに要る獲得点（小数は切り上げ） */
  points: number;
}

/** 線に並ぶには、どの大会を何点以上の大会に入れ替えればよいか。すでに並んでいれば null。 */
export function neededForLine(top: readonly RoadToScore[], line: number): Needed | null {
  const total = top.reduce((sum, s) => sum + s.points, 0);
  if (total >= line) return null;
  if (top.length < 3) {
    return { replaces: null, points: Math.ceil(line - total) };
  }
  const keep = top[0].points + top[1].points;
  return { replaces: top[2], points: Math.ceil(line - keep) };
}
