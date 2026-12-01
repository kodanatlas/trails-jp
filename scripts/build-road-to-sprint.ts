/**
 * 全日本スプリントの E クラス出場権（日本ランキングによる資格）の目安の静的 JSON を作る（ビルド時に実行）。
 * JOY の「RoadTo全日本スプリント20XX」の表（総合・女子）をそのまま取り込む。
 * フォレストのように最新の表から計算し直さないのは、名前の出ない選手の番号の扱いが合わず順位がずれたため
 * （docs/plans/2026-12-01_e-class-qualification.md 第 3 段）。
 * 出力: public/data/road-to-sprint.json。取り込みに失敗したら既存のファイルを残す（ビルドは止めない）。
 * ランキング用のフォルダー（public/data/rankings）には置かない＝選手の出場記録に混ぜない。
 */
import { writeFileSync } from "fs";
import { join } from "path";
import config from "../src/data/road-to-config.json";
import { parseRankingTable, type JOERankingEntry } from "../src/lib/scraper/rankings";
import type { RoadToSprintData, SprintKey } from "../src/lib/rankings/road-to-sprint";

const OUTPUT = join(process.cwd(), "public/data/road-to-sprint.json");
const MAX_PAGES = 40;

async function fetchPage(typeId: number, classId: number, page: number): Promise<string> {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    try {
      const res = await fetch(
        `https://trailsjp.vercel.app/api/rankings/proxy?typeId=${typeId}&classId=${classId}&page=${page}`,
        { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(15000) },
      );
      if (res.ok) return await res.text();
    } catch {
      /* JOY 直接に切り替える */
    }
  }
  const base = `https://japan-o-entry.com/ranking/ranking/ranking_index/${typeId}/${classId}`;
  const res = await fetch(page === 0 ? base : `${base}/${page}`, {
    headers: { "User-Agent": "trails.jp/1.0 (build sync)" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${base}/${page}`);
  return await res.text();
}

/** 全ページを取る。途中のページで失敗したら例外（不完全な表を出さない）。 */
async function fetchTable(typeId: number, classId: number): Promise<JOERankingEntry[]> {
  const rows: JOERankingEntry[] = [];
  // JOY の表はページの境目の選手が前後のページに重ねて載るので、順位＋氏名で重複を除く
  const seen = new Set<string>();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const html = await fetchPage(typeId, classId, page);
    if (!/<table/i.test(html)) throw new Error(`invalid ranking HTML ${typeId}/${classId}/${page}`);
    const entries = parseRankingTable(html);
    const fresh = entries.filter((e) => !seen.has(`${e.rank}:${e.athlete_name}`));
    if (fresh.length === 0) return rows;
    for (const e of fresh) seen.add(`${e.rank}:${e.athlete_name}`);
    rows.push(...fresh);
    await new Promise((r) => setTimeout(r, 150));
  }
  return rows;
}

async function main(): Promise<void> {
  const sc = config.sprint;
  const tables = {} as RoadToSprintData["tables"];
  for (const k of Object.keys(sc.lines) as SprintKey[]) {
    const rows = await fetchTable(sc.joyTypeId, sc.lines[k].joyClassId);
    if (rows.length < sc.lines[k].rank) {
      console.warn(`⚠ road-to-sprint: ${k} has only ${rows.length} rows, keeping existing file`);
      return;
    }
    tables[k] = rows;
  }
  const data: RoadToSprintData = {
    generatedAt: new Date().toISOString(),
    label: sc.label,
    window: sc.window,
    tables,
  };
  writeFileSync(OUTPUT, JSON.stringify(data));
  console.log(`✓ road-to-sprint.json: SO ${tables.SO.length}人 / SW ${tables.SW.length}人`);
}

main().catch((e) => {
  console.warn("⚠ build-road-to-sprint failed, keeping existing file:", e);
});
