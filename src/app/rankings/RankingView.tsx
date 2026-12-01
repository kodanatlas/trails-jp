"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import { ChevronDown, ChevronUp, Search, ExternalLink, BarChart3, Loader2, User } from "lucide-react";
import Link from "@/components/AppLink";
import type { JOERankingEntry } from "@/lib/scraper/rankings";
import { FullText } from "@/components/FullText";
import { lineIndex, roadToKeyFor, rowGap, toRoadToRows } from "@/lib/rankings/road-to-list";
import roadToConfig from "@/data/road-to-config.json";
import { sprintKeyFor, toSprintRows, type RoadToSprintData } from "@/lib/rankings/road-to-sprint";
import { ForestNote, RoadToSwitch, SprintNote } from "./RoadToSwitch";

interface RankingConfig {
  type: string;
  label: string;
  typeId: number;
  classes: { id: number; name: string; label: string }[];
}

interface RankingViewProps {
  rankingConfigs: RankingConfig[];
}

function RankBadge({ rank }: { rank: number }) {
  // 上位3のみ tier 色、それ以外は muted な mono アンカー（装飾でなく序列を読ませる）
  const tier =
    rank === 1
      ? "text-yellow-300"
      : rank === 2
        ? "text-slate-300"
        : rank === 3
          ? "text-amber-500"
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
  const [expandedRank, setExpandedRank] = useState<number | null>(null);
  const [hideInactive, setHideInactive] = useState(false);
  const [roadTo, setRoadTo] = useState(false);

  // データキャッシュ: fetch 済みのカテゴリをメモリに保持
  const [cache, setCache] = useState<Record<string, JOERankingEntry[]>>({});
  const [loading, setLoading] = useState(false);

  const dataKey = `${selectedType}:${selectedClass}`;
  const roadToKey = roadToKeyFor(selectedType, selectedClass);
  const sprintKey = sprintKeyFor(selectedType, selectedClass);
  const [sprintData, setSprintData] = useState<RoadToSprintData | null>(null);
  const showForest = roadTo && roadToKey !== null;
  const showSprint = roadTo && sprintKey !== null && sprintData !== null;
  const showRoadTo = showForest || showSprint;
  const latest = cache[dataKey];
  const rankings = useMemo((): JOERankingEntry[] => {
    if (showSprint && sprintKey) return toSprintRows(sprintData.tables[sprintKey]);
    if (!latest) return [];
    return showForest ? toRoadToRows(latest, roadToConfig.window) : latest;
  }, [latest, showForest, showSprint, sprintKey, sprintData]);
  const lineRank = showForest && roadToKey
    ? roadToConfig.lines[roadToKey].rank
    : showSprint && sprintKey
      ? roadToConfig.sprint.lines[sprintKey].rank
      : null;
  const lineName = roadToKey === "WE" || sprintKey === "SW" ? "女子" : "総合";

  // スプリントの Road to の表は切り替えたときに一度だけ読む（ファイルがなければ切り替えを出さない）
  const [sprintMissing, setSprintMissing] = useState(false);
  useEffect(() => {
    if (sprintKey === null || sprintData !== null || sprintMissing) return;
    fetch("/data/road-to-sprint.json")
      .then((r) => (r.ok ? (r.json() as Promise<RoadToSprintData>) : null))
      .then((d) => (d ? setSprintData(d) : setSprintMissing(true)))
      .catch(() => setSprintMissing(true));
  }, [sprintKey, sprintData, sprintMissing]);
  const maxPoints = rankings[0]?.total_points ?? 1;

  const currentConfig = rankingConfigs.find((c) => c.type === selectedType);

  // カテゴリ変更時にデータを fetch
  const fetchData = useCallback(async (type: string, className: string) => {
    const key = `${type}:${className}`;
    if (cache[key]) return; // キャッシュ済み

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
      setLoading(false);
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
  // 今の暫定の線の点数は、絞り込む前の表から出す（検索しても変わらない）
  const lineIdxAll = lineRank === null ? -1 : lineIndex(rankings, lineRank);
  const linePoints = lineIdxAll >= 0 ? rankings[lineIdxAll].total_points : null;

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
              setExpandedRank(null);
              setSearchQuery("");
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              selectedType === config.type
                ? "bg-primary text-white"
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
              onClick={() => { setSelectedClass(cls.name); setExpandedRank(null); }}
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
        <RoadToSwitch on={roadTo} onChange={(v) => { setRoadTo(v); setExpandedRank(null); }} optionLabel={roadToConfig.label}>
          <ForestNote
            lineLabel={`${lineName} ${roadToConfig.lines[roadToKey].rank} 位`}
            finalLine={roadToConfig.lines[roadToKey].final}
          />
        </RoadToSwitch>
      )}
      {sprintKey && sprintData && (
        <RoadToSwitch on={roadTo} onChange={(v) => { setRoadTo(v); setExpandedRank(null); }} optionLabel={sprintData.label}>
          <SprintNote
            lineLabel={`${lineName} ${roadToConfig.sprint.lines[sprintKey].rank} 位`}
            fetchedAt={formatJst(sprintData.generatedAt)}
          />
        </RoadToSwitch>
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
          <p className="mb-3 text-xs text-muted">
            {filtered.length} 人
            {rankings.length !== filtered.length && ` / 全 ${rankings.length} 人`}
          </p>

          {/* エディトリアルなテーブル見出し（太い primary 下線で「表」を明示） */}
          <div className="flex items-center gap-3 border-b-2 border-primary/40 px-2 pb-2 text-[10px] font-medium uppercase tracking-wider text-muted">
            <span className="w-7 text-right">#</span>
            <span className="w-8" />
            <span className="min-w-0 flex-1">選手 / 所属</span>
            <span className="hidden w-48 text-right sm:block">ポイント</span>
            <span className="w-4" />
          </div>

          <div className="divide-y divide-border">
            {filtered.map((entry, idx) => (
              <div key={`${dataKey}:${showRoadTo ? "r" : "l"}:${entry.rank}:${entry.athlete_name}`}>
                <button
                  onClick={() => setExpandedRank(expandedRank === entry.rank ? null : entry.rank)}
                  className={`flex w-full items-center gap-3 px-2 py-2 text-left transition-colors ${
                    expandedRank === entry.rank ? "bg-card-hover" : "hover:bg-card-hover"
                  } ${!entry.is_active ? "opacity-50" : ""}`}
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
                        <span className="flex-shrink-0 rounded bg-white/5 px-1.5 py-0.5 text-[9px] text-muted">対象外</span>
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

                  {expandedRank === entry.rank
                    ? <ChevronUp className="h-4 w-4 flex-shrink-0 text-muted" />
                    : <ChevronDown className="h-4 w-4 flex-shrink-0 text-muted" />
                  }
                </button>

                {expandedRank === entry.rank && (
                  <div className="ml-9 mt-1 rounded-lg border border-border bg-surface p-3">
                    <div className="mb-2 flex items-center gap-2">
                      <BarChart3 className="h-3.5 w-3.5 text-primary" />
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">大会別ポイント</span>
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
                        className="flex items-center gap-1 rounded bg-white/5 px-2.5 py-1 text-[10px] text-muted transition-colors hover:bg-white/10 hover:text-foreground"
                      >
                        <ExternalLink className="h-3 w-3" />
                        JOY で詳細を見る
                      </a>
                    </div>
                  </div>
                )}
                {idx === lineAt && lineRank !== null && (
                  <div className="flex items-center gap-2 py-1.5" role="separator">
                    <div className="h-0.5 flex-1 bg-accent/70" />
                    <span className="whitespace-nowrap text-[11px] font-medium text-accent">
                      ここまで {lineName} {lineRank} 位（今の暫定のボーダー）
                    </span>
                    <div className="h-0.5 flex-1 bg-accent/70" />
                  </div>
                )}
              </div>
            ))}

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

const n0 = (v: number) => v.toLocaleString("ja-JP");

/** Road to の一覧の 1 行: 上位3大会の点と、今の暫定の線との差 */
function GapLine({ entry, line }: { entry: JOERankingEntry; line: number }) {
  const g = rowGap(entry, line);
  const scores = g.top.map(n0).join(" ／ ");
  let gap: React.ReactNode;
  if (g.status === "near") {
    gap = <span className="text-muted">ボーダーと並んでいます（丸めの誤差の範囲）</span>;
  } else if (g.status === "inside") {
    gap = <span className="text-positive">ボーダーの内側（余裕 {n0(g.diff)} 点）</span>;
  } else if (g.needed !== null) {
    gap = (
      <span className="text-accent">
        ボーダーまで {n0(-g.diff)} 点：{g.replaces ? "3 番めを" : "あと 1 大会で"}
        <span className="whitespace-nowrap font-semibold">{n0(g.needed)} 点以上</span>
        {g.replaces ? "の大会に" : ""}
      </span>
    );
  }
  return (
    <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] leading-snug">
      <span className="whitespace-nowrap font-mono tabular-nums text-muted">{scores}</span>
      {gap}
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
function RankDelta({ delta }: { delta?: { mom: number | null; yoy: number | null } }) {
  if (!delta) return null;
  const v = delta.mom ?? delta.yoy;
  if (v == null || v === 0) return null;
  return (
    <span className={`text-[9px] font-mono font-bold tabular-nums ${v > 0 ? "text-positive" : "text-negative"}`} title={`前月比: ${delta.mom ?? "—"} / 前年比: ${delta.yoy ?? "—"}`}>
      {v > 0 ? `↑${v}` : `↓${Math.abs(v)}`}
    </span>
  );
}

/** ポイント変動表示 */
function PointsDelta({ delta }: { delta?: { mom: number | null; yoy: number | null } }) {
  if (!delta) return null;
  const { mom, yoy } = delta;
  if (mom == null && yoy == null) return null;

  const fmt = (v: number) => {
    const s = Math.abs(v).toFixed(1);
    return v > 0 ? `+${s}` : `-${s}`;
  };
  const color = (v: number) =>
    v > 0 ? "text-positive" : v < 0 ? "text-negative" : "text-muted/50";

  return (
    <span className="text-[8px] font-mono tabular-nums">
      {mom != null && (
        <span className={color(mom)} title="前月比">
          {fmt(mom)}
          <span className="text-muted/40">月</span>
        </span>
      )}
      {mom != null && yoy != null && <span className="text-muted/30"> </span>}
      {yoy != null && (
        <span className={color(yoy)} title="前年比">
          {fmt(yoy)}
          <span className="text-muted/40">年</span>
        </span>
      )}
    </span>
  );
}
