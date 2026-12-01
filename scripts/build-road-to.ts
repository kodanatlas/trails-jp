/**
 * 全日本 E クラス出場権（日本ランキングによる資格）の目安の静的 JSON を作る（ビルド時に実行）。
 * 入力: public/data/rankings/elite_forest_M21E.json（総合）・W21E.json（女子）＝ build-analysis-index が JOY から取り込んだ最新ランキング
 * 出力: public/data/road-to.json（選手ごとの Road to の暫定順位・上位3大会・線）
 * 週ごとの線は Supabase の road_to_line_weekly に残す（失敗しても続行）。
 * 設計: docs/plans/2026-12-01_e-class-qualification.md
 */
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import config from "../src/data/road-to-config.json";
import { normalizeNameKey } from "../src/lib/name-key";
import { computeRoadTo, currentLine, hiddenRanks, type RankingRow, type RoadToEntry } from "../src/lib/rankings/road-to";
import type { RoadToData, RoadToKey } from "../src/lib/rankings/road-to-data";

const ROOT = process.cwd();
const OUTPUT = join(ROOT, "public/data/road-to.json");
const META = join(ROOT, "src/data/rankings-meta.json");
const SOURCES: Record<RoadToKey, string> = {
  ME: join(ROOT, "public/data/rankings/elite_forest_M21E.json"),
  WE: join(ROOT, "public/data/rankings/elite_forest_W21E.json"),
};

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function compact(e: RoadToEntry): [number, number, number, [string, string, number][]] {
  return [e.rank, e.total, e.count, e.top.map((s) => [s.date, s.name, s.points])];
}

/** その週の月曜日（JST）。build-analysis-index の週キーと同じ考え方。 */
function mondayJst(now: Date): string {
  const j = new Date(now.getTime() + 9 * 3600 * 1000);
  const x = new Date(Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x.toISOString().slice(0, 10);
}

async function saveWeeklyLines(data: RoadToData): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    console.warn("⚠ road-to: Supabase not configured, skipping road_to_line_weekly");
    return;
  }
  const week = mondayJst(new Date());
  const rows = (Object.keys(data.lines) as RoadToKey[]).map((k) => ({
    week,
    season: data.season,
    line_key: k,
    line_rank: data.lines[k].rank,
    line_points: data.lines[k].current,
    entries: data.counts[k],
    joy_generated_at: data.generatedAt,
  }));
  try {
    const res = await fetch(`${url}/rest/v1/road_to_line_weekly?on_conflict=week,season,line_key`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates",
      },
      body: JSON.stringify(rows),
    });
    if (!res.ok) console.warn(`⚠ road_to_line_weekly upsert failed: HTTP ${res.status}`);
    else console.log(`✓ road_to_line_weekly: ${rows.length} rows for ${week}`);
  } catch (e) {
    console.warn("⚠ road_to_line_weekly upsert failed:", e);
  }
}

async function main(): Promise<void> {
  const missing = Object.values(SOURCES).filter((p) => !existsSync(p));
  if (missing.length > 0) {
    console.warn(`⚠ road-to: ranking files missing (${missing.join(", ")}), keeping existing road-to.json`);
    return;
  }
  const meta = existsSync(META) ? readJson<{ generatedAt?: string }>(META) : {};
  const window = config.window as { start: string; end: string | null };
  const athletes: RoadToData["athletes"] = {};
  const lines = {} as RoadToData["lines"];
  const counts = {} as RoadToData["counts"];

  for (const k of ["ME", "WE"] as const) {
    const rows = readJson<RankingRow[]>(SOURCES[k]);
    const entries = computeRoadTo(rows, window, hiddenRanks(rows));
    const lc = config.lines[k];
    lines[k] = { rank: lc.rank, final: lc.final, current: currentLine(entries, lc.rank) };
    counts[k] = entries.length;
    for (const e of entries) {
      const nameKey = normalizeNameKey(e.name);
      athletes[nameKey] = { ...athletes[nameKey], [k]: compact(e) };
    }
  }

  if (counts.ME === 0) {
    console.warn("⚠ road-to: no entries in window, keeping existing road-to.json");
    return;
  }
  const data: RoadToData = {
    generatedAt: meta.generatedAt ?? null,
    season: config.season,
    label: config.label,
    window,
    lines,
    counts,
    athletes,
  };
  writeFileSync(OUTPUT, JSON.stringify(data));
  console.log(
    `✓ road-to.json: ME ${counts.ME}人 (70位の線 ${lines.ME.current}) / WE ${counts.WE}人 (50位の線 ${lines.WE.current})`,
  );
  await saveWeeklyLines(data);
}

main().catch((e) => {
  // 目安の表示なのでビルドは止めない（既存の road-to.json を残す）
  console.warn("⚠ build-road-to failed:", e);
});
