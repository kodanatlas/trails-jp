/**
 * 全ランキング JSON を読み込み、athlete-index.json と club-stats.json を生成。
 * athlete-index.json は軽量版（イベント詳細なし）で高速ロード向け。
 * Usage: npx tsx scripts/build-analysis-index.ts
 */
import * as fs from "fs";
import * as path from "path";
import { splitAffiliations } from "../src/lib/club-normalize";
import { computeWeekendPoints } from "../src/lib/weekend-points";
import { jstNowLabel, jstToday } from "../src/lib/weekend-window";
import { eventFuzzyMatch } from "../src/lib/analysis/event-match";
import { buildCrossRaceIndex, type LcRaceRow } from "../src/lib/analysis/cross-race";
import {
  buildLegFingerprintArtifacts,
  buildLegFingerprintIndex,
  detectHomonymKeys,
  sortLegRowsCanonical,
  type TrackedLegRow,
  type CompanionRow,
} from "../src/lib/analysis/leg-fingerprint";
import {
  FingerprintInvariantError,
  fingerprintGen,
  verifyDetailsAgainstSource,
  verifyFingerprintDetails,
} from "../src/lib/analysis/leg-fingerprint-details";
import { LegFpPublishError, writeFileAtomic, writeLegFpShards } from "./leg-fp-shards";
import { findDuplicateNames, makeScoreMergeKey } from "../src/lib/analysis/score-merge";
import { resolveAliasName, resolveEntryAliases } from "../src/lib/identity/athlete-alias";
import { extractEventHeaders } from "../src/lib/rankings/event-headers";
import { JST_OFFSET_MS, jstMonthKeys } from "../src/lib/analysis/snapshot-keys";
import { detectHomonymCandidates, type RankingFileForDetect } from "../src/lib/identity/homonym-detect";
import {
  computeAdjustedTop3,
  estimateSprintGapModel,
  fillPoint,
  inferWindowStart,
  oneYearBefore,
  poolEvents,
  sprintGapFor,
  type PairedAthleteInput,
  type ScoreEvent,
  type SprintGapModel,
} from "../src/lib/analysis/adjusted-points";

// --- Types ---
interface RawEntry {
  rank: number;
  athlete_name: string;
  club: string;
  total_points: number;
  is_active: boolean;
  event_scores: { event_name: string; points: number }[];
}

interface RankingRef {
  type: string;
  className: string;
  rank: number;
  totalPoints: number;
  isActive: boolean;
}

interface AthleteSummary {
  name: string;
  clubs: string[];
  appearances: RankingRef[];
  bestRank: number;
  avgTotalPoints: number;
  forestCount: number;
  sprintCount: number;
  type: "sprinter" | "forester" | "allrounder" | "unknown";
  forestSprintLean: number | null; // z-score差(正=Forest寄り/負=Sprint寄り)。両無差別出場時のみ
  adjustedPoints: number | null; // 補正済みポイント（各大会をフォレスト基準に補正→混在で上位3大会合計）
  sprintGap: number | null; // この選手のスプリント大会から差し引く1大会あたりの水準差（水準依存）
  openForest: { pts: number; rank: number } | null; // 無補正の実点＋順位（Forest無差別）
  openSprint: { pts: number; rank: number } | null; // 無補正の実点＋順位（Sprint無差別）
  recentForm: number;
  raceCount: number; // 重複排除済みの出場大会数（種目合算）
}

interface ClubMember {
  name: string;
  bestRank: number;
  avgTotalPoints: number;
  adjustedPoints: number | null; // 補正済みポイント（各大会をフォレスト基準に補正→混在で上位3大会合計）
  rankingType: string;
  className: string;
  athleteType: "sprinter" | "forester" | "allrounder" | "unknown";
  isActive: boolean;
  categoryCount: number;
  recentForm: number;
  consistency: number;
  eventCount: number;
}

interface ClubProfile {
  name: string;
  memberCount: number;
  activeCount: number;
  avgPoints: number;
  members: ClubMember[];
  forestCount: number;
  sprintCount: number;
  delta?: {
    memberCount: { mom: number | null; yoy: number | null };
    activeCount: { mom: number | null; yoy: number | null };
    avgPoints: { mom: number | null; yoy: number | null };
  };
}

// --- Helpers ---
/**
 * 年齢別無差別カテゴリの totalPoints を z-score で正規化して特性を判定。
 * 母集団の平均・標準偏差で正規化し、z-score 差が 0.3 以上で分類。
 * 両方の無差別カテゴリに出場 → z-score 比較。
 * 片方のみ出場 → その種目に分類。
 * どちらも未出場 → appearances の forestCount/sprintCount で判定。
 */
function classifyType(
  appearances: RankingRef[],
  popStats: { forestMean: number; forestStd: number; sprintMean: number; sprintStd: number },
): AthleteSummary["type"] {
  const isFemale = appearances.some((r) => r.className === "女子無差別" || r.className === "S_女子無差別");
  const fClass = isFemale ? "女子無差別" : "無差別";
  const sClass = isFemale ? "S_女子無差別" : "S_無差別";
  const fApp = appearances.find((r) => r.type === "age_forest" && r.className === fClass);
  const sApp = appearances.find((r) => r.type === "age_sprint" && r.className === sClass);

  if (fApp && sApp) {
    const fZ = (fApp.totalPoints - popStats.forestMean) / popStats.forestStd;
    const sZ = (sApp.totalPoints - popStats.sprintMean) / popStats.sprintStd;
    const diff = fZ - sZ;
    if (diff > 0.3) return "forester";
    if (diff < -0.3) return "sprinter";
    return "allrounder";
  }
  if (fApp) return "forester";
  if (sApp) return "sprinter";

  // 無差別カテゴリなし → appearances の種目で判定
  const hasForest = appearances.some((r) => r.type.includes("forest"));
  const hasSprint = appearances.some((r) => r.type.includes("sprint"));
  if (hasForest && !hasSprint) return "forester";
  if (hasSprint && !hasForest) return "sprinter";
  if (hasForest && hasSprint) return "allrounder";
  return "unknown";
}

/**
 * Forest/Sprint の「寄り」度合いを z-score 差で返す（正=Forest寄り / 負=Sprint寄り）。
 * バッジ分類(classifyType)と同じ母集団正規化を使う。両無差別カテゴリに出場している場合のみ
 * 値を返す（=公平に比較できる場合のみ）。生ポイント差はスプリントが全体に高得点なため
 * 77%がSprint寄りに偏る → z-score差で補正する。UI のバー位置に使う。
 */
function forestSprintLean(
  appearances: RankingRef[],
  popStats: { forestMean: number; forestStd: number; sprintMean: number; sprintStd: number },
): number | null {
  const isFemale = appearances.some((r) => r.className === "女子無差別" || r.className === "S_女子無差別");
  const fClass = isFemale ? "女子無差別" : "無差別";
  const sClass = isFemale ? "S_女子無差別" : "S_無差別";
  const fApp = appearances.find((r) => r.type === "age_forest" && r.className === fClass);
  const sApp = appearances.find((r) => r.type === "age_sprint" && r.className === sClass);
  if (!fApp || !sApp || popStats.forestStd === 0 || popStats.sprintStd === 0) return null;
  const fZ = (fApp.totalPoints - popStats.forestMean) / popStats.forestStd;
  const sZ = (sApp.totalPoints - popStats.sprintMean) / popStats.sprintStd;
  return Math.round((fZ - sZ) * 1000) / 1000;
}

/** 無差別クラスの大会得点（補正済みポイント用・プール前の生データ） */
interface OpenEventRaw extends ScoreEvent {
  className: string;
  discipline: "forest" | "sprint";
}

/** 性別に応じた無差別クラスの大会だけを、窓内・日付付き・重複なしに絞る（女子の二重計上を防ぐ） */
function openPools(
  appearances: RankingRef[],
  openEvents: OpenEventRaw[],
  windowStart: string,
): {
  female: boolean;
  forest: ScoreEvent[];
  sprint: ScoreEvent[];
  fills: { forest: number | null; sprint: number | null };
} {
  const female = appearances.some((r) => r.className === "女子無差別" || r.className === "S_女子無差別");
  const fClass = female ? "女子無差別" : "無差別";
  const sClass = female ? "S_女子無差別" : "S_無差別";
  const raw = (disc: "forest" | "sprint", cls: string) =>
    openEvents.filter((e) => e.discipline === disc && e.className === cls);
  return {
    female,
    forest: poolEvents(raw("forest", fClass), windowStart),
    sprint: poolEvents(raw("sprint", sClass), windowStart),
    fills: { forest: fillPoint(raw("forest", fClass)), sprint: fillPoint(raw("sprint", sClass)) },
  };
}

/**
 * 補正済みポイント（JOY の上位3大会合計を種目補正した版）。算出は src/lib/analysis/adjusted-points.ts。
 * 大会プールが空なら null（表示側で従来値にフォールバック）。
 */
function computeAdjustedPoints(
  appearances: RankingRef[],
  pools: ReturnType<typeof openPools>,
  model: SprintGapModel,
): {
  adjustedPoints: number | null;
  sprintGap: number | null;
  openForest: { pts: number; rank: number } | null;
  openSprint: { pts: number; rank: number } | null;
} {
  const fClass = pools.female ? "女子無差別" : "無差別";
  const sClass = pools.female ? "S_女子無差別" : "S_無差別";
  const fApp = appearances.find((r) => r.type === "age_forest" && r.className === fClass);
  const sApp = appearances.find((r) => r.type === "age_sprint" && r.className === sClass);
  const openForest = fApp ? { pts: fApp.totalPoints, rank: fApp.rank } : null;
  const openSprint = sApp ? { pts: sApp.totalPoints, rank: sApp.rank } : null;

  const sprintGap = sprintGapFor(
    pools.female,
    pools.forest.map((e) => e.points),
    pools.sprint.map((e) => e.points),
    model,
  );
  const { total } = computeAdjustedTop3(pools.forest, pools.sprint, sprintGap ?? 0, pools.fills);
  return { adjustedPoints: total, sprintGap, openForest, openSprint };
}

