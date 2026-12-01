/**
 * 全日本スプリントの E クラス出場権（日本ランキングによる資格）の目安の静的 JSON を作る（ビルド時に実行）。
 * JOY の「RoadTo全日本スプリント20XX」の表（総合・女子）をそのまま取り込む。
 * フォレストのように最新の表から計算し直さないのは、名前の出ない選手の番号の扱いが合わず順位がずれたため
 * （docs/plans/2026-12-01_e-class-qualification.md 第 3 段）。
 * 出力: public/data/road-to-sprint.json。
 * 取り込みに失敗したら既存のファイルを残す。Vercel のビルド環境には前回のファイルがないので、
 * そのときは本番に出ている前回のファイルを取ってきて使う（ビルドは止めない）。
 * ランキング用のフォルダー（public/data/rankings）には置かない＝選手の出場記録に混ぜない。
 */
import { existsSync, writeFileSync } from "fs";
import { join } from "path";
import config from "../src/data/road-to-config.json";
import { parseRankingTable, type JOERankingEntry } from "../src/lib/scraper/rankings";
import type { RoadToSprintData, SprintKey } from "../src/lib/rankings/road-to-sprint";

const OUTPUT = join(process.cwd(), "public/data/road-to-sprint.json");
const MAX_PAGES = 60;
const PROD_URL = "https://trailsjp.vercel.app/data/road-to-sprint.json";
/** 前回より件数がこの割合を下回ったら、途中で切れたとみなして使わない */
const MIN_RATIO = 0.8;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchPageOnce(typeId: number, classId: number, page: number): Promise<string> {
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

/** 1 ページを取る。一時的な失敗に備えて 3 回まで取り直す。 */
async function fetchPage(typeId: number, classId: number, page: number): Promise<string> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const html = await fetchPageOnce(typeId, classId, page);
      if (!/<table/i.test(html)) throw new Error(`invalid ranking HTML ${typeId}/${classId}/${page}`);
      return html;
    } catch (e) {
      last = e;
      await sleep(800 * (attempt + 1));
    }
  }
  throw last;
}

/** 全ページを取る。途中のページで失敗したら例外（不完全な表を出さない）。 */
async function fetchTable(typeId: number, classId: number, title: string): Promise<JOERankingEntry[]> {
  const rows: JOERankingEntry[] = [];
  // JOY の表はページの境目の選手が前後のページに重ねて載るので、順位＋氏名で重複を除く
  const seen = new Set<string>();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const html = await fetchPage(typeId, classId, page);
    // JOY の表が次の年度に切り替わっていたら取り込まない（別の年度の表を今年度として保存しないため）
    if (page === 0 && !html.includes(`${title}(`)) {
      throw new Error(`JOY table ${typeId}/${classId} is not "${title}" (season switched?)`);
    }
    const entries = parseRankingTable(html);
    const fresh = entries.filter((e) => !seen.has(`${e.rank}:${e.athlete_name}`));
    if (fresh.length === 0) return rows;
    for (const e of fresh) seen.add(`${e.rank}:${e.athlete_name}`);
    rows.push(...fresh);
    await sleep(150);
  }
  throw new Error(`reached MAX_PAGES (${MAX_PAGES}) for ${typeId}/${classId}; table may be truncated`);
}

/** 本番に出ている前回のファイル（なければ null） */
async function fetchPrevious(): Promise<RoadToSprintData | null> {
  try {
    const res = await fetch(PROD_URL, { signal: AbortSignal.timeout(15000) });
    return res.ok ? ((await res.json()) as RoadToSprintData) : null;
  } catch {
    return null;
  }
}

/** 取り込みに失敗したとき: 手元にファイルがなければ本番の前回のファイルを置く */
async function keepPrevious(prev: RoadToSprintData | null, reason: string): Promise<void> {
  if (existsSync(OUTPUT)) {
    console.warn(`⚠ road-to-sprint: ${reason}. keeping existing file`);
    return;
  }
  if (prev && prev.label !== config.sprint.label) {
    console.warn(`⚠ road-to-sprint: ${reason}. previous file is for another season (${prev.label}); not used`);
    return;
  }
  if (prev) {
    writeFileSync(OUTPUT, JSON.stringify(prev));
    console.warn(`⚠ road-to-sprint: ${reason}. using previous production file (${prev.generatedAt})`);
    return;
  }
  console.warn(`⚠ road-to-sprint: ${reason}. no previous file; the Road to sprint table will not be shown`);
}

async function main(): Promise<void> {
  const sc = config.sprint;
  const prev = await fetchPrevious();
  const tables = {} as RoadToSprintData["tables"];
  try {
    for (const k of Object.keys(sc.lines) as SprintKey[]) {
      const rows = await fetchTable(sc.joyTypeId, sc.lines[k].joyClassId, sc.joyTitle);
      const prevCount = prev?.label === sc.label ? prev.tables[k]?.length ?? 0 : 0;
      if (rows.length < sc.lines[k].rank || rows.length < prevCount * MIN_RATIO) {
        await keepPrevious(prev, `${k} has only ${rows.length} rows (previous ${prevCount})`);
        return;
      }
      tables[k] = rows;
    }
  } catch (e) {
    await keepPrevious(prev, `fetch failed: ${e instanceof Error ? e.message : String(e)}`);
    return;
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
  // 目安の表示なのでビルドは止めない
  console.warn("⚠ build-road-to-sprint failed:", e);
});
