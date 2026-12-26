"use client";

import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { ChevronDown, ChevronUp, Search, ExternalLink, BarChart3, Loader2, User } from "lucide-react";
import Link from "@/components/AppLink";
import type { JOERankingEntry } from "@/lib/scraper/rankings";
import { FullText } from "@/components/FullText";
import { lineIndex } from "@/lib/rankings/road-to-list";
import roadToConfig from "@/data/road-to-config.json";
import { ForestDiff, ForestNote, RoadToSwitch, SprintDiff, SprintNote } from "./RoadToSwitch";
import { BorderJump, BorderSeparator, GapLine } from "./RoadToParts";
import { useRoadToTable } from "./useRoadToTable";
import { normalizeNameKey } from "@/lib/name-key";
import { momLabel } from "@/lib/analysis/snapshot-keys";

interface RankingConfig {
  type: string;
  label: string;
  typeId: number;
  classes: { id: number; name: string; label: string }[];
}

interface RankingViewProps {
  rankingConfigs: RankingConfig[];
}

/** 一度に描く人数。全員（1,500 人超）を一度に描くと、スマホで縦が約 94,000px になる */
const PAGE_SIZE = 100;

function RankBadge({ rank }: { rank: number }) {
  // 上位3のみ tier 色、それ以外は muted な mono アンカー（装飾でなく序列を読ませる）
  const tier =
    rank === 1
      ? "text-medal-gold"
      : rank === 2
        ? "text-medal-silver"
        : rank === 3
          ? "text-medal-bronze"
          : "text-muted";
  return (
    <div className={`w-7 flex-shrink-0 text-right font-mono text-lg font-bold tabular-nums tracking-tight ${tier}`}>
      {rank}
    </div>
  );
}

function PointsBar({ points, maxPoints }: { points: number; maxPoints: number }) {
  const width = maxPoints > 0 ? (points / maxPoints) * 100 : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/5">
        <div
          className="h-full rounded-full bg-gradient-to-r from-primary to-accent"
          style={{ width: `${width}%` }}
        />
      </div>
      <span className="w-16 text-right font-mono text-sm font-bold tabular-nums text-primary">
        {points.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
      </span>
    </div>
  );
}

/** カテゴリキーから静的JSONファイルのパスを生成 */
function dataUrl(type: string, className: string): string {
  return `/data/rankings/${type}_${className}.json`;
}