function parseFilename(file: string): { type: string; className: string } | null {
  const base = file.replace(".json", "");
  const prefixes = ["elite_forest_", "elite_sprint_", "age_forest_", "age_sprint_"];
  for (const prefix of prefixes) {
    if (base.startsWith(prefix)) {
      return {
        type: prefix.slice(0, -1), // remove trailing _
        className: base.slice(prefix.length),
      };
    }
  }
  return null;
}


// --- Main ---
const RANKINGS_DIR = path.resolve(__dirname, "../public/data/rankings");
const OUTPUT_DIR = path.resolve(__dirname, "../public/data");

interface AliasStats {
  renamed: number;
  passthrough: number;
}

function writeRankingFileAtomic(filePath: string, entries: RawEntry[]): void {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(entries, null, 2));
    fs.renameSync(tmpPath, filePath);
  } finally {
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  }
}

/** 既存ランキングを改名し、変更がある場合だけ同一ディレクトリ内で原子的に置換する。 */
function rewriteExistingRankingAliases(fileName: string): AliasStats {
  const filePath = path.join(RANKINGS_DIR, fileName);
  let entries: RawEntry[];
  try {
    entries = JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {
    return { renamed: 0, passthrough: 0 };
  }

  const resolution = resolveEntryAliases(entries);
  if (resolution.renamed > 0) writeRankingFileAtomic(filePath, resolution.entries);
  return { renamed: resolution.renamed, passthrough: resolution.passthrough };
}

function rewriteAllExistingRankingAliases(): AliasStats {
  let renamed = 0;
  let passthrough = 0;
  const fileNames = fs.readdirSync(RANKINGS_DIR).filter((file) => file.endsWith(".json"));
  for (const fileName of fileNames) {
    const stats = rewriteExistingRankingAliases(fileName);
    renamed += stats.renamed;
    passthrough += stats.passthrough;
  }
  return { renamed, passthrough };
}

interface ParsedEvent {
  date: string;
  eventName: string;
  points: number;
  discipline: "forest" | "sprint";
}

const athleteMap = new Map<string, {
  clubs: Set<string>;
  appearances: RankingRef[];
  allEvents: ParsedEvent[]; // 全イベントスコア（重複排除前）
  openEvents: OpenEventRaw[]; // 無差別クラスの大会得点（補正済みポイント用・男女両クラスを保持し後で性別で選ぶ）
}>();

// --- 無差別4クラスをJOYから最新取得してJSON上書き ---
import * as cheerio from "cheerio";

// 全ランキングカテゴリを ranking-configs.json から導出してJOYから最新取得。
// （2026-05 以前は無差別4クラスのみ更新 → 全77カテゴリに拡張）
interface RankingClassRef { typeId: number; classId: number; file: string }
const ALL_CLASSES: RankingClassRef[] = (() => {
  const configPath = path.resolve(__dirname, "../src/data/ranking-configs.json");
  const configs: { type: string; typeId: number; classes: { id: number; name: string }[] }[] =
    JSON.parse(fs.readFileSync(configPath, "utf-8"));
  const list: RankingClassRef[] = [];
  for (const t of configs) {
    for (const c of t.classes) {
      list.push({ typeId: t.typeId, classId: c.id, file: `${t.type}_${c.name}.json` });
    }
  }
  return list;
})();

function parsePage(html: string): RawEntry[] {
  const $ = cheerio.load(html);
  const entries: RawEntry[] = [];
  const eventHeaders: string[] = [];
  $("table thead th, table tr:first-child th").each((i, th) => {
    if (i > 3) eventHeaders.push($(th).text().trim());
  });
  $("table tbody tr").each((_, row) => {
    const cells = $(row).find("td");
    if (cells.length < 4) return;
    const rank = parseInt(cells.eq(0).text().trim(), 10);
    if (isNaN(rank)) return;
    const athlete_name = cells.eq(1).text().trim();
    if (!athlete_name) return;
    const club = cells.eq(2).text().trim();
    const total_points = parseFloat(cells.eq(3).text().trim()) || 0;
    const rowClass = $(row).attr("class") ?? "";
    const is_active = !rowClass.includes("out_ranker");
    const event_scores: { event_name: string; points: number }[] = [];
    cells.each((i, cell) => {
      if (i > 3 && eventHeaders[i - 4]) {
        const pts = parseFloat($(cell).text().trim());
        if (!isNaN(pts) && pts > 0) event_scores.push({ event_name: eventHeaders[i - 4], points: pts });
      }
    });
    entries.push({ rank, athlete_name, club, total_points, is_active, event_scores });
  });
  return entries;
}

// 全カテゴリ取得時のビルド時間/JOY負荷の制御値（環境変数で上書き可）。
// 既定の並列度を 4→8 に引き上げてビルドを高速化。JOY がレート制限を返す/失敗が増える場合は
// BUILD_FETCH_CONCURRENCY=4 などに下げる（失敗カテゴリは既存ファイル保持なのでデータは壊れない）。
const envNum = (v: string | undefined, dflt: number): number => {
  const n = v != null ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : dflt;
};
const FETCH_CONCURRENCY = envNum(process.env.BUILD_FETCH_CONCURRENCY, 8);  // 同時取得カテゴリ数（旧既定4）
const REQUEST_DELAY_MS = envNum(process.env.BUILD_REQUEST_DELAY_MS, 120);  // 同一カテゴリ内のページ間スロットル（旧150）
const MAX_PAGES = envNum(process.env.BUILD_MAX_PAGES, 60);                 // 1カテゴリあたりページ数の安全上限

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** ランキング表を含む正常応答かを判定（エラー/タイムアウト代替ページを弾く） */
function isValidRankingHtml(html: string): boolean {
  // JOYのランキングページは空クラスでも <table>（ヘッダ）を含む
  if (!/<table/i.test(html)) return false;
  if (/<title>[^<]*(40[0-9]|50[0-9]|Error|エラー|Not Found)/i.test(html)) return false;
  return true;
}

/** 1ページ分を取得（プロキシ → JOY直接）。失敗時は例外を投げる。 */
async function fetchRankingPageOnce(typeId: number, classId: number, page: number): Promise<string> {
  const secret = process.env.CRON_SECRET;

  // 1. プロキシ経由（Vercelビルド環境からJOY直接が失敗するため）
  if (secret) {
    try {
      const proxyUrl = `https://trailsjp.vercel.app/api/rankings/proxy?typeId=${typeId}&classId=${classId}&page=${page}`;
      const res = await fetch(proxyUrl, {
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) {
        const html = await res.text();
        if (isValidRankingHtml(html)) return html;
      }
    } catch { /* fall through to direct */ }
  }

  // 2. JOY直接（ローカルビルド時はこちらが成功する）
  const joyUrl = page === 0
    ? `https://japan-o-entry.com/ranking/ranking/ranking_index/${typeId}/${classId}`
    : `https://japan-o-entry.com/ranking/ranking/ranking_index/${typeId}/${classId}/${page}`;
  const res = await fetch(joyUrl, {
    headers: { "User-Agent": "trails.jp/1.0 (build sync)" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${joyUrl}`);
  const html = await res.text();
  if (!isValidRankingHtml(html)) throw new Error(`invalid ranking HTML ${joyUrl}`);
  return html;
}

/**
 * 1ページ分のHTMLを取得。一時的なエラー（JOYの500等）に備え指数的バックオフでリトライする。
 * 全リトライ失敗時は例外を投げ、呼び出し側で「既存ファイル保持」に倒す。
 */
async function fetchRankingPage(typeId: number, classId: number, page: number): Promise<string> {
  const MAX_RETRIES = 3;
  let lastErr: unknown;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await fetchRankingPageOnce(typeId, classId, page);
    } catch (e) {
      lastErr = e;
      if (attempt < MAX_RETRIES - 1) await sleep(800 * (attempt + 1));
    }
  }
  throw lastErr;
}

interface EventScoreLossStats {
  matchedAthletes: number;
  lostAthletes: number;
  lostScores: number;
  lostTwoPlusAthletes: number;
  leftRankingAthletes: number;
}

interface FetchCategoryResult {
  message: string;
  renamed: number;
  passthrough: number;
  eventScoreLoss: EventScoreLossStats;
  /** 1ページ目で観測した大会列（ranking-headers.json 用）。既存ファイル保持時は null。 */
  eventHeaders: string[] | null;
}

/**
 * 1カテゴリ分を全ページ取得してJSONを更新する。
 * いずれかのページ取得が失敗した場合は例外が伝播し、呼び出し側で既存ファイルを保持する（原子的更新）。
 * 戻り値は結果サマリと改名件数。
 */
async function fetchCategory(cls: RankingClassRef): Promise<FetchCategoryResult> {
  const allFresh: RawEntry[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  let consecutiveFailures = 0;
  let renamed = 0;
  let passthrough = 0;
  let eventHeaders: string[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    let html: string;
    try {
      html = await fetchRankingPage(cls.typeId, cls.classId, page);
      // 大会列ヘッダは全ページ共通なので1ページ目だけ記録（JOY 更新検知の比較元）
      if (page === 0) eventHeaders = extractEventHeaders(html);
    } catch (e) {
      // 先頭ページの失敗はカテゴリ全体を中断（既存ファイル保持。途中順位から始まる不完全データを出さない）
      if (page === 0) throw e;
      // 中間ページの単発障害（JOY側の特定ページ500など）はスキップして次ページへ継続。
      // 連続失敗が続く場合のみ終端/恒久障害とみなして打ち切る（暴走防止）。
      skipped++;
      consecutiveFailures++;
      if (consecutiveFailures >= 3) break;
      continue;
    }
    consecutiveFailures = 0;

    const entries = parsePage(html);
    if (entries.length === 0) break; // 空ページ＝ページネーション終端

    let added = 0;
    for (const e of entries) {
      const resolution = resolveEntryAliases([e]);
      const resolvedEntry = resolution.entries[0];
      const key = resolution.passthrough > 0
        ? `${resolvedEntry.rank}:${resolvedEntry.athlete_name}:${resolvedEntry.club}`
        : `${resolvedEntry.rank}:${resolvedEntry.athlete_name}`;
      if (!seen.has(key)) {
        seen.add(key);
        allFresh.push(resolvedEntry);
        renamed += resolution.renamed;
        passthrough += resolution.passthrough;
        added++;
      }
    }
    if (added === 0) break;
    await sleep(REQUEST_DELAY_MS);
  }

  // 取得結果が空 → 既存ファイルを保持（空クラス or 一時的空応答でデータを消さない）
  if (allFresh.length === 0) {
    const existingStats = rewriteExistingRankingAliases(cls.file);
    return {
      message: `${cls.file}: 0 entries (kept existing)`,
      renamed: renamed + existingStats.renamed,
      passthrough: passthrough + existingStats.passthrough,
      eventScoreLoss: {
        matchedAthletes: 0,
        lostAthletes: 0,
        lostScores: 0,
        lostTwoPlusAthletes: 0,
        leftRankingAthletes: 0,
      },
      eventHeaders: null,
    };
  }

  // 既存データのイベントスコアをマージ（JOYは直近~1年分のみ返すため過去分を引き継ぐ）
  const filePath = path.join(RANKINGS_DIR, cls.file);
  let existing: RawEntry[] = [];
  try {
    existing = JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch { /* first run */ }

  const existingResolution = resolveEntryAliases(existing);
  // 旧版・新版の各ファイル内で見つかった重複名の和を、両側で共通して使う。
  // 単純に旧版と新版を連結して数えると、継続掲載中の全選手を重複と誤判定するため分けて検出する。
  const duplicateNames = new Set([
    ...findDuplicateNames(existingResolution.entries),
    ...findDuplicateNames(allFresh),
  ]);
  if (duplicateNames.size > 0) {
    console.warn(
      `⚠ ${cls.file}: duplicate athlete names use club-specific score merge keys (${[...duplicateNames].join(", ")})`,
    );
  }

  const existingScores = new Map<string, { event_name: string; points: number }[]>();
  for (const e of existingResolution.entries) {
    existingScores.set(makeScoreMergeKey(e, duplicateNames), e.event_scores || []);
  }
  for (const entry of allFresh) {
    const oldScores = existingScores.get(makeScoreMergeKey(entry, duplicateNames));
    if (oldScores && oldScores.length > 0) {
      const scoreMap = new Map<string, { event_name: string; points: number }>();
      for (const s of oldScores) scoreMap.set(s.event_name, s);
      for (const s of entry.event_scores) scoreMap.set(s.event_name, s);
      entry.event_scores = [...scoreMap.values()];
    }
  }

  // 書き出し直前に旧版と比較する。ランキングから消えた選手は損失と分けて数える。
  const beforeCounts = new Map<string, number>();
  const afterCounts = new Map<string, number>();
  for (const entry of existingResolution.entries) {
    const key = makeScoreMergeKey(entry, duplicateNames);
    beforeCounts.set(key, Math.max(beforeCounts.get(key) ?? 0, entry.event_scores?.length ?? 0));
  }
  for (const entry of allFresh) {
    const key = makeScoreMergeKey(entry, duplicateNames);
    afterCounts.set(key, Math.max(afterCounts.get(key) ?? 0, entry.event_scores?.length ?? 0));
  }

  const eventScoreLoss: EventScoreLossStats = {
    matchedAthletes: 0,
    lostAthletes: 0,
    lostScores: 0,
    lostTwoPlusAthletes: 0,
    leftRankingAthletes: 0,
  };
  for (const [key, beforeCount] of beforeCounts) {
    const afterCount = afterCounts.get(key);
    if (afterCount == null) {
      eventScoreLoss.leftRankingAthletes++;
      continue;
    }

    eventScoreLoss.matchedAthletes++;
    const lost = beforeCount - afterCount;
    if (lost <= 0) continue;
    eventScoreLoss.lostAthletes++;
    eventScoreLoss.lostScores += lost;
    if (lost >= 2) eventScoreLoss.lostTwoPlusAthletes++;
  }

  writeRankingFileAtomic(filePath, allFresh);
  return {
    message: `${cls.file}: ${allFresh.length} entries${skipped ? ` (${skipped} page(s) skipped on error)` : ""}`,
    renamed,
    passthrough,
    eventScoreLoss,
    // 抽出0件は比較元として公開しない（kept 扱い）
    eventHeaders: eventHeaders.length > 0 ? eventHeaders : null,
  };
}

/**
 * JOY 更新検知用 manifest（public/data/ranking-headers.json）を書く。
 * rankings/ 配下はランキング JSON として全件読まれるため、その外に置く。
 */
function writeRankingHeadersManifest(observed: ReadonlyMap<string, string[] | null>): void {
  const categories = Object.fromEntries(
    ALL_CLASSES.map((cls) => {
      const headers = observed.get(cls.file) ?? null;
      return [cls.file, headers ? { status: "fetched", headers } : { status: "kept", headers: [] }];
    }),
  );
  const manifest = { generatedAt: new Date().toISOString(), categories };
  writeFileAtomic(path.join(OUTPUT_DIR, "ranking-headers.json"), JSON.stringify(manifest));
  const fetched = [...observed.values()].filter(Boolean).length;
  console.log(`✓ ranking-headers.json: ${fetched}/${ALL_CLASSES.length} categories fetched`);
}

/** 全カテゴリを並列度を絞って取得。失敗カテゴリは既存ファイルを保持する。 */
async function fetchFreshRankings(): Promise<AliasStats> {
  const t0 = Date.now();
  const queue = [...ALL_CLASSES];
  let updated = 0, kept = 0, failed = 0;
  let renamed = 0, passthrough = 0;
  const eventScoreLoss: EventScoreLossStats = {
    matchedAthletes: 0,
    lostAthletes: 0,
    lostScores: 0,
    lostTwoPlusAthletes: 0,
    leftRankingAthletes: 0,
  };
  const observedHeaders = new Map<string, string[] | null>();

  async function worker() {
    for (;;) {
      const cls = queue.shift();
      if (!cls) return;
      try {
        const result = await fetchCategory(cls);
        observedHeaders.set(cls.file, result.eventHeaders);
        if (result.message.includes("kept existing")) kept++; else updated++;
        renamed += result.renamed;
        passthrough += result.passthrough;
        eventScoreLoss.matchedAthletes += result.eventScoreLoss.matchedAthletes;
        eventScoreLoss.lostAthletes += result.eventScoreLoss.lostAthletes;
        eventScoreLoss.lostScores += result.eventScoreLoss.lostScores;
        eventScoreLoss.lostTwoPlusAthletes += result.eventScoreLoss.lostTwoPlusAthletes;
        eventScoreLoss.leftRankingAthletes += result.eventScoreLoss.leftRankingAthletes;
        console.log(` → ${result.message}`);
      } catch (e) {
        failed++;
        let aliasRewriteFailure = "";
        try {
          const existingStats = rewriteExistingRankingAliases(cls.file);
          renamed += existingStats.renamed;
          passthrough += existingStats.passthrough;
        } catch (aliasError) {
          aliasRewriteFailure = `; alias rewrite failed: ${(aliasError as Error).message}`;
        }
        console.warn(`  Failed ${cls.file}: keeping existing file (${(e as Error).message}${aliasRewriteFailure})`);
      }
    }
  }

  await Promise.all(Array.from({ length: FETCH_CONCURRENCY }, () => worker()));
  writeRankingHeadersManifest(observedHeaders);
  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`Rankings fetch done in ${elapsedSec}s (concurrency=${FETCH_CONCURRENCY}): ${updated} updated, ${kept} kept(empty), ${failed} failed(kept existing).`);
  const lossMessage =
    `Event scores: ${eventScoreLoss.matchedAthletes} matched, ${eventScoreLoss.lostAthletes} lost (total -${eventScoreLoss.lostScores}), ${eventScoreLoss.leftRankingAthletes} left ranking.` +
    (eventScoreLoss.lostTwoPlusAthletes > 0
      ? ` ⚠ ${eventScoreLoss.lostTwoPlusAthletes} athletes lost 2+ scores.`
      : "");
  if (eventScoreLoss.lostTwoPlusAthletes > 0) {
    console.warn(lossMessage);
  } else {
    console.log(lossMessage);
  }
  return { renamed, passthrough };
}

// --- メイン処理（async fetch後に同期処理を続行） ---
async function main() {

// SKIP_FETCH=1: JOY 再取得を丸ごとスキップ（ローカル既存 JSON で index/snapshot/movers 経路だけ回すドライラン用）
let aliasStats: AliasStats;
if (process.env.SKIP_FETCH === "1") {
  console.log("⚠ SKIP_FETCH=1: JOY 再取得をスキップし、ローカル既存 JSON を使用します");
  aliasStats = rewriteAllExistingRankingAliases();
  // 今回は取得していないので、古い fetched ヘッダを持ち越さず全件 kept にする
  writeRankingHeadersManifest(new Map());
} else {
  console.log(`Fetching fresh rankings from JOY (all ${ALL_CLASSES.length} categories, concurrency=${FETCH_CONCURRENCY})...`);
  try {
    aliasStats = await fetchFreshRankings();
  } catch (e) {
    console.warn("Ranking fetch failed, using local files:", e);
    aliasStats = rewriteAllExistingRankingAliases();
    writeRankingHeadersManifest(new Map());
  }
}
console.log(`Athlete aliases: ${aliasStats.renamed} renamed, ${aliasStats.passthrough} passthrough (unresolved).`);
if (aliasStats.passthrough > 0) {
  console.warn(`⚠ Athlete alias table needs review: ${aliasStats.passthrough} unresolved entries passed through.`);
}

// ランキング取得時刻を記録（ランキングページの「最終更新」表示用）。
// ビルド = 週次取得タイミングなので、ビルド時刻 ≒ データ取得時刻。
{
  const now = new Date();
  const generatedAtJst = now.toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  });
  const metaPath = path.resolve(__dirname, "../src/data/rankings-meta.json");
  fs.writeFileSync(metaPath, JSON.stringify({ generatedAt: now.toISOString(), generatedAtJst }, null, 2));
  console.log(`✓ rankings-meta.json: ${generatedAtJst}`);
}

const files = fs.readdirSync(RANKINGS_DIR).filter((f) => f.endsWith(".json"));
console.log(`Reading ${files.length} ranking files...`);

function parseEventName(raw: string): { date: string; eventName: string } {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})\s+([\s\S]+)$/);
  if (match) return { date: match[1], eventName: match[2].trim() };
  return { date: "", eventName: trimmed };
}

const homonymInput: RankingFileForDetect[] = [];

for (const file of files) {
  const parsed = parseFilename(file);
  if (!parsed) {
    console.warn(`Unknown file pattern: ${file}, skipping`);
    continue;
  }
  const { type, className } = parsed;

  const rawEntries: RawEntry[] = JSON.parse(
    fs.readFileSync(path.join(RANKINGS_DIR, file), "utf-8")
  );
  const raw = resolveEntryAliases(rawEntries).entries;
  homonymInput.push({ file: file.replace(/\.json$/, ""), entries: raw });

  for (const entry of raw) {
    // スペース有無の表記ゆれを統一（例: "佐藤 遼平" → "佐藤遼平"）
    const key = entry.athlete_name.replace(/\s+/g, "");
    if (!athleteMap.has(key)) {
      athleteMap.set(key, { clubs: new Set(), appearances: [], allEvents: [], openEvents: [] });
    }
    const data = athleteMap.get(key)!;

    if (entry.club && entry.club !== "-") {
      for (const cn of splitAffiliations(entry.club)) {
        data.clubs.add(cn);
      }
    }

    data.appearances.push({
      type,
      className,
      rank: entry.rank,
      totalPoints: entry.total_points,
      isActive: entry.is_active,
    });

    // イベントスコア収集
    const discipline: "forest" | "sprint" = type.includes("sprint") ? "sprint" : "forest";
    for (const es of entry.event_scores) {
      const { date, eventName } = parseEventName(es.event_name);
      if (date) {
        data.allEvents.push({ date, eventName, points: es.points, discipline });
      }
    }
    // 補正済みポイント用: 無差別クラスの大会得点のみ（種目間で同一スケール）
    const isOpen =
      (type === "age_forest" && (className === "無差別" || className === "女子無差別")) ||
      (type === "age_sprint" && (className === "S_無差別" || className === "S_女子無差別"));
    if (isOpen) {
      for (const es of entry.event_scores) {
        const { date, eventName } = parseEventName(es.event_name);
        data.openEvents.push({ className, discipline, date, eventName, points: es.points });
      }
    }
  }
}

// 同姓同名の候補（別人が同じ氏名で合算されている疑い）を検出し、/admin/cron-status 用に書き出す。
// 自動分離はしない（人が確認して src/data/athlete-aliases.json に登録する）。
{
  const candidates = detectHomonymCandidates(homonymInput);
  const outPath = path.resolve(__dirname, "../src/data/homonym-candidates.json");
  fs.writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), candidates }, null, 2) + "\n");
  if (candidates.length > 0) {
    console.warn(`⚠ 同姓同名の候補 ${candidates.length} 件: ${candidates.map((c) => c.name).join(", ")}（/admin/cron-status 参照）`);
  } else {
    console.log("✓ 同姓同名の候補: 0 件");
  }
}

// 選手ごとのイベント重複排除 + 統計計算用ヘルパー
/** イベント名を正規化（末尾の「大会」を除去して名寄せ） */
function normalizeEventName(name: string): string {
  return name.replace(/大会$/, "").trim();
}

function dedupeEvents(events: ParsedEvent[]): ParsedEvent[] {
  const map = new Map<string, ParsedEvent>();
  for (const e of events) {
    const key = `${e.discipline}:${e.date}:${normalizeEventName(e.eventName)}`;
    const existing = map.get(key);
    if (!existing || e.points > existing.points) {
      map.set(key, e);
    }
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function calcConsistency(events: ParsedEvent[]): number {
  if (events.length < 2) return 0;
  const pts = events.map((e) => e.points);
  const mean = pts.reduce((a, b) => a + b, 0) / pts.length;
  if (mean === 0) return 0;
  const variance = pts.reduce((s, p) => s + (p - mean) ** 2, 0) / pts.length;
  const cv = Math.sqrt(variance) / mean;
  return Math.round(Math.max(0, Math.min(100, (1 - cv / 0.3) * 100)));
}

function calcRecentFormForDiscipline(events: ParsedEvent[]): number {
  if (events.length < 2) return 0;
  const sorted = [...events].sort((a, b) => b.date.localeCompare(a.date));
  const recent = sorted.slice(0, 3);
  const recentAvg = recent.reduce((s, e) => s + e.points, 0) / recent.length;
  const allAvg = sorted.reduce((s, e) => s + e.points, 0) / sorted.length;
  if (allAvg === 0) return 0;
  return Math.round(((recentAvg - allAvg) / allAvg) * 100);
}

function calcRecentForm(events: ParsedEvent[], athleteType: AthleteSummary["type"]): number {
  const forest = events.filter((e) => e.discipline === "forest");
  const sprint = events.filter((e) => e.discipline === "sprint");

  if (athleteType === "forester") {
    return calcRecentFormForDiscipline(forest);
  }
  if (athleteType === "sprinter") {
    return calcRecentFormForDiscipline(sprint);
  }
  // allrounder / unknown: 両方計算して平均（片方しかなければそちらのみ）
  const fForm = calcRecentFormForDiscipline(forest);
  const sForm = calcRecentFormForDiscipline(sprint);
  if (fForm !== 0 && sForm !== 0) return Math.round((fForm + sForm) / 2);
  return fForm || sForm;
}

// 母集団統計を計算（z-score 正規化用: 年齢別無差別カテゴリの totalPoints）
const popForest: number[] = [];
const popSprint: number[] = [];
for (const data of athleteMap.values()) {
  const isFemale = data.appearances.some((r) => r.className === "女子無差別" || r.className === "S_女子無差別");
  const fClass = isFemale ? "女子無差別" : "無差別";
  const sClass = isFemale ? "S_女子無差別" : "S_無差別";
  const fApp = data.appearances.find((r) => r.type === "age_forest" && r.className === fClass);
  const sApp = data.appearances.find((r) => r.type === "age_sprint" && r.className === sClass);
  if (fApp) popForest.push(fApp.totalPoints);
  if (sApp) popSprint.push(sApp.totalPoints);
}
const popMean = (arr: number[]) => arr.reduce((s, v) => s + v, 0) / arr.length;
const popStd = (arr: number[]) => { const m = popMean(arr); return Math.sqrt(arr.reduce((s, v) => s + (v - m) ** 2, 0) / arr.length); };
const popStats = {
  forestMean: popMean(popForest), forestStd: popStd(popForest),
  sprintMean: popMean(popSprint), sprintStd: popStd(popSprint),
};

// 補正済みポイント: JOY と同じ窓の実大会で、水準別のスプリント gap を推定。
// 窓はビルド日ではなく、無差別4クラスの JOY 合計点を最もよく再現する開始日をデータから推定する
// （取得失敗で古い JSON が残っても、そのデータ自身の窓で計算される）。
const adjWindowStart = (() => {
  const openFiles = ["age_forest_無差別", "age_forest_女子無差別", "age_sprint_S_無差別", "age_sprint_S_女子無差別"];
  const entries = openFiles.flatMap((f) => {
    const fp = path.join(RANKINGS_DIR, `${f}.json`);
    if (!fs.existsSync(fp)) return [];
    const raw: RawEntry[] = JSON.parse(fs.readFileSync(fp, "utf-8"));
    return raw.map((e) => ({
      total: e.total_points,
      events: e.event_scores.map((es) => ({ ...parseEventName(es.event_name), points: es.points })),
    }));
  });
  const inferred = inferWindowStart(entries);
  const fallback = oneYearBefore(jstToday());
  if (!inferred || inferred.matchRate < 0.9) {
    console.warn(
      `⚠ adjusted window: JOY 合計点からの推定が不十分（一致率 ${inferred ? (inferred.matchRate * 100).toFixed(1) : "-"}%）。ビルド日基準 ${fallback} を使用`,
    );
    return fallback;
  }
  console.log(`✓ adjusted window: ${inferred.windowStart}〜（JOY 合計点の一致率 ${(inferred.matchRate * 100).toFixed(1)}%・ビルド日基準なら ${fallback}）`);
  return inferred.windowStart;
})();
const adjPools = new Map<string, ReturnType<typeof openPools>>();
for (const [name, data] of athleteMap) adjPools.set(name, openPools(data.appearances, data.openEvents, adjWindowStart));
const pairedInputs: PairedAthleteInput[] = [...adjPools.values()].map((p) => ({
  female: p.female,
  forest: p.forest.map((e) => e.points),
  sprint: p.sprint.map((e) => e.points),
}));
const estimatedModel = estimateSprintGapModel(pairedInputs);
if (!estimatedModel) {
  // 旧方式（母集団平均差の一律補正）へ黙って戻さない。ビルドを止め、本番は前回デプロイのまま残す。
  throw new Error(
    "sprint gap model: 両種目3大会以上の選手、または層ごとの人数が不足し補正量を推定できない。ランキング JSON の取得・内容を確認すること",
  );
}
const sprintGapModel: SprintGapModel = estimatedModel;
console.log(
  `✓ sprint gap model (window ${adjWindowStart}〜, paired ${sprintGapModel.pairedCount}): ` +
    sprintGapModel.nodes.map((n) => `p${Math.round(n.pct * 1000) / 10}%=${n.gap}`).join(" "),
);

// Build AthleteSummary records
const athletes: Record<string, AthleteSummary> = {};
let athleteCount = 0;

for (const [name, data] of athleteMap) {
  const forestCount = data.appearances.filter((r) => r.type.includes("forest")).length;
  const sprintCount = data.appearances.filter((r) => r.type.includes("sprint")).length;
  const bestRank = Math.min(...data.appearances.map((r) => r.rank));

  // ポイント = 年齢別の無差別カテゴリ (Forest + Sprint) の平均
  // 女子選手は「女子無差別」を使用、男子は「無差別」を使用
  const isFemale = data.appearances.some((r) => r.className === "女子無差別" || r.className === "S_女子無差別");
  const openForestClass = isFemale ? "女子無差別" : "無差別";
  const openSprintClass = isFemale ? "S_女子無差別" : "S_無差別";
  const forestPts = data.appearances.find((r) => r.type === "age_forest" && r.className === openForestClass)?.totalPoints;
  const sprintPts = data.appearances.find((r) => r.type === "age_sprint" && r.className === openSprintClass)?.totalPoints;
  let avgTotalPoints: number;
  if (forestPts != null && sprintPts != null) {
    avgTotalPoints = Math.round(((forestPts + sprintPts) / 2) * 10) / 10;
  } else {
    avgTotalPoints = forestPts ?? sprintPts ?? Math.max(...data.appearances.map((r) => r.totalPoints));
  }

  const adj = computeAdjustedPoints(data.appearances, adjPools.get(name)!, sprintGapModel);
  athletes[name] = {
    name,
    clubs: [...data.clubs],
    appearances: data.appearances,
    bestRank,
    avgTotalPoints,
    forestCount,
    sprintCount,
    type: classifyType(data.appearances, popStats),
    forestSprintLean: forestSprintLean(data.appearances, popStats),
    adjustedPoints: adj.adjustedPoints,
    sprintGap: adj.sprintGap,
    openForest: adj.openForest,
    openSprint: adj.openSprint,
    recentForm: 0,
    raceCount: 0,
  };
  athleteCount++;
}

// Build ClubProfile records
// 選手ごとの統計情報をキャッシュ
const athleteStats = new Map<string, {
  events: ParsedEvent[];
  recentForm: number;
  consistency: number;
}>();

for (const [name, data] of athleteMap) {
  const events = dedupeEvents(data.allEvents);
  const athleteType = athletes[name]?.type ?? "unknown";
  athleteStats.set(name, {
    events,
    recentForm: calcRecentForm(events, athleteType),
    consistency: calcConsistency(events),
  });
}

// recentForm / raceCount を athletes に後付け
for (const [name, stats] of athleteStats) {
  if (athletes[name]) {
    athletes[name].recentForm = stats.recentForm;
    athletes[name].raceCount = stats.events.length;
  }
}

const clubMap = new Map<string, {
  members: Map<string, ClubMember>;
  forestCount: number;
  sprintCount: number;
}>();

for (const profile of Object.values(athletes)) {
  for (const club of profile.clubs) {
    if (!clubMap.has(club)) {
      clubMap.set(club, { members: new Map(), forestCount: 0, sprintCount: 0 });
    }
    const c = clubMap.get(club)!;

    if (!c.members.has(profile.name)) {
      const bestApp = profile.appearances.reduce((best, r) =>
        r.rank < best.rank ? r : best
      );
      const stats = athleteStats.get(profile.name);
      c.members.set(profile.name, {
        name: profile.name,
        bestRank: profile.bestRank,
        avgTotalPoints: profile.avgTotalPoints,
        adjustedPoints: profile.adjustedPoints,
        rankingType: bestApp.type,
        className: bestApp.className,
        athleteType: profile.type,
        isActive: (() => {
          // アクティブ = 直近6か月以内にランキング対象イベントへの参加記録がある選手
          const cutoff = new Date();
          cutoff.setMonth(cutoff.getMonth() - 6);
          const cutoffStr = cutoff.toISOString().slice(0, 10);
          const events = athleteStats.get(profile.name)?.events ?? [];
          return events.some((e) => e.date >= cutoffStr);
        })(),
        categoryCount: profile.appearances.length,
        recentForm: stats?.recentForm ?? 0,
        consistency: stats?.consistency ?? 0,
        eventCount: stats?.events.length ?? 0,
      });
    }

    c.forestCount += profile.forestCount;
    c.sprintCount += profile.sprintCount;
  }
}

const clubs: Record<string, ClubProfile> = {};
for (const [name, data] of clubMap) {
  // 補正済みポイント（種目間の水準差を補正）で並べ替え・クラブ平均を算出
  const memberPts = (m: ClubMember) => m.adjustedPoints ?? m.avgTotalPoints;
  const memberList = [...data.members.values()].sort((a, b) => memberPts(b) - memberPts(a));
  const activeCount = memberList.filter((m) => m.isActive).length;
  const avgPoints =
    memberList.length > 0 ? memberList.reduce((s, m) => s + memberPts(m), 0) / memberList.length : 0;

  clubs[name] = {
    name,
    memberCount: memberList.length,
    activeCount,
    avgPoints: Math.round(avgPoints * 10) / 10,
    members: memberList,
    forestCount: data.forestCount,
    sprintCount: data.sprintCount,
  };
}

// ---- クラブ統計の前月比・前年比算出 ----
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SECRET_KEY;

if (supabaseUrl && supabaseKey) {
  try {
    const now = new Date();
    const { currentMonth, prevMonth, prevYear, momFloor } = jstMonthKeys(now);

    // 現月スナップショットを保存
    const snapshot: Record<string, { m: number; a: number; p: number }> = {};
    for (const [name, club] of Object.entries(clubs)) {
      snapshot[name] = { m: club.memberCount, a: club.activeCount, p: club.avgPoints };
    }
    const headers = {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates",
    };
    // 月の最初のビルドの値だけを残す（ignore-duplicates）。上書きすると「前月」が前回ビルドの値になり前月比が ±0 になる
    const clubSnapRes = await fetch(`${supabaseUrl}/rest/v1/club_stats_snapshot?on_conflict=month`, {
      method: "POST",
      headers: { ...headers, Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify({ month: currentMonth, stats: snapshot }),
    });
    if (!clubSnapRes.ok) {
      console.warn(`⚠ club_stats_snapshot upsert failed: HTTP ${clubSnapRes.status} (1 row)`);
    }

    // 前月・前年のスナップショットを取得
    const fetchSnapshot = async (month: string) => {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/club_stats_snapshot?month=eq.${month}&select=stats`,
        { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } },
      );
      if (!res.ok) {
        console.warn(`⚠ club_stats_snapshot fetch failed: month=${month} HTTP ${res.status}`);
        return null;
      }
      const rows = await res.json() as { stats: Record<string, { m: number; a: number; p: number }> }[];
      return rows[0]?.stats ?? null;
    };
    // 前月の行が無いとき（削除・ビルドが無かった月）は、前月以前でいちばん新しい月と比べる。
    // ただし当月の 3 か月前（momFloor）より古い月とは比べない（前年同月を「12月」と誤読させない）
    const fetchLatestUpTo = async (month: string) => {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/club_stats_snapshot?month=lte.${month}&month=gte.${momFloor}&select=month,stats&order=month.desc&limit=1`,
        { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } },
      );
      if (!res.ok) {
        console.warn(`⚠ club_stats_snapshot fetch failed: month<=${month} HTTP ${res.status}`);
        return null;
      }
      const rows = await res.json() as { month: string; stats: Record<string, { m: number; a: number; p: number }> }[];
      return rows[0] ?? null;
    };
    const [prevMonthRow, prevYearStats] = await Promise.all([
      fetchLatestUpTo(prevMonth),
      fetchSnapshot(prevYear),
    ]);
    const prevMonthStats = prevMonthRow?.stats ?? null;
    const momFrom = prevMonthRow && prevMonthRow.month !== prevMonth ? prevMonthRow.month : undefined;

    // delta算出
    for (const [name, club] of Object.entries(clubs)) {
      const pm = prevMonthStats?.[name];
      const py = prevYearStats?.[name];
      club.delta = {
        memberCount: {
          mom: pm ? club.memberCount - pm.m : null,
          yoy: py ? club.memberCount - py.m : null,
          ...(pm && momFrom ? { momFrom } : {}),
        },
        activeCount: {
          mom: pm ? club.activeCount - pm.a : null,
          yoy: py ? club.activeCount - py.a : null,
          ...(pm && momFrom ? { momFrom } : {}),
        },
        avgPoints: {
          mom: pm ? Math.round((club.avgPoints - pm.p) * 10) / 10 : null,
          yoy: py ? Math.round((club.avgPoints - py.p) * 10) / 10 : null,
          ...(pm && momFrom ? { momFrom } : {}),
        },
      };
    }
    console.log(`✓ club deltas: mom=${prevMonthStats ? (momFrom ? `yes (from ${momFrom})` : "yes") : "no data"}, yoy=${prevYearStats ? "yes" : "no data"}`);
  } catch (e) {
    console.warn("Club snapshot/delta failed:", e);
  }
} else {
  console.warn("⚠ Supabase not configured, skipping club deltas");
}

// ---- ランキング順位・ポイントの前月比・前年比算出（全クラス対象） ----

if (supabaseUrl && supabaseKey) {
  try {
    const now = new Date();
    const { currentMonth, prevMonth, prevYear, momFloor } = jstMonthKeys(now);
    // 週キー = その週の月曜日（YYYY-MM-DD・曖昧さなく整列可能）。先週比(wow)用。
    const mondayOf = (d: Date): string => {
      // ビルド環境は UTC。JST の日付で週を決める
      const j = new Date(d.getTime() + JST_OFFSET_MS);
      const x = new Date(Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate()));
      const dow = (x.getUTCDay() + 6) % 7; // 月曜=0
      x.setUTCDate(x.getUTCDate() - dow);
      return x.toISOString().slice(0, 10);
    };
    const currentWeek = mondayOf(now);
    const prevWeek = mondayOf(new Date(now.getTime() - 7 * 86400000));
    const sbHeaders = {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates",
    };

    // 前月・前年のスナップショットを月ごとに1リクエストで取得し、file_key で引けるようにする
    const fetchMonthSnapshots = async (
      month: string,
    ): Promise<Map<string, Record<string, { r: number; p: number }>> | null> => {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/ranking_snapshot?month=eq.${month}&select=file_key,stats`,
        { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } },
      );
      if (!res.ok) {
        console.warn(`⚠ ranking_snapshot fetch failed: month=${month} HTTP ${res.status}`);
        return null;
      }
      const rows = await res.json() as { file_key: string; stats: Record<string, { r: number; p: number }> }[];
      // 取得件数を必ずログに出す（無言全滅の防止）
      console.log(`✓ ranking_snapshot ${month}: ${rows.length} rows`);
      return new Map(rows.map((r) => [r.file_key, r.stats]));
    };
    // 先週の週次スナップショット（無ければ wow 無し＝mom にフォールバック。蓄積は約1〜2週）
    const fetchWeekSnapshots = async (
      week: string,
    ): Promise<Map<string, Record<string, { r: number; p: number }>> | null> => {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/ranking_snapshot_weekly?week=eq.${week}&select=file_key,stats`,
        { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } },
      );
      if (!res.ok) {
        console.warn(`⚠ ranking_snapshot_weekly fetch failed: week=${week} HTTP ${res.status}`);
        return null;
      }
      const rows = await res.json() as { file_key: string; stats: Record<string, { r: number; p: number }> }[];
      console.log(`✓ ranking_snapshot_weekly ${week}: ${rows.length} rows`);
      return new Map(rows.map((r) => [r.file_key, r.stats]));
    };
    // 前月の行が無いとき（削除・ビルドが無かった月）は、前月以前で 3 か月前（momFloor）までの最新の月と比べる
    const findMomMonth = async (): Promise<string | null> => {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/ranking_snapshot?month=lte.${prevMonth}&month=gte.${momFloor}&select=month&order=month.desc&limit=1`,
        { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } },
      );
      if (!res.ok) {
        // 探せないときは従来どおり前月の行を直接読む（問い合わせ 1 本の失敗で前月比を全部消さない）
        console.warn(`⚠ ranking_snapshot month lookup failed: HTTP ${res.status}（${prevMonth} を直接読む）`);
        return prevMonth;
      }
      const rows = await res.json() as { month: string }[];
      return rows[0]?.month ?? null;
    };
    const momMonth = await findMomMonth();
    const momFrom = momMonth && momMonth !== prevMonth ? momMonth : undefined;
    if (momFrom) console.log(`✓ ranking mom: ${prevMonth} の行が無いため ${momFrom} と比較`);
    const [pmMonthMap, pyMonthMap, pwWeekMap] = await Promise.all([
      momMonth ? fetchMonthSnapshots(momMonth) : Promise.resolve(null),
      fetchMonthSnapshots(prevYear),
      fetchWeekSnapshots(prevWeek),
    ]);

    // 存在する全ランキングファイルを対象に (a) 月次/週次スナップショット行構築 (b) delta 付与
    const snapshotRows: { month: string; file_key: string; stats: Record<string, { r: number; p: number }> }[] = [];
    const weeklyRows: { week: string; file_key: string; stats: Record<string, { r: number; p: number }> }[] = [];
    // トップ「急上昇」用の候補。先週比(wow)を優先し、蓄積前は前月比(mom)にフォールバック。
    type MoverCand = { name: string; key: string; club: string; type: string; className: string; rank: number; mom: number | null; wow: number | null; pointsMom: number; pointsWow: number };
    const moverCandidates: MoverCand[] = [];
    for (const fileName of files) {
      const parsed = parseFilename(fileName);
      if (!parsed) continue;
      const filePath = path.join(RANKINGS_DIR, fileName);
      const rawEntries: RawEntry[] = JSON.parse(fs.readFileSync(filePath, "utf-8"));
      const entries = resolveEntryAliases(rawEntries).entries;
      const fileKey = fileName.replace(".json", "");

      // 同姓同名ガード: 同一ファイル内に同じ athlete_name が2件以上ある名前は
      // スナップショット格納・delta 付与の両方からスキップ（後勝ち上書きによる捏造 delta の根絶）
      const nameCounts = new Map<string, number>();
      for (const e of entries) {
        nameCounts.set(e.athlete_name, (nameCounts.get(e.athlete_name) ?? 0) + 1);
      }
      const dupNames = new Set([...nameCounts].filter(([, c]) => c >= 2).map(([n]) => n));

      // スナップショット保存: { "選手名": { r: rank, p: total_points } }
      const snap: Record<string, { r: number; p: number }> = {};
      for (const e of entries) {
        if (dupNames.has(e.athlete_name)) continue;
        snap[e.athlete_name] = { r: e.rank, p: e.total_points };
      }
      snapshotRows.push({ month: currentMonth, file_key: fileKey, stats: snap });
      weeklyRows.push({ week: currentWeek, file_key: fileKey, stats: snap });

      // delta 付与（前月・前年・先週はメモリ上のマップから file_key 引き）
      const pmSnap = pmMonthMap?.get(fileKey) ?? null;
      const pySnap = pyMonthMap?.get(fileKey) ?? null;
      const pwSnap = pwWeekMap?.get(fileKey) ?? null;
      let deltaCount = 0;
      for (const e of entries) {
        // 過去ビルドが書き込んだ stale な delta（同姓同名の捏造値を含む）を一旦除去してから再計算
        delete (e as any).rank_delta;
        delete (e as any).points_delta;
        if (dupNames.has(e.athlete_name)) continue;
        const pm = pmSnap?.[e.athlete_name];
        const py = pySnap?.[e.athlete_name];
        const pw = pwSnap?.[e.athlete_name];
        if (pm || py || pw) {
          const momR = pm ? pm.r - e.rank : null; // 前月より順位が上がった→正の値
          const wowR = pw ? pw.r - e.rank : null; // 先週より上がった→正の値
          (e as any).rank_delta = {
            mom: momR,
            yoy: py ? py.r - e.rank : null,
            wow: wowR,
            ...(pm && momFrom ? { momFrom } : {}),
          };
          const momP = pm ? Math.round((e.total_points - pm.p) * 10) / 10 : null;
          const wowP = pw ? Math.round((e.total_points - pw.p) * 10) / 10 : null;
          (e as any).points_delta = {
            mom: momP,
            yoy: py ? Math.round((e.total_points - py.p) * 10) / 10 : null,
            wow: wowP,
            ...(pm && momFrom ? { momFrom } : {}),
          };
          deltaCount++;
          // 順位が上がった現役選手を movers 候補へ。無差別/Open の包括カテゴリは母集団が巨大で
          // 順位ジャンプが大きく意味が薄いため除外（専門クラスの上昇が「急上昇」として妥当）。
          if (e.is_active && !/無差別|open/i.test(parsed.className) && ((wowR != null && wowR > 0) || (momR != null && momR > 0))) {
            moverCandidates.push({
              name: e.athlete_name,
              key: e.athlete_name.replace(/\s+/g, ""),
              club: e.club,
              type: parsed.type,
              className: parsed.className,
              rank: e.rank,
              mom: momR,
              wow: wowR,
              pointsMom: momP ?? 0,
              pointsWow: wowP ?? 0,
            });
          }
        }
      }
      writeRankingFileAtomic(filePath, entries);
      if (deltaCount > 0) console.log(`✓ ranking deltas: ${fileKey} (${deltaCount} athletes)`);
    }

    // スナップショット書き込み: 20行ずつ分割バルク POST。月の最初のビルドの値だけを残す（ignore-duplicates）
    const SNAPSHOT_BATCH_SIZE = 20;
    let upsertFailures = 0;
    for (let i = 0; i < snapshotRows.length; i += SNAPSHOT_BATCH_SIZE) {
      const batch = snapshotRows.slice(i, i + SNAPSHOT_BATCH_SIZE);
      const res = await fetch(`${supabaseUrl}/rest/v1/ranking_snapshot?on_conflict=month,file_key`, {
        method: "POST",
        headers: { ...sbHeaders, Prefer: "resolution=ignore-duplicates" },
        body: JSON.stringify(batch),
      });
      if (!res.ok) {
        upsertFailures++;
        console.warn(`⚠ ranking_snapshot upsert failed: HTTP ${res.status} (${batch.length} rows, offset ${i})`);
      }
    }
    if (upsertFailures === 0) {
      console.log(`✓ ranking_snapshot: ${snapshotRows.length} files written (first build of month only) for ${currentMonth}`);
    }

    // 週次スナップショット upsert（先週比の材料。蓄積は約1〜2週）
    let weeklyFailures = 0;
    for (let i = 0; i < weeklyRows.length; i += SNAPSHOT_BATCH_SIZE) {
      const batch = weeklyRows.slice(i, i + SNAPSHOT_BATCH_SIZE);
      const res = await fetch(`${supabaseUrl}/rest/v1/ranking_snapshot_weekly?on_conflict=week,file_key`, {
        method: "POST",
        headers: sbHeaders,
        body: JSON.stringify(batch),
      });
      if (!res.ok) {
        weeklyFailures++;
        console.warn(`⚠ ranking_snapshot_weekly upsert failed: HTTP ${res.status} (${batch.length} rows, offset ${i})`);
      }
    }
    if (weeklyFailures === 0) {
      console.log(`✓ ranking_snapshot_weekly: ${weeklyRows.length} files upserted for ${currentWeek}`);
    }

    // movers.json（トップ「急上昇」）: 先週比(wow)が蓄積済みなら wow、無ければ前月比(mom)。
    // 選手ごとに1件へ集約 → 上位を書き出す。イベント非依存でオフシーズンも出る恒常セクション。
    const useWow = (pwWeekMap?.size ?? 0) > 0;
    const basis: "wow" | "mom" = useWow ? "wow" : "mom";
    const val = (c: MoverCand) => (useWow ? c.wow : c.mom);
    const pval = (c: MoverCand) => (useWow ? c.pointsWow : c.pointsMom);
    const byKey = new Map<string, MoverCand>();
    for (const c of moverCandidates) {
      const v = val(c);
      if (v == null || v <= 0) continue;
      const cur = byKey.get(c.key);
      if (!cur || v > (val(cur) ?? 0) || (v === val(cur) && pval(c) > pval(cur))) byKey.set(c.key, c);
    }
    const moverItems = [...byKey.values()]
      .sort((a, b) => (val(b) ?? 0) - (val(a) ?? 0) || pval(b) - pval(a) || a.rank - b.rank)
      .slice(0, 8)
      .map((c) => ({
        name: c.name,
        key: c.key,
        club: c.club,
        type: c.type,
        className: c.className,
        rank: c.rank,
        delta: val(c) ?? 0,
        pointsDelta: pval(c),
      }));
    if (moverItems.length > 0) {
      fs.writeFileSync(
        path.resolve(__dirname, "../src/data/movers.json"),
        JSON.stringify({ generatedAtJst: jstNowLabel() + " JST", basis, ...(basis === "mom" && momFrom ? { momFrom } : {}), items: moverItems }, null, 2) + "\n",
      );
      console.log(`✓ movers.json: ${moverItems.length} items (basis=${basis})`);
    } else {
      console.warn("⚠ movers.json: 0 items（前週/前月スナップショット不在? 既存 seed を保持）");
    }
  } catch (e) {
    console.warn("Ranking snapshot/delta failed:", e);
  }
} else {
  console.warn("⚠ Supabase not configured, skipping ranking deltas");
}

