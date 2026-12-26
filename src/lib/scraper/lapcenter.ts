import * as cheerio from "cheerio";
import { liveLcEventId, LC_REUPLOADED_TARGET_IDS } from "../lapcenter-reupload";
import { fetch as lcFetch, Agent } from "undici";
import { parseRelayTeams, parseSplitListDetailed } from "./lapcenter-detail";

export type { LapCenterRunnerDetail } from "./lapcenter-detail";

// mulka2.com は 2026-06 の証明書更新でチェーンが不完全になり、Node(undici)の厳格TLS検証では
// "unable to get local issuer certificate"（中間CA: Let's Encrypt YR2）で失敗する。
// curl/ブラウザは AIA でチェーンを補完するため成功するが、undici は AIA 非対応。
// mulka2 への接続に限り証明書検証を緩めて取得する。公開成績データの取得のみで認証情報は
// 送らないため影響は限定的（mulka2 がチェーンを直せば元の検証に戻してよい）。
const mulka2Dispatcher = new Agent({ connect: { rejectUnauthorized: false } });

export interface LapCenterEvent {
  eventId: number;
  name: string;
  date: string;
}

export interface LapCenterClass {
  classId: number;
  className: string;
  distance: string;
}

export interface LapCenterRunnerStat {
  name: string;
  club: string;
  rank: number;
  result: string;
  speed: number;    // 巡航速度 (%)
  missRate: number;  // ミス率 (%)
}

const BASE_URL = "https://mulka2.com/lapcenter";
const DELAY_MS = 300;
const MAX_RELAY_CLASSES = 12;

// leg-fingerprint.ts の RELAY_RE と同じ語彙。分析除外と所属補完の判定を揃える。
export const RELAY_RE = /リレー|relay|ペア|チーム|farsta|motala|one.?man|ワンマン|モタラ|ファルスタ|バタフライ|フォーク/i;

// ---------------------------------------------------------------------------
// Lap Center からイベント一覧を取得
// ---------------------------------------------------------------------------

