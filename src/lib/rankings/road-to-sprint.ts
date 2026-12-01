import type { JOERankingEntry } from "../scraper/rankings";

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

/** 一覧に出す形に整える: 大会の点は高い順の上位 3 つだけ（合計・順位は JOY の値のまま）。 */
export function toSprintRows(rows: readonly JOERankingEntry[]): JOERankingEntry[] {
  return rows.map((r) => ({
    ...r,
    event_scores: [...r.event_scores].sort((a, b) => b.points - a.points).slice(0, 3),
  }));
}