// ---- weekend-points.json 生成（トップページ上「ポイント上昇度」用） ----
// athleteMap から純関数の入力を構築し、直近土日祝クラスタの自己平均超え delta を算出。
{
  const wpInput = [...athleteMap].map(([key, d]) => ({
    key,
    club: [...d.clubs][0] ?? "",
    events: dedupeEvents(d.allEvents).map((e) => ({
      date: e.date,
      eventName: e.eventName,
      points: e.points,
      discipline: e.discipline,
    })),
  }));
  const wp = computeWeekendPoints(wpInput, jstToday());
  fs.writeFileSync(
    path.resolve(__dirname, "../src/data/weekend-points.json"),
    JSON.stringify(
      { generatedAtJst: jstNowLabel() + " JST", targetDates: wp.targetDates, items: wp.items },
      null,
      2,
    ) + "\n",
  );
  console.log(`✓ weekend-points.json: ${wp.items.length} items (target ${wp.targetDates.join(",")})`);
  if (wp.items.length === 0) {
    console.warn("⚠ weekend-points.json: 0 items (直近の土日祝にランキング対象大会データ無し? 窓/鮮度を確認)");
  }
}

// Write output
// adjustment = 補正済みポイントの窓と gap 節点。選手ページは各選手の sprintGap と windowStart で
// 上位3大会を再現する（computeAdjustedTop3 を共有）。
const athleteIndex = {
  athletes,
  adjustment: {
    windowStart: adjWindowStart,
    nodes: sprintGapModel.nodes,
    pairedCount: sprintGapModel.pairedCount,
  },
  generatedAt: new Date().toISOString(),
};
const clubIndex = { clubs, generatedAt: new Date().toISOString() };