export function RankingView({ rankingConfigs }: RankingViewProps) {
  const [selectedType, setSelectedType] = useState(rankingConfigs[0]?.type ?? "");
  const [selectedClass, setSelectedClass] = useState(rankingConfigs[0]?.classes[0]?.name ?? "");
  const [searchQuery, setSearchQuery] = useState("");
  // 開いている行（同順位の人が同時に開かないよう、順位＋氏名で持つ）
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [hideInactive, setHideInactive] = useState(false);
  const [roadTo, setRoadTo] = useState(false);

  // データキャッシュ: fetch 済みのカテゴリをメモリに保持
  const [cache, setCache] = useState<Record<string, JOERankingEntry[]>>({});
  const [loading, setLoading] = useState(false);

  const dataKey = `${selectedType}:${selectedClass}`;
  const latest = cache[dataKey];
  const {
    roadToKey, sprintKey, sprintData, sprintLoad, active: showRoadTo,
    rows: rankings, lineRank, lineName, border, sprintClosed,
  } = useRoadToTable(selectedType, selectedClass, latest, roadTo);

  // 選手ページから来たときに示す選手と、その選手を探す表（URL で指定されたもの）
  const [focus, setFocus] = useState<{ name: string; type: string; cls: string; roadTo: boolean } | null>(null);
  const focusName = focus?.name ?? null;

  // URL で開く表を指定できる（選手ページからのリンク用）: ?type=elite_forest&class=W21E&view=roadto&focus=氏名
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const type = q.get("type");
    const cfg = rankingConfigs.find((c) => c.type === type);
    if (!cfg) return;
    const cls = cfg.classes.find((c) => c.name === q.get("class")) ?? cfg.classes[0];
    setSelectedType(cfg.type); // eslint-disable-line react-hooks/set-state-in-effect
    setSelectedClass(cls?.name ?? "");
    const view = q.get("view") === "roadto";
    if (view) setRoadTo(true);
    const name = q.get("focus");
    if (name) setFocus({ name: normalizeNameKey(name), type: cfg.type, cls: cls?.name ?? "", roadTo: view });
  }, [rankingConfigs]);

  // 示す選手の行まで、指定の表が読み込まれた最初の 1 回だけスクロールする（見つからなければそう出す）
  const [focusState, setFocusState] = useState<"pending" | "found" | "missing">("pending");
  useEffect(() => {
    if (!focus || focusState !== "pending" || loading || rankings.length === 0) return;
    if (selectedType !== focus.type || selectedClass !== focus.cls || showRoadTo !== focus.roadTo) return;
    const el = document.querySelector(`[data-athlete="${CSS.escape(focus.name)}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFocusState(el ? "found" : "missing"); // eslint-disable-line react-hooks/set-state-in-effect
  }, [focus, focusState, loading, rankings, selectedType, selectedClass, showRoadTo]);
  const maxPoints = rankings[0]?.total_points ?? 1;

  const currentConfig = rankingConfigs.find((c) => c.type === selectedType);

  // カテゴリ変更時にデータを fetch
  // 最後に始めた読み込み（先に始めた読み込みが終わっても「読み込み中」を消さない）
  const latestFetch = useRef("");
  const fetchData = useCallback(async (type: string, className: string) => {
    const key = `${type}:${className}`;
    latestFetch.current = key;
    if (cache[key]) {
      setLoading(false);
      return; // キャッシュ済み
    }

    setLoading(true);
    try {
      const res = await fetch(dataUrl(type, className));
      if (res.ok) {
        const entries: JOERankingEntry[] = await res.json();
        setCache((prev) => ({ ...prev, [key]: entries }));
      }
    } catch {
      // fetch 失敗時は空のまま
    } finally {
      if (latestFetch.current === key) setLoading(false);
    }
  }, [cache]);

  // 初回 & 切り替え時に fetch
  useEffect(() => {
    fetchData(selectedType, selectedClass);
  }, [selectedType, selectedClass, fetchData]);

  const filtered = useMemo(() => {
    let result = rankings;
    if (hideInactive) {
      result = result.filter((r) => r.is_active);
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (r) => r.athlete_name.toLowerCase().includes(q) || r.club.toLowerCase().includes(q)
      );
    }
    return result;
  }, [rankings, searchQuery, hideInactive]);
  const lineAt = lineRank === null ? -1 : lineIndex(filtered, lineRank);
  const linePoints = border?.kind === "line" ? border.points : null;
  const rowKey = (e: JOERankingEntry) => `${e.rank}:${e.athlete_name}`;

  // 表示する人数。表・検索・絞り込みを変えたら先頭の 100 人に戻す
  const listKey = `${dataKey}:${showRoadTo}:${hideInactive}:${searchQuery}`;
  const [shown, setShown] = useState({ key: listKey, count: PAGE_SIZE });
  const requested = shown.key === listKey ? shown.count : PAGE_SIZE;
  // 選手ページから示された行と、ボーダーの区切りは、必ず描く範囲に入れる
  const focusAt = focusName ? filtered.findIndex((e) => normalizeNameKey(e.athlete_name) === focusName) : -1;
  const visibleCount = Math.max(requested, focusAt + 10, lineAt + 10);
  const rest = filtered.length - visibleCount;

  return (
    <div>
      {/* Ranking Type Tabs */}
      <div className="mb-4 flex flex-wrap gap-1.5">
        {rankingConfigs.map((config) => (
          <button
            key={config.type}
            onClick={() => {
              setSelectedType(config.type);
              setSelectedClass(config.classes[0]?.name ?? "");
              setExpandedKey(null);
              setRoadTo(false);
              setSearchQuery("");
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              selectedType === config.type
                ? "bg-primary text-background"
                : "border border-border text-muted hover:text-foreground"
            }`}
          >
            {config.label}
          </button>
        ))}
      </div>

      {/* Class Selector */}
      {currentConfig && (
        <div className="mb-4 flex flex-wrap gap-1">
          {currentConfig.classes.map((cls) => (
            <button
              key={cls.name}
              onClick={() => { setSelectedClass(cls.name); setExpandedKey(null); }}
              className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                selectedClass === cls.name
                  ? "bg-accent/20 text-accent"
                  : "text-muted hover:text-foreground"
              }`}
            >
              {cls.label}
            </button>
          ))}
        </div>
      )}

      {roadToKey && (
        <RoadToSwitch on={roadTo} onChange={(v) => { setRoadTo(v); setExpandedKey(null); }} optionLabel={roadToConfig.label} diff={<ForestDiff />}>
          <ForestNote
            lineLabel={`${lineName} ${roadToConfig.lines[roadToKey].rank} 位`}
            finalLine={roadToConfig.lines[roadToKey].final}
            finalLabel={roadToConfig.lines[roadToKey].finalLabel}
          />
        </RoadToSwitch>
      )}
      {sprintKey && sprintData && (
        <RoadToSwitch
          on={roadTo}
          onChange={(v) => { setRoadTo(v); setExpandedKey(null); }}
          optionLabel={sprintData.label}
          optionSuffix={sprintClosed ? "締め切り後" : "暫定"}
          diff={<SprintDiff label={sprintData.label} />}
        >
          <SprintNote
            lineLabel={`${lineName} ${roadToConfig.sprint.lines[sprintKey].rank} 位`}
            fetchedAt={formatJst(sprintData.generatedAt)}
            closed={sprintClosed}
          />
        </RoadToSwitch>
      )}
      {sprintKey && sprintLoad === "missing" && (
        <p className="mb-4 text-xs text-muted">全日本スプリントの出場権の判定用の表（Road to）は、いま取得できていません。</p>
      )}

      {/* Search + Filters */}
      <div className="mb-4 flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            type="text"
            placeholder="選手名・所属で検索..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-lg border border-border bg-surface py-1.5 pl-8 pr-3 text-sm outline-none focus:border-primary"
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs text-muted">
          <input
            type="checkbox"
            checked={hideInactive}
            onChange={(e) => setHideInactive(e.target.checked)}
            className="accent-primary"
          />
          対象外を非表示
        </label>
      </div>

      {/* Loading */}
      {loading && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          <span className="ml-2 text-sm text-muted">読み込み中...</span>
        </div>
      )}

      {/* Content */}
      {!loading && (
        <>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-xs text-muted">
              {filtered.length} 人
              {rankings.length !== filtered.length && ` / 全 ${rankings.length} 人`}
              {rest > 0 && `（${visibleCount} 人を表示中）`}
            </p>
            {focus && focusState === "missing" && (
              <span className="w-full text-xs text-muted">
                この表に {focus.name} さんは見つかりませんでした（期間内の点がないか、ランキングの対象外です）。
              </span>
            )}
            {lineRank !== null && border && (
              <BorderJump lineName={lineName} lineRank={lineRank} border={border} visible={lineAt >= 0} />
            )}
          </div>

          {/* エディトリアルなテーブル見出し（太い primary 下線で「表」を明示） */}
          <div className="flex items-center gap-3 border-b-2 border-primary/40 px-2 pb-2 text-[11px] font-medium uppercase tracking-wider text-muted">
            <span className="w-7 text-right">#</span>
            <span className="w-8" />
            <span className="min-w-0 flex-1">選手 / 所属</span>
            <span className="hidden w-48 text-right sm:block">ポイント</span>
            <span className="w-4" />
          </div>

          <div className="divide-y divide-border">
            {filtered.slice(0, visibleCount).map((entry, idx) => (
              <div
                key={`${dataKey}:${showRoadTo ? "r" : "l"}:${rowKey(entry)}`}
                data-athlete={normalizeNameKey(entry.athlete_name)}
                className={focusName === normalizeNameKey(entry.athlete_name) ? "rounded bg-primary/10 ring-1 ring-primary/50" : undefined}
              >
                <button
                  onClick={() => setExpandedKey(expandedKey === rowKey(entry) ? null : rowKey(entry))}
                  className={`flex w-full items-center gap-3 px-2 py-2 text-left transition-colors ${
                    expandedKey === rowKey(entry) ? "bg-card-hover" : "hover:bg-card-hover"
                  } ${!entry.is_active && expandedKey !== rowKey(entry) ? "bg-surface" : ""}`}
                >
                  <RankBadge rank={entry.rank} />
                  <div className="w-8 flex-shrink-0 text-center">
                    <RankDelta delta={entry.rank_delta} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <FullText className="min-w-0 truncate text-sm font-semibold">
                        <Link
                          href={`/a/${encodeURIComponent(entry.athlete_name.replace(/\s+/g, ""))}`}
                          onClick={(e) => e.stopPropagation()}
                          className="hover:text-primary hover:underline"
                        >
                          {entry.athlete_name}
                        </Link>
                      </FullText>
                      {!entry.is_active && (
                        <span className="flex-shrink-0 rounded bg-white/5 px-1.5 py-0.5 text-[11px] text-muted">対象外</span>
                      )}
                    </div>
                    <div className="text-xs text-muted">{entry.club}</div>
                    {linePoints !== null && <GapLine entry={entry} line={linePoints} />}
                  </div>

                  <div className="hidden w-48 sm:block">
                    <PointsBar points={entry.total_points} maxPoints={maxPoints} />
                  </div>

                  <div className="text-right">
                    <div className="block font-mono text-sm font-bold tabular-nums text-primary sm:hidden">
                      {entry.total_points.toLocaleString(undefined, { minimumFractionDigits: 1 })}
                    </div>
                    <PointsDelta delta={entry.points_delta} />
                  </div>

                  {expandedKey === rowKey(entry)
                    ? <ChevronUp className="h-4 w-4 flex-shrink-0 text-muted" />
                    : <ChevronDown className="h-4 w-4 flex-shrink-0 text-muted" />
                  }
                </button>

                {expandedKey === rowKey(entry) && (
                  <div className="ml-9 mt-1 rounded-lg border border-border bg-surface p-3">
                    <div className="mb-2 flex items-center gap-2">
                      <BarChart3 className="h-3.5 w-3.5 text-primary" />
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">大会別ポイント</span>
                    </div>

                    <div className="space-y-1.5">
                      {[...entry.event_scores]
                        .sort((a, b) => b.points - a.points)
                        .map((score, i) => {
                          const topPoints = entry.event_scores.reduce((max, s) => Math.max(max, s.points), 1);
                          const barWidth = (score.points / topPoints) * 100;
                          const isTop3 = i < 3;
                          return (
                            <div key={`${score.event_name}-${i}`} className="flex items-center gap-2">
                              <FullText className={`w-36 truncate text-xs ${isTop3 ? "font-medium" : "text-muted"}`}>
                                {score.event_name}
                              </FullText>
                              <div className="h-4 flex-1 overflow-hidden rounded bg-white/5">
                                <div
                                  className={`h-full rounded ${isTop3 ? "bg-primary/60" : "bg-white/10"}`}
                                  style={{ width: `${barWidth}%` }}
                                />
                              </div>
                              <span className={`w-12 text-right font-mono text-xs tabular-nums ${isTop3 ? "font-bold text-primary" : "text-muted"}`}>
                                {score.points}
                              </span>
                            </div>
                          );
                        })}
                    </div>

                    <div className="mt-3 flex gap-2">
                      <a
                        href="https://japan-o-entry.com/ranking/ranking/ranking_index"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 rounded bg-white/5 px-2.5 py-1 text-[11px] text-muted transition-colors hover:bg-white/10 hover:text-foreground"
                      >
                        <ExternalLink className="h-3 w-3" />
                        JOY で詳細を見る
                      </a>
                    </div>
                  </div>
                )}
                {idx === lineAt && lineRank !== null && border && (
                  <BorderSeparator lineName={lineName} lineRank={lineRank} border={border} />
                )}
              </div>
            ))}

            {rest > 0 && (
              <div className="flex gap-2 pt-3">
                <button
                  onClick={() => setShown({ key: listKey, count: visibleCount + PAGE_SIZE })}
                  className="min-h-11 flex-1 rounded-lg border border-border bg-card text-sm font-medium transition-colors hover:border-primary/30 hover:bg-card-hover"
                >
                  次の {Math.min(PAGE_SIZE, rest)} 人を表示
                </button>
                <button
                  onClick={() => setShown({ key: listKey, count: filtered.length })}
                  className="min-h-11 rounded-lg border border-border bg-card px-4 text-sm text-muted transition-colors hover:border-primary/30 hover:text-foreground"
                >
                  すべて表示（残り {rest} 人）
                </button>
              </div>
            )}

            {rankings.length === 0 && (
              <div className="rounded-lg border border-border bg-card py-16 text-center text-sm text-muted">
                このカテゴリのランキングデータはまだありません
              </div>
            )}

            {rankings.length > 0 && filtered.length === 0 && (
              <div className="rounded-lg border border-border bg-card py-16 text-center text-sm text-muted">
                該当する選手がいません
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** ISO → JST の「M月D日」 */
function formatJst(iso: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const j = new Date(t + 9 * 3600 * 1000);
  return `${j.getUTCMonth() + 1}月${j.getUTCDate()}日`;
}

/** 順位変動表示 (↑3 ↓2 等) */
function RankDelta({ delta }: { delta?: { mom: number | null; yoy: number | null; momFrom?: string } }) {
  if (!delta) return null;
  const v = delta.mom ?? delta.yoy;
  if (v == null || v === 0) return null;
  return (
    <span className={`text-[11px] font-mono font-bold tabular-nums ${v > 0 ? "text-positive" : "text-negative"}`} title={`${momLabel(delta.momFrom)}比: ${delta.mom ?? "—"} / 前年比: ${delta.yoy ?? "—"}`}>
      {v > 0 ? `↑${v}` : `↓${Math.abs(v)}`}
    </span>
  );
}

/** ポイント変動表示 */
function PointsDelta({ delta }: { delta?: { mom: number | null; yoy: number | null; momFrom?: string } }) {
  if (!delta) return null;
  const { mom, yoy, momFrom } = delta;
  if (mom == null && yoy == null) return null;

  const fmt = (v: number) => {
    const s = Math.abs(v).toFixed(1);
    if (s === "0.0") return "±0"; // 0 を「-0.0」と出さない
    return v > 0 ? `+${s}` : `-${s}`;
  };
  const color = (v: number) =>
    v > 0 ? "text-positive" : v < 0 ? "text-negative" : "text-muted";

  return (
    <span className="text-[11px] font-mono tabular-nums">
      {mom != null && (
        <span className={`whitespace-nowrap ${color(mom)}`} title={`${momLabel(momFrom)}比`}>
          {momFrom ? (
            // 「+21.810月」と読めないよう、前月以外と比べたときはラベルを先に置く
            <><span className="text-muted">{momLabel(momFrom)}比 </span>{fmt(mom)}</>
          ) : (
            <>{fmt(mom)}<span className="text-muted">月</span></>
          )}
        </span>
      )}
      {mom != null && yoy != null && <span className="text-muted/30"> </span>}
      {yoy != null && (
        <span className={color(yoy)} title="前年比">
          {fmt(yoy)}
          <span className="text-muted">年</span>
        </span>
      )}
    </span>
  );
}