export async function fetchLapCenterEvents(year: number): Promise<LapCenterEvent[]> {
  const url = `${BASE_URL}/index.jsp?year=${year}`;
  const res = await lcFetch(url, {
    headers: { "User-Agent": "trails.jp/1.0 (lapcenter sync)" },
    dispatcher: mulka2Dispatcher,
  });
  if (!res.ok) return [];

  const html = await res.text();
  const $ = cheerio.load(html);
  const events: LapCenterEvent[] = [];
  let currentMonth = 0;

  $("table.table-condensed tr").each((_, tr) => {
    const tds = $(tr).find("td");
    if (tds.length < 3) return;

    const monthText = tds.eq(0).text().trim();
    const monthMatch = monthText.match(/(\d{1,2})月/);
    if (monthMatch) currentMonth = parseInt(monthMatch[1], 10);
    if (!currentMonth) return;

    const dayText = tds.eq(1).text().trim();
    const dayMatch = dayText.match(/(\d{1,2})日/);
    if (!dayMatch) return;
    const day = parseInt(dayMatch[1], 10);

    const date = `${year}-${String(currentMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

    tds.eq(2).find("a[href*='event=']").each((_, a) => {
      const href = $(a).attr("href") || "";
      const idMatch = href.match(/event=(\d+)/);
      if (!idMatch) return;
      const eventId = parseInt(idMatch[1], 10);
      const name = $(a).text().trim();
      if (!name) return;
      events.push({ eventId, name, date });
    });
  });

  return events;
}

// ---------------------------------------------------------------------------
// Fuzzy matching
// ---------------------------------------------------------------------------

// 「市民」は除去しない。JOY「金沢市民オリエンテーリング大会」は、除去すると core が
// 「金沢」の2文字になり、導入当時は LC「金沢市民スポーツ大会…」との包含判定の3文字下限を満たさなかった。
// 現在は下限2文字だが、市名だけへの過剰一致を避けるため「市民」を残す方針は維持する。
// 残せば「金沢市民」対「金沢市民スポーツ」となり、同一大会を自動突合できる。
// 【トレードオフ】同一市の別種目同士（例「岡崎市民スプリント大会」と「岡崎市民ミドル大会」。
// 種目語は STOP_WORDS で落ちるため両方 core が「岡崎市民」になる）が同日に並ぶと取り違えうる。
// 変更前はどちらも core 2文字で「全部未突合」だったので、未突合を減らす代わりに取り違えの
// 目を作った形。2019〜2026 の全件検証では消失・付け替えとも 0 件。「県民」は同種の効果が
// 薄い（県名は3文字以上が多い）ため据え置く。
const STOP_WORDS = new Set([
  "大会", "練習会", "練習", "オリエンテーリング", "オリエンテーリン", "スプリント", "ミドル",
  "ロング", "リレー", "公開", "午前", "午後", "の部", "1日目", "2日目",
  "3日目", "day1", "day2", "day3", "Day1", "Day2", "Day3",
  "兼", "in", "IN", "OL", "ロゲイニング",
  "年度", "記念", "中止", "競技", "選手権", "体験会", "講習会",
  "日本", "全国", "地区", "JOA", "OLC", "杯", "壮行会", "日本代表",
  "パーク", "県民",
]);

// 大学略称 → 正式名称（「〇〇大」が大学名の一部として使われるケース）
const UNIVERSITY_ALIASES: Record<string, string> = {
  "北大": "北海道大学", "東北大": "東北大学", "東大": "東京大学",
  "名大": "名古屋大学", "京大": "京都大学", "阪大": "大阪大学",
  "九大": "九州大学", "筑波大": "筑波大学", "千葉大": "千葉大学",
  "横国大": "横浜国立大学", "金大": "金沢大学", "新大": "新潟大学",
  "岡大": "岡山大学", "広大": "広島大学", "熊大": "熊本大学",
  "信大": "信州大学", "静大": "静岡大学", "神大": "神戸大学",
  "茨大": "茨城大学", "埼大": "埼玉大学", "群大": "群馬大学",
};

// イベント名の略称・頭字語 → 展開形
const EVENT_ALIASES: [RegExp, string][] = [
  [/\bBMO\b/gi, "忘年マウンテンオリエンテーリング"],
  [/\bOMO\b/gi, "奥武蔵マウンテンオリエンテーリング"],
  [/\bMAMM\b/gi, "南アルプスマウンテンマラソン"],
  [/スプセレ/g, "スプリントセレクション"],
  [/インカレ/g, "日本学生選手権"],
  // JOY の略称と LapCenter の正式名を橋渡しする。
  // 【既知の限界】本大会名は STOP_WORDS 除去後の core が「中学校高等学校」と短く汎用的なため、
  // これを含む名前は何でも包含判定で当たる。2026-08-24 実測で「中高選手権対策&新人練習会」
  // 「中高選手権中・西日本セレ」「中高選手権 全国選考会」はいずれも接尾辞なしの本大会名と
  // MATCH する。alias を狭めると本命の「団体オープン競技」（LC 側が接尾辞なし）も落ちるため、
  // 分離できない。**同日開催でなければ実害は出ない**設計（突合は同日限定）で、2019〜2026 の
  // 全件検証では衝突ゼロ。将来ぶつかったら本大会側を MANUAL_LC_OVERRIDES で明示指定する。
  [/中高選手権/g, "全国中学校高等学校オリエンテーリング選手権"],
  // JOY の会場名と LapCenter の開催市名を橋渡しする（月次の同一体験会）。
  // 単に「入間市」へ潰すと core が市名だけになり識別力を失う（例:「彩の森入間公園OL大会」の
  // core が「入間市」になり、無関係な「入間市OLC夏合宿」の core「入間市夏合宿」に包含されて
  // 誤突合しうる）。会場名の識別部分を残した「入間市彩の森」にすることで、LC 側の core
  // 「入間市」を包含する関係は保ったまま、同市内の別大会との過剰一致を防ぐ。
  [/彩の森入間公園/g, "入間市彩の森"],
];

export function normalize(name: string): string {
  let s = name;
  // 全角→半角
  s = s.replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) - 0xfee0)
  );
  s = s.replace(/【[^】]*】/g, "");
  s = s.replace(/第\s*[0-9一二三四五六七八九十百千]+\s*回/g, "");
  s = s.replace(/(令和|平成|昭和)\s*[0-9一二三四五六七八九十]+\s*年度?/g, "");
  s = s.replace(/20\d{2}年度?/g, "");
  // 同日限定の突合では裸の西暦も識別に寄与しないため落とす。ただし8桁日付を先に除去する。
  // 順序を逆にすると「20250126」の先頭4桁だけが消え、「0126」が識別部分に残ってしまう。
  s = s.replace(/20\d{6}/g, "");
  s = s.replace(/20\d{2}/g, "");
  s = s.replace(/[（(][^)）]*[)）]/g, "");
  s = s.replace(/[・\-\s　&＆「」『』【】〜～/／\\.,、。!！?？:：;；#＃@＠+＋=＝_＿<>＜＞'"'"'"^`~|｜{}\[\]［］]/g, " ");

  // 表記揺れ正規化
  s = s.replace(/ウエ/g, "ウェ");

  // 大学略称展開（「筑波大」→「筑波大学」等、ただし既に「大学」が続く場合はスキップ）
  for (const [abbr, full] of Object.entries(UNIVERSITY_ALIASES)) {
    const re = new RegExp(abbr + "(?!学)", "g");
    s = s.replace(re, full);
  }

  // イベント名略称・頭字語の展開
  for (const [pattern, replacement] of EVENT_ALIASES) {
    s = s.replace(pattern, replacement);
  }

  return s.trim();
}