const athleteJson = JSON.stringify(athleteIndex);
const clubJson = JSON.stringify(clubIndex);

fs.writeFileSync(path.join(OUTPUT_DIR, "athlete-index.json"), athleteJson);
fs.writeFileSync(path.join(OUTPUT_DIR, "club-stats.json"), clubJson);

console.log(`✓ athlete-index.json: ${athleteCount} athletes (${(athleteJson.length / 1024).toFixed(0)} KB)`);
console.log(`✓ club-stats.json: ${clubMap.size} clubs (${(clubJson.length / 1024).toFixed(0)} KB)`);

// ---- race_type バックフィル（JOY ランキングの種目を正として lc_performances を補正） ----
// lc_performances.race_type はイベント名キーワード由来で誤判定があるため、ビルド毎に
// JOY ランキングの種目で自己修復する。完全隔離（例外でビルドを止めない）。
async function backfillRaceTypeFromJoy(): Promise<void> {
  if (!supabaseUrl || !supabaseKey) {
    console.warn("⚠ race_type backfill: Supabase 未設定のためスキップ");
    return;
  }
  const sbHeaders = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    "Content-Type": "application/json",
  };

  // 1) JOY 種目マップ: date → { forest: 正規化名 Set, sprint: 正規化名 Set }
  const normKey = (name: string) => normalizeEventName(name).replace(/\s+/g, "");
  const joyByDate = new Map<string, { forest: Set<string>; sprint: Set<string> }>();
  for (const data of athleteMap.values()) {
    for (const e of dedupeEvents(data.allEvents)) {
      if (!e.date) continue;
      let byDate = joyByDate.get(e.date);
      if (!byDate) {
        byDate = { forest: new Set<string>(), sprint: new Set<string>() };
        joyByDate.set(e.date, byDate);
      }
      byDate[e.discipline].add(normKey(e.eventName));
    }
  }

  // 2) 現 lc 大会一覧（distinct）を RPC で取得
  const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/lc_distinct_events`, {
    method: "POST",
    headers: sbHeaders,
    body: JSON.stringify({}),
  });
  if (!rpcRes.ok) {
    console.warn(`⚠ race_type backfill: lc_distinct_events RPC 失敗 HTTP ${rpcRes.status} → スキップ`);
    return;
  }
  const lcEvents = (await rpcRes.json()) as { event_date: string; event_name: string; race_type: string }[];

  // 3) 各 lc 大会の desired 種目を判定
  const changes: { date: string; name: string; from: string; to: string }[] = [];
  for (const lc of lcEvents) {
    const byDate = joyByDate.get(lc.event_date);
    if (!byDate) continue; // JOY に当日データ無し → キーワード判定を尊重
    const hasF = byDate.forest.size > 0;
    const hasS = byDate.sprint.size > 0;

    let desired: "forest" | "sprint" | null = null;
    if (hasF && !hasS) desired = "forest";
    else if (hasS && !hasF) desired = "sprint";
    else if (hasF && hasS) {
      // 両種目あり → 名前で曖昧一致した方を採用
      const lcKey = normKey(lc.event_name);
      const matchF = [...byDate.forest].some((n) => eventFuzzyMatch(lcKey, n));
      const matchS = [...byDate.sprint].some((n) => eventFuzzyMatch(lcKey, n));
      if (matchF && !matchS) desired = "forest";
      else if (matchS && !matchF) desired = "sprint";
      // 両方マッチ or 不一致 → skip（曖昧すぎる）
    }
    if (!desired) continue;
    if (desired !== lc.race_type) {
      changes.push({ date: lc.event_date, name: lc.event_name, from: lc.race_type, to: desired });
    }
  }

  if (changes.length === 0) {
    console.log("✓ race_type backfill: 変更対象なし（lc と JOY 種目が一致）");
    return;
  }

  // 4) 暴走ガード: 80 件超は適用せず警告して終了（DB 非変更）
  if (changes.length > 80) {
    console.warn(`⚠ race_type backfill: 変更対象 ${changes.length} 件 (>80) のため適用中止（DB 非変更）`);
    return;
  }

  // 5) 適用（大会単位で PATCH）。lc_leg_splits にも同じ訂正を反映する
  //    （per-leg 行の race_type も isSprint キーワード由来のため同じ誤分類を持つ）。
  let applied = 0;
  for (const c of changes) {
    const url =
      `${supabaseUrl}/rest/v1/lc_performances` +
      `?event_date=eq.${c.date}&event_name=eq.${encodeURIComponent(c.name)}`;
    const res = await fetch(url, {
      method: "PATCH",
      headers: { ...sbHeaders, Prefer: "return=minimal" },
      body: JSON.stringify({ race_type: c.to }),
    });
    if (res.ok) {
      applied++;
      console.log(`✓ race_type: ${c.date} ${c.name} ${c.from}→${c.to}`);
    } else {
      console.warn(`⚠ race_type PATCH 失敗 HTTP ${res.status}: ${c.date} ${c.name}`);
    }

    const legUrl =
      `${supabaseUrl}/rest/v1/lc_leg_splits` +
      `?event_date=eq.${c.date}&event_name=eq.${encodeURIComponent(c.name)}`;
    const legRes = await fetch(legUrl, {
      method: "PATCH",
      headers: { ...sbHeaders, Prefer: "return=minimal" },
      body: JSON.stringify({ race_type: c.to }),
    });
    if (!legRes.ok) {
      console.warn(`⚠ race_type PATCH(lc_leg_splits) 失敗 HTTP ${legRes.status}: ${c.date} ${c.name}`);
    }
  }
  console.log(`✓ race_type backfill: ${applied}/${changes.length} 件適用`);
}

try {
  await backfillRaceTypeFromJoy();
} catch (e) {
  console.warn("⚠ race_type backfill 例外（ビルドは継続）:", (e as Error).message);
}

// ---- クロスレース縦断 Stage 1（同水準巡航速度帯のミス残差） ----
// backfillRaceTypeFromJoy の後に実行（補正済み race_type で集計するため）。
// 失敗/env 欠如時は既存の cross-race.json を保持（無ければ空スケルトン）してビルド継続。
async function buildCrossRaceStep(homonymKeys: Set<string> | null): Promise<void> {
  const outPath = path.join(OUTPUT_DIR, "cross-race.json");
  const keepOrSkeleton = (why: string) => {
    console.warn(`⚠ cross-race: ${why}（${fs.existsSync(outPath) ? "既存ファイル保持" : "空スケルトン生成"}）`);
    if (!fs.existsSync(outPath)) {
      fs.writeFileSync(outPath, JSON.stringify(buildCrossRaceIndex([])));
    }
  };
  if (!supabaseUrl || !supabaseKey) {
    keepOrSkeleton("Supabase 未設定のためスキップ");
    return;
  }

  const rows: LcRaceRow[] = [];
  // PostgREST は max-rows（既定 1000）で 1 リクエストの返却行数をキャップし、Range をそれ以上に
  // 広げても黙って切り詰める。「返却 < 要求」での終了判定はキャップ到達を末尾と誤認する
  // （2026-07-06 本番で 25k 行中 1,000 行しか読めず artifact が 50 選手に縮んだ実障害）
  // → 終了判定は「空ページ」のみとし、前進幅は実返却行数にする（キャップ値に依存しない）。
  const PAGE = 10000;
  const MAX_REQUESTS = 200; // 異常時の無限ループ防止（200万行相当・十分な上限）
  let from = 0;
  for (let i = 0; i < MAX_REQUESTS; i++) {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/lc_performances` +
        `?select=athlete_name,event_date,event_name,cruising_speed,miss_rate,race_type` +
        `&order=athlete_name.asc,event_date.asc,event_name.asc`,
      {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          Range: `${from}-${from + PAGE - 1}`,
        },
      },
    );
    if (!res.ok) {
      keepOrSkeleton(`lc_performances 取得失敗 HTTP ${res.status}`);
      return;
    }
    const page = (await res.json()) as {
      athlete_name: string;
      event_date: string;
      event_name: string;
      cruising_speed: number | string | null;
      miss_rate: number | string | null;
      race_type: string | null;
    }[];
    if (page.length === 0) break;
    for (const r of page) {
      if (r.race_type !== "forest" && r.race_type !== "sprint") continue;
      const speed = Number(r.cruising_speed);
      const miss = Number(r.miss_rate);
      if (!Number.isFinite(speed) || !Number.isFinite(miss)) continue;
      rows.push({
        name: r.athlete_name,
        date: r.event_date,
        event: r.event_name,
        speed,
        miss,
        type: r.race_type,
      });
    }
    from += page.length;
  }

  // 全件取得の健全性ガード: キャップ1枚分などの明らかな不足時は不完全な artifact で上書きしない
  if (rows.length < 5000) {
    keepOrSkeleton(`取得行数が異常に少ない (${rows.length} 行) — 不完全データでの上書きを回避`);
    return;
  }

  // 同姓同名（物理的重複を検出した名前）は leg-fingerprint ステップと同一基準で集計から除外
  const filtered = homonymKeys ? rows.filter((r) => !homonymKeys.has(r.name.replace(/\s+/g, ""))) : rows;
  if (homonymKeys && filtered.length < rows.length) {
    console.log(`  cross-race: 同姓同名 ${rows.length - filtered.length} 行を除外`);
  }

  const index = { ...buildCrossRaceIndex(filtered), generatedAt: new Date().toISOString() };
  const json = JSON.stringify(index);
  fs.writeFileSync(outPath, json);
  console.log(
    `✓ cross-race.json: F=${index.disciplines.forest?.athletes ?? 0} / S=${index.disciplines.sprint?.athletes ?? 0} 選手・` +
      `入力 ${rows.length} 行 (${(json.length / 1024).toFixed(0)} KB)`,
  );
}
// ---- Stage 2b: ミスの傾向（クロスレース指紋）＋トレンド重み ----
// lc_leg_splits（per-leg relay 値）から選手ごとの指紋 artifact を生成する。
// 転送削減のため2本の pruned select（tracked 行=統計用 / untracked 行=パック companion 用）。
async function buildLegFingerprintStep(): Promise<Set<string> | null> {
  const outPath = path.join(OUTPUT_DIR, "leg-fingerprint.json");
  const keepOrSkeleton = (why: string) => {
    console.warn(`⚠ leg-fingerprint: ${why}（${fs.existsSync(outPath) ? "既存ファイル保持" : "空スケルトン生成"}）`);
    if (!fs.existsSync(outPath)) {
      fs.writeFileSync(outPath, JSON.stringify(buildLegFingerprintIndex([], [])));
    }
  };
  if (!supabaseUrl || !supabaseKey) {
    keepOrSkeleton("Supabase 未設定のためスキップ");
    return null;
  }

  // id カーソル（keyset）で全行取得。空ページのみ終了・カーソル=実返却の最終 id（PostgREST max-rows キャップ耐性）。
  // 旧方式の Range（OFFSET）は行数増で後半ページが深い OFFSET になり statement timeout（57014）で落ちた
  // （2026-09-30 本番ビルド・range=47000-）。並びは呼び出し側で sortLegRowsCanonical により従来と同じ順に揃える。
  const pageAll = async <T extends { id: number }>(pathAndQuery: string): Promise<T[] | null> => {
    const rows: T[] = [];
    const PAGE = 10000;
    const MAX_REQUESTS = 300;
    const RETRY_DELAYS_MS = [1000, 3000] as const;
    const warnFailure = (status: number | "fetch-error", cursor: number, body: string) => {
      console.warn(
        `⚠ pageAll 失敗: status=${status} cursor=id>${cursor} rows=${rows.length} body=${JSON.stringify(body.slice(0, 200))}`,
      );
    };
    const fetchPage = async (cursor: number): Promise<T[] | null> => {
      for (let attempt = 0; attempt < 3; attempt++) {
        let res: Response;
        try {
          res = await fetch(
            `${supabaseUrl}/rest/v1/${pathAndQuery}&id=gt.${cursor}&order=id.asc&limit=${PAGE}`,
            { headers: { apikey: supabaseKey!, Authorization: `Bearer ${supabaseKey}` } },
          );
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          if (attempt < RETRY_DELAYS_MS.length) {
            await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
            continue;
          }
          warnFailure("fetch-error", cursor, message);
          return null;
        }

        if (res.ok) return (await res.json()) as T[];

        let body: string;
        try {
          body = await res.text();
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          body = `レスポンスボディ取得失敗: ${message}`;
        }
        const retryable = res.status === 429 || res.status >= 500;
        if (retryable && attempt < RETRY_DELAYS_MS.length) {
          await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
          continue;
        }
        warnFailure(res.status, cursor, body);
        return null;
      }
      return null;
    };

    let cursor = 0;
    for (let i = 0; i < MAX_REQUESTS; i++) {
      const page = await fetchPage(cursor);
      if (!page) return null;
      if (page.length === 0) return rows;
      rows.push(...page);
      cursor = page[page.length - 1].id;
    }
    console.warn(`⚠ pageAll: ${MAX_REQUESTS} リクエストで打ち切り（rows=${rows.length}）— 不完全データとして扱う`);
    return null;
  };

  const trackedRaw = await pageAll<TrackedLegRow & { id: number }>(
    "lc_leg_splits?tracked=is.true&select=id,runner_key,event_date,event_name,class_name,club,race_type,rank,speed,start_time,lap_sec,leg_loss_sec,leg_speed,elapsed_sec,lc_event_id,lc_class_id,runner_index"
  );
  if (!trackedRaw) {
    keepOrSkeleton("tracked 行の取得失敗");
    return null;
  }
  const tracked = sortLegRowsCanonical(trackedRaw);
  // cross-race の除外キーは tracked だけで算出できるため、以降の artifact 生成処理から分離する
  const homonymKeys = detectHomonymKeys(tracked);

  let companionsRaw: (CompanionRow & { id: number })[] | null;
  try {
    companionsRaw = await pageAll<CompanionRow & { id: number }>(
      "lc_leg_splits?tracked=is.false&select=id,lc_event_id,lc_class_id,runner_index,start_time,elapsed_sec,rank,leg_loss_sec"
    );
  } catch (e) {
    keepOrSkeleton(`companion 行の取得例外: ${(e as Error).message}`);
    return homonymKeys;
  }
  if (!companionsRaw) {
    keepOrSkeleton("companion 行の取得失敗");
    return homonymKeys;
  }
  const companions = sortLegRowsCanonical(companionsRaw);
  // 健全性ガード: 明らかな不足（キャップ1枚分等）で良品を上書きしない
  if (tracked.length < 40000) {
    keepOrSkeleton(`tracked 行数が異常に少ない (${tracked.length}) — 不完全データでの上書きを回避`);
    return homonymKeys;
  }
  // ここから先（集計・検証・書き出し）の失敗は DB の一時障害ではなく実装かディスクの問題 → ビルドを落とす
  publishLegFingerprint(tracked, companions, outPath);
  return homonymKeys;
}