function isStopRelated(token: string): boolean {
  if (STOP_WORDS.has(token)) return true;
  for (const sw of STOP_WORDS) {
    if (sw.includes(token) && token.length < sw.length) return true;
  }
  return false;
}

function extractSignificantTokens(normalizedName: string): string[] {
  return normalizedName.split(/\s+/).filter((t) => t.length >= 3 && !isStopRelated(t));
}

function coreString(normalizedName: string): string {
  let s = normalizedName.replace(/\s+/g, "");
  // 短い語から消すと「OL」が「OLC」を、「日本」が「日本代表」を食い、C・代表が残る。
  // Set の語彙・宣言順は維持し、文字列を削るここだけ長い語を先に評価して残骸を防ぐ。
  for (const sw of [...STOP_WORDS].sort((a, b) => b.length - a.length)) {
    s = s.replaceAll(sw, "");
  }
  return s;
}

export function fuzzyMatch(name1: string, name2: string): boolean {
  const norm1 = normalize(name1);
  const norm2 = normalize(name2);
  const full1 = norm1.replace(/\s+/g, "");
  const full2 = norm2.replace(/\s+/g, "");

  if (!full1 || !full2) return false;
  if (full1 === full2) return true;

  const shorter = full1.length <= full2.length ? full1 : full2;
  const longer = full1.length <= full2.length ? full2 : full1;
  if (shorter.length >= 4 && longer.includes(shorter)) return true;

  const core1 = coreString(norm1);
  const core2 = coreString(norm2);

  // 突合は同日限定なので、西暦は識別に寄与しない詰め物にすぎない。西暦と STOP_WORDS を
  // 正しく消すと真の識別子が「岩手」「大阪」の2文字になるため、core 比較の下限も2へ下げる。
  // 3のままでは「岩手大会2025 Day1」等、2025・2026の実データ計測で既存の17件を失う。
  // 【トレードオフ】同日の別レース（例: 霧ヶ峰のミドル ↔ ナイト練習会）の誤当たりは増えうる。
  // LC に結果が出ないと判明した大会は MANUAL_LC_NO_MATCH で自動突合を抑止する。
  if (core1.length >= 2 && core2.length >= 2) {
    if (core1 === core2) return true;
    const cShorter = core1.length <= core2.length ? core1 : core2;
    const cLonger = core1.length <= core2.length ? core2 : core1;
    if (cShorter.length >= 2 && cLonger.includes(cShorter)) return true;
  }

  const tokens1 = extractSignificantTokens(norm1);
  const tokens2 = extractSignificantTokens(norm2);

  if (tokens1.length > 0 && tokens2.length > 0) {
    const t1InF2 = tokens1.some((t) => full2.includes(t));
    const t2InF1 = tokens2.some((t) => full1.includes(t));
    if (t1InF2 && t2InF1) return true;

    for (const t of tokens1) {
      if (t.length >= 5 && !isStopRelated(t) && full2.includes(t)) return true;
    }
    for (const t of tokens2) {
      if (t.length >= 5 && !isStopRelated(t) && full1.includes(t)) return true;
    }
  }

  if (core1.length >= 5 && core2.length >= 5) {
    const trigrams1 = new Set<string>();
    for (let i = 0; i <= core1.length - 3; i++) {
      trigrams1.add(core1.substring(i, i + 3));
    }
    let common = 0;
    const total2 = Math.max(1, core2.length - 2);
    for (let i = 0; i <= core2.length - 3; i++) {
      if (trigrams1.has(core2.substring(i, i + 3))) common++;
    }
    const ratio1 = common / trigrams1.size;
    const ratio2 = common / total2;
    if (Math.min(ratio1, ratio2) >= 0.65 && common >= 5) return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Match JOE events with Lap Center events
// ---------------------------------------------------------------------------

export interface MatchResult {
  matched: number;
  total: number;
  lcEventsCount: number;
  lcEvents: LapCenterEvent[];
  /** lapcenter_event_id を新規セット/変更した件数（新規マッチ＋override再マッチ）。>0 なら呼び出し側は writeEvents すべき。 */
  changed: number;
}

/**
 * JOE イベントに Lap Center リンクを付与する
 * events 配列を直接変更する (in-place)
 */
/**
 * 手動マッチ表: joe_event_id → LapCenter event ID。
 * 自動マッチ（同一日付グルーピング＋fuzzyMatch 名前照合）が漏らす既知イベントを明示マッピング。
 * 漏れの主因＝LapCenter 側の開催日が JOY と異なる / 名前の差が大きい / mulka2 のイベント一覧に未掲載。
 * 新たに漏れが判明したらここに (joe_event_id: lapcenter_event_id) を追記する。
 */
export const MANUAL_LC_OVERRIDES: Record<number, number> = {
  2448: 9845, // 第48回東大OLK大会前日大会 (2026-06-13)
  2356: 9775, // 富山オリエンテーリング大会Day1スプリント (2026-05-16) — JOY「富山大会Day1」は正規化後 core が「富山」2字で fuzzyMatch 不成立(自動マッチ漏れ)
  2370: 9656, // 小豆島大会Day1 (2026-03-20) — fuzzy 不成立で未マッチ。Day2(ロング)のみ取込済だった
  2197: 9714, // ジュニアチャンピオン大会（43JC） (2026-04-19)
  2286: 9644, // インカレミドル2025 (2026-03-14)
  2282: 9647, // インカレリレー2025 (2026-03-15)
  2575: 9908, // とちトレ#8 (2026-07-12) — mulka2 が同一大会を二重登録(9907/9908・同一12クラス)。自動マッチは若い id 9907 を採用したが 9908 が正(修正版)。旧 9907 のDB行(lc_leg_splits/lc_leg_events/該当lc_performances)は手動削除済。
  // 中高選手権: JOY が略称「中高選手権」、LapCenter が正式名「全国中学校高等学校オリエンテーリング選手権大会」。
  // STOP_WORDS が「選手権」「大会」「オリエンテーリング」を削るため core が「中高団体オープン」vs「中学校高等学校」
  // となり、包含・トライグラムのいずれも成立しない（実測でトライグラム共通数 0）。2022年・2023年の本大会も
  // 同じ理由で未突合のまま落ちていた既知の恒常パターン。
  2396: 9974, // 中高選手権 個人オープン競技 (2026-08-22) — LC は「第40回全国中学校高等学校オリエンテーリング選手権大会個人競技」。オープン競技(AL1/AL2/AM)は本大会と同一 mulka2 イベントに同居。
  2397: 9976, // 中高選手権 団体オープン競技 (2026-08-23) — LC は「第40回全国中学校高等学校オリエンテーリング選手権大会」(リレー)。オープン競技(ORL/ORM/ORS)は本大会と同一 mulka2 イベントに同居。
  // 彩の森入間公園の体験会: JOY が会場名「彩の森入間公園」、LapCenter が市名「入間市」を使うため
  // 名前だけでは結び付かず、2024-04 以降の全30回が未突合だった。
  // 2026-08-24 に EVENT_ALIASES へ会場名→「入間市彩の森」の橋渡しを入れて自動突合できるように
  // したので、**今後この月次シリーズを都度ここへ追記する必要はない**（下記2件は alias 導入前の
  // 救済分。alias でも当たるが、履歴として残す）。
  2518: 9973, // 彩の森入間公園OL体験会＆併設ロゲ (2026-08-22) — LC は「第56回(26年度8月度)入間市オリエンテーリング体験会」。主催はいずれも入間市オリエンテーリングクラブ。
  2517: 9913, // 彩の森入間公園OL体験会＆併設ロゲ (2026-07-18) — LC は「第55回(26年度7月度) 入間市オリエンテーリング体験会」。上の8月分と同じ月次シリーズ。
  // 以下は 2026-08-24 に導入した突合漏れ検知（match-gaps）が最初に拾った実際の漏れ。
  // いずれも JOY の正式名・主催と LapCenter のタイトルを突き合わせて同一大会と確認済み。
  2613: 9921, // ES関東C日本代表選手壮行会2 (2026-07-20) — JOY 正式名「ES関東C日本代表選手壮行会2兼行田チャレンジ」、LC「ES関東CWUCO＆AsJWOC日本代表選手壮行会（第２弾）」。主催はいずれも ES関東C。JOY の末尾「2」と LC の「第２弾」が対応。結果は file=1 が完全版(EX/S/行田チャレンジ)。
  2552: 9875, // 金沢市民オリエンテーリング大会 (2026-06-28) — JOY 正式名「第69回金沢市民スポーツ大会（オリエンテーリング競技）」、LC「（令和８年度）第69回金沢市民スポーツ大会オリエンテーリング競技」で回数まで一致。STOP_WORDS の「市民」が削られて core が痩せるのが不成立の原因。
  2411: 9878, // 2026年度関東・北東・北信越ロングセレ (2026-06-28) — JOY 正式名「2026年度日本学生オリエンテーリング選手権大会 ロングディスタンス競技部門 関東・北東・北信越地区代表選考会」、LC は同名＋「兼全国中学校高等学校オリエンテーリング選手権大会東日本地域選考会」。JOY 側の一覧名が略称のため不成立だった。
  // 全日本大会: JOY が略称「全日本大会 ミドル競技／ロング競技」、LC が正式名「全日本オリエンテーリング選手権大会(…競技部門)」。
  // 同日の LC に「全日本ロング・チャレンジフィールド体験会」(10094) が並ぶため本大会側を明示指定する。
  2437: 10092, // 全日本大会 ミドル競技 (2026-10-31) — LC「第15回全日本オリエンテーリング選手権大会(ミドル・ディスタンス競技部門)」
  2438: 10093, // 全日本大会 ロング競技 (2026-11-01) — LC「第53回全日本オリエンテーリング選手権大会(ロング・ディスタンス競技部門)」
  // 2026-12-10: sync-lapcenter の突合漏れ警告（12/8・12/9）から登録。
  2730: 10107, // 秋の里山OL体験会併設練習会 (2026-11-08) — LC「2026秋の里山OL体験会及び併設練習会」
  // 北大: JOY「北大部内杯併設大会」、LC「北大OLC大将杯」。同日の LC にリレー「北大OLC大将杯Day2_リレー」(10110) もあるが、
  // 手動マッチは 1 大会 1 id で個人戦の取込が前提のため、個人戦の 10106 を指定する。
  2663: 10099, // 北大部内杯併設大会day1 (2026-11-07) — LC「北大OLC大将杯Day1」
  2664: 10106, // 北大部内杯併設大会day2 (2026-11-08) — LC「北大OLC大将杯Day2」
};

/**
 * 突合漏れ検知の恒久ミュート＋自動突合の抑止。joe_event_id → 除外理由。
 * LapCenter に結果が出ない大会を載せ、検知の再通知と同日の別レースへの誤突合を防ぐ。
 * 正しい LC id を指定できる MANUAL_LC_OVERRIDES がある場合はそちらを優先する。
 */
export const MANUAL_LC_NO_MATCH: Record<number, string> = {
  2583: "コーチ資格更新研修会（オンライン）— 研修でありレース結果は出ない",
  2592: "コーチ資格更新研修会（集合2日目）— 同上",
  2567: "ネイチャリングフェスタ2026 — 野外フェスで mulka2 には結果を出さない",
  2434: "第49回霧ヶ峰オリエンテーリング大会 (2026-07-05・諏訪市OL協会) — mulka2 に結果掲載なし。同日の未使用LCは「OLT7月練習会」と「石川県民スポーツ大会」で別大会",
  2555: "千葉大OLC 技術局練習会 (2026-07-26) — JOY 側で削除済み(/event/view/2555 が404)。同日の未使用LCは「スプセレ対策練」「入間市OLC夏合宿 Day2」で別団体",
  2554: "第79回板橋区民オリエンテーリング大会 (2026-10-18) — mulka2 に結果掲載なし。同日の未使用LCは「インカレロング合同対策練」「JOA強化合宿Day2」「羊蹄山麓100kウルトラ」で別大会",
  2713: "小倉・加藤・佐々木壮行会兼インカレ対策練 (2026-10-17) — mulka2 に結果掲載なし。同日の未使用LCは「ICS対策練」「全日本リレー練習会」「井川マウンテンマラソン」で別大会",
};

/** 手動マッチ表でマッチした LapCenter event id の集合（スクレイプ優先用）。 */
export const MANUAL_LC_OVERRIDE_EVENT_IDS = new Set<number>(Object.values(MANUAL_LC_OVERRIDES));

export async function matchLapCenterEvents<
  T extends {
    joe_event_id: number;
    name: string;
    date: string;
    lapcenter_event_id?: number;
    lapcenter_url?: string;
    tags?: string[];
    source?: string;
  }
>(joeEvents: T[]): Promise<MatchResult> {
  // Determine which years to fetch — min event year から current year まで全取得
  const now = new Date();
  const currentYear = now.getFullYear();
  const eventYears = joeEvents
    .map((e) => parseInt(e.date.slice(0, 4), 10))
    .filter((y) => y >= 2019 && y <= currentYear);
  const minYear = eventYears.length > 0 ? Math.min(...eventYears) : currentYear - 1;
  const years: number[] = [];
  for (let y = minYear; y <= currentYear; y++) years.push(y);

  // Fetch Lap Center events
  const lcEvents: LapCenterEvent[] = [];
  for (const year of years) {
    const events = await fetchLapCenterEvents(year);
    lcEvents.push(...events);
  }

  // Group LC events by date
  const lcByDate = new Map<string, LapCenterEvent[]>();
  for (const lc of lcEvents) {
    if (!lcByDate.has(lc.date)) lcByDate.set(lc.date, []);
    lcByDate.get(lc.date)!.push(lc);
  }

  // Track already matched LC event IDs (prevent duplicate matching)
  const usedLcIds = new Set<number>();
  // Preserve existing matches
  for (const joe of joeEvents) {
    if (joe.lapcenter_event_id) usedLcIds.add(joe.lapcenter_event_id);
  }
  for (const id of LC_REUPLOADED_TARGET_IDS) usedLcIds.add(id);

  let matched = 0;
  // lapcenter_event_id を新規セット/変更した件数。override で既マッチを別 id へ再マッチしても
  // 未マッチ件数は減らないため、呼び出し側が「未マッチ→マッチの減少」だけで writeEvents を
  // 判定すると再マッチが Storage に永続化されない。それを検知するための変更カウンタ。
  let changed = 0;
  for (const joe of joeEvents) {
    // 手動オーバーライドを最優先で適用（未マッチも誤マッチも正しい id へ強制設定）
    const override = MANUAL_LC_OVERRIDES[joe.joe_event_id];
    if (override) {
      if (joe.lapcenter_event_id !== override) {
        if (joe.lapcenter_event_id) usedLcIds.delete(joe.lapcenter_event_id);
        joe.lapcenter_event_id = override;
        joe.lapcenter_url = `https://mulka2.com/lapcenter/lapcombat2/index.jsp?event=${override}&file=1`;
        usedLcIds.add(override);
        changed++;
      }
      matched++;
      continue;
    }

    // 既にマッチ済みはスキップ
    if (joe.lapcenter_event_id) {
      matched++;
      continue;
    }

    // override と既存リンクは保持したまま、LC に結果が出ない大会の新規の自動突合だけを止める。
    // core の下限緩和で同日の別レースに当たっても結び付けず、未突合として扱う。
    if (MANUAL_LC_NO_MATCH[joe.joe_event_id] !== undefined) continue;

    const candidates = lcByDate.get(joe.date) || [];
    if (candidates.length === 0) continue;

    let bestMatch: LapCenterEvent | null = null;
    for (const lc of candidates) {
      if (usedLcIds.has(lc.eventId)) continue;
      if (fuzzyMatch(joe.name, lc.name)) {
        bestMatch = lc;
        break;
      }
    }

    if (bestMatch) {
      joe.lapcenter_event_id = bestMatch.eventId;
      joe.lapcenter_url = `https://mulka2.com/lapcenter/lapcombat2/index.jsp?event=${bestMatch.eventId}&file=1`;
      usedLcIds.add(bestMatch.eventId);
      matched++;
      changed++;
    }
  }

  return {
    matched,
    total: joeEvents.length,
    lcEventsCount: lcEvents.length,
    lcEvents,
    changed,
  };
}

// ---------------------------------------------------------------------------
// イベント内クラス一覧を取得
// ---------------------------------------------------------------------------

// mulka2 の file 番号は大会ごとに異なる。file=1 がスタートリストで、結果＋ラップ解析が
// file=2 以降のことがある（例: 2日間大会/リハーサルは file=1 スタートリスト・file=2 記録一覧/ラップ解析）。
// event ページ(index.jsp?event=X, file 未指定)の file 一覧から「記録/ラップ/リザルト/成績」系ラベルで
// 「スタート」を含まない最小 file を選ぶ。判別不能なら 1 にフォールバック。プロセス内キャッシュで
// event ごとの重複取得を避ける（2026-07-13: file 固定で結果分析が空になる不具合の修正）。
const resultsFileCache = new Map<number, number>();
export async function resolveResultsFile(eventId: number): Promise<number> {
  const cached = resultsFileCache.get(eventId);
  if (cached != null) return cached;
  let file = 1;
  try {
    const res = await lcFetch(`${BASE_URL}/lapcombat2/index.jsp?event=${liveLcEventId(eventId)}`, {
      headers: { "User-Agent": "trails.jp/1.0 (lapcenter sync)" },
      dispatcher: mulka2Dispatcher,
    });
    if (res.ok) {
      const html = await res.text();
      const re = /<a[^>]*file=(\d+)[^>]*>([\s\S]*?)<\/a>/g;
      const candidates: number[] = [];
      let m: RegExpExecArray | null;
      while ((m = re.exec(html)) !== null) {
        const label = m[2].replace(/<[^>]+>/g, "");
        if (/記録|ラップ|リザルト|成績/.test(label) && !/スタート/.test(label)) {
          candidates.push(parseInt(m[1], 10));
        }
      }
      if (candidates.length > 0) file = Math.min(...candidates);
    }
  } catch {
    // 取得失敗 → file=1 フォールバック
  }
  resultsFileCache.set(eventId, file);
  return file;
}

export async function fetchEventClasses(eventId: number): Promise<LapCenterClass[]> {
  const file = await resolveResultsFile(eventId);
  const url = `${BASE_URL}/lapcombat2/index.jsp?event=${liveLcEventId(eventId)}&file=${file}`;
  const res = await lcFetch(url, {
    headers: { "User-Agent": "trails.jp/1.0 (lapcenter sync)" },
    dispatcher: mulka2Dispatcher,
  });
  if (!res.ok) return [];

  const html = await res.text();
  const $ = cheerio.load(html);
  const classes: LapCenterClass[] = [];

  $("table.table-condensed tr").each((_, tr) => {
    const tds = $(tr).find("td");
    if (tds.length < 2) return;

    // クラス名: <b>MA</b>
    const className = tds.eq(0).find("b").first().text().trim();
    if (!className) return;

    // 距離: <span>4.0km</span>
    const distSpan = tds.eq(0).find("span").first().text().trim();
    const distance = distSpan || "";

    // classId: result-list.jsp?event=...&class=N のNを抽出
    const link = tds.eq(1).find('a[href*="class="]').first().attr("href") || "";
    const classMatch = link.match(/class=(\d+)/);
    if (!classMatch) return;

    classes.push({
      classId: parseInt(classMatch[1], 10),
      className,
      distance,
    });
  });

  return classes;
}

// ---------------------------------------------------------------------------
// split-list.jsp から全ランナーの巡航速度・ミス率を取得
// ---------------------------------------------------------------------------

export async function fetchSplitList(
  eventId: number,
  classId: number
): Promise<LapCenterRunnerStat[]> {
  const file = await resolveResultsFile(eventId);
  const url = `${BASE_URL}/lapcombat2/split-list.jsp?event=${liveLcEventId(eventId)}&file=${file}&class=${classId}`;
  const res = await lcFetch(url, {
    headers: { "User-Agent": "trails.jp/1.0 (lapcenter sync)" },
    dispatcher: mulka2Dispatcher,
  });
  if (!res.ok) return [];

  const html = await res.text();
  const runners: LapCenterRunnerStat[] = [];

  // JS 埋め込みデータをパース: runnerData['key'] = 'value'; ... runnerList.push(runnerData);
  const blocks = html.split("runnerList.push(runnerData);");
  for (const block of blocks) {
    const get = (key: string): string => {
      const m = block.match(new RegExp(`runnerData\\['${key}'\\]\\s*=\\s*'([^']*)';`));
      return m ? m[1] : "";
    };

    const name = get("runnerName");
    if (!name) continue;

    const speedStr = get("speed");
    const lossRateStr = get("lossRate");
    const speed = parseFloat(speedStr);
    const missRate = parseFloat(lossRateStr);
    if (isNaN(speed) || isNaN(missRate)) continue;

    const rankStr = get("rank");
    const rank = parseInt(rankStr, 10);
    if (isNaN(rank)) continue; // MP/DISQ/DNS はスキップ

    runners.push({
      name,
      club: get("clubName"),
      rank,
      result: get("result"),
      speed,
      missRate,
    });
  }

  return runners;
}

// ---------------------------------------------------------------------------
// split-list.jsp から全ランナーの per-leg 詳細（全配列）を取得（relay-first）
// 既存 fetchSplitList（集計2値のみ）は破棄せず併存。詳細解析「結果分析」セクション用。
// パースは純関数 parseSplitListDetailed（lapcenter-detail.ts）に委譲。
// ---------------------------------------------------------------------------

export async function fetchSplitListDetailed(
  eventId: number,
  classId: number
) {
  const file = await resolveResultsFile(eventId);
  const url = `${BASE_URL}/lapcombat2/split-list.jsp?event=${liveLcEventId(eventId)}&file=${file}&class=${classId}`;
  const res = await lcFetch(url, {
    headers: { "User-Agent": "trails.jp/1.0 (lapcenter sync)" },
    dispatcher: mulka2Dispatcher,
  });
  if (!res.ok) return [];

  const html = await res.text();
  return parseSplitListDetailed(html);
}

/** リレー大会のチーム名を relay-result-list.jsp から取得する。(走者名|クラス名) → チーム名 */
export async function fetchRelayTeams(eventId: number): Promise<Map<string, string>> {
  try {
    const file = await resolveResultsFile(eventId);
    const teams = new Map<string, string>();

    for (let relayClass = 0; relayClass < MAX_RELAY_CLASSES; relayClass++) {
      if (relayClass > 0) {
        await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
      }
      const url = `${BASE_URL}/lapcombat2/relay-result-list.jsp?event=${liveLcEventId(eventId)}&file=${file}&relayClass=${relayClass}`;
      const res = await lcFetch(url, {
        headers: { "User-Agent": "trails.jp/1.0 (lapcenter sync)" },
        dispatcher: mulka2Dispatcher,
      });
      if (!res.ok) return new Map();

      const body = await res.arrayBuffer();
      if (body.byteLength < 500) break;
      const parsed = parseRelayTeams(new TextDecoder().decode(body));
      for (const [key, teamName] of parsed) teams.set(key, teamName);
    }

    return teams;
  } catch {
    // 所属補完は best-effort。取得失敗で cron 全体を止めない。
    return new Map();
  }
}