/**
 * 集計と明細を作り、一致と出所を検証してから公開する（docs/plans/2026-09-30_miss-trend-drilldown.md）。
 * 検証は書き出しより前なので、食い違った組は一切ディスクに出ない。明細を先に・集計（gen 付き）を最後に書くため、
 * 途中で失敗しても集計は git の旧版（gen なし）のまま＝UI は明細を出さない。失敗はすべてビルド失敗
 * （本番は前回成功デプロイのまま）。
 */
function publishLegFingerprint(tracked: TrackedLegRow[], companions: CompanionRow[], outPath: string): void {
  try {
    // 期間比較の境界＝ビルド時点の12ヶ月前（"recent" = event_date ≥ これ）
    const cut = new Date();
    cut.setFullYear(cut.getFullYear() - 1);
    const periodCutoff = cut.toISOString().slice(0, 10);
    const artifacts = buildLegFingerprintArtifacts(tracked, companions, { periodCutoff });
    verifyFingerprintDetails(artifacts.index, artifacts.details);
    verifyDetailsAgainstSource(artifacts.details, tracked, companions);
    const generatedAt = new Date().toISOString();
    const gen = fingerprintGen(generatedAt);
    const shardStats = writeLegFpShards(OUTPUT_DIR, gen, artifacts.details);
    const index = { ...artifacts.index, generatedAt, gen };
    const json = JSON.stringify(index);
    writeFileAtomic(outPath, json);
    console.log(
      `✓ leg-fingerprint.json: 選手 ${Object.keys(index.athletes).length}・同姓同名除外 ${index.homonymExcluded ?? 0} 名・` +
        `入力 tracked=${tracked.length}/companion=${companions.length} 行 (${(json.length / 1024).toFixed(0)} KB)`
    );
    console.log(
      `✓ leg-fp/${gen}: ${shardStats.files} ファイル・計 ${(shardStats.totalBytes / 1024).toFixed(0)} KB・` +
        `最大 ${(shardStats.maxBytes / 1024).toFixed(0)} KB (${shardStats.maxKey})`
    );
  } catch (e) {
    if (e instanceof FingerprintInvariantError) throw e;
    throw new LegFpPublishError((e as Error).message, { cause: e });
  }
}

let homonymKeys: Set<string> | null = null;
try {
  homonymKeys = await buildLegFingerprintStep();
} catch (e) {
  // 明細の食い違い・DB 取得後の生成/書き出し失敗はビルドを落とす（本番は前回成功デプロイのまま）
  if (e instanceof FingerprintInvariantError || e instanceof LegFpPublishError) throw e;
  console.warn("⚠ leg-fingerprint 生成例外（ビルドは継続）:", (e as Error).message);
}
try {
  await buildCrossRaceStep(homonymKeys);
} catch (e) {
  console.warn("⚠ cross-race 生成例外（ビルドは継続）:", (e as Error).message);
}

} // end main()
main().catch((e) => { console.error(e); process.exit(1); });
