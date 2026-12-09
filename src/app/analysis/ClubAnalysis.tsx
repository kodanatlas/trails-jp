"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { Search, ChevronDown, ChevronUp, Users, TrendingUp, TrendingDown, Minus } from "lucide-react";
import type { AthleteIndex, ClubIndex, ClubProfile, ClubMember, ClubDelta } from "@/lib/analysis/types";
import { typeLabel } from "@/lib/analysis/utils";
import { FullText } from "@/components/FullText";
import { ClubDistribution } from "./DistributionCharts";
import { momLabel } from "@/lib/analysis/snapshot-keys";

type SortKey = "members" | "avgPoints" | "active";

const INITIAL_SHOW = 5;

interface Props {
  clubIndex: ClubIndex;
  athleteIndex: AthleteIndex;
  onSelectAthlete?: (name: string, clubName?: string) => void;
  initialExpandedClub?: string | null;
}

const typeBadgeColors: Record<string, string> = {
  sprinter: "bg-blue-500/15 text-blue-400",
  forester: "bg-green-500/15 text-green-400",
  allrounder: "bg-purple-500/15 text-purple-400",
  unknown: "bg-white/10 text-muted",
};

const DEFAULT_MIN_MEMBERS = 5;

export function ClubAnalysis({ clubIndex, onSelectAthlete, initialExpandedClub }: Props) {
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("avgPoints");
  const [minMembers, setMinMembers] = useState(DEFAULT_MIN_MEMBERS);
  const [expandedClub, setExpandedClub] = useState<string | null>(initialExpandedClub ?? null);
  const expandedRef = useRef<HTMLDivElement>(null);
  const maxMembers = useMemo(() => Math.max(...Object.values(clubIndex.clubs).map((c) => c.memberCount)), [clubIndex]);

  // 展開クラブが変わったとき、そのクラブカードが画面上部に来るようスクロール
  useEffect(() => {
    if (expandedClub && expandedRef.current) {
      // レンダー完了を待ってからスクロール（上部に余白を残す）
      requestAnimationFrame(() => {
        const el = expandedRef.current;
        if (!el) return;
        const top = el.getBoundingClientRect().top + window.scrollY - 80;
        window.scrollTo({ top, behavior: "smooth" });
      });
    }
  }, [expandedClub]);

  const clubs = useMemo(() => {
    let list = Object.values(clubIndex.clubs);

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      list = list.filter((c) =>
        c.name.toLowerCase().includes(q) ||
        c.members.some((m) => m.name.toLowerCase().includes(q))
      );
    }

    // 平均点ソート時のみ人数フィルタ適用
    if (sortBy === "avgPoints") {
      list = list.filter((c) => c.memberCount >= minMembers);
    }

    list.sort((a, b) => {
      switch (sortBy) {
        case "members": return b.memberCount - a.memberCount;
        case "avgPoints": return b.avgPoints - a.avgPoints;
        case "active": return b.activeCount - a.activeCount;
      }
    });

    return list;
  }, [clubIndex, searchQuery, sortBy, minMembers]);

  return (
    <div>
      {/* Distribution chart */}
      <div className="mb-4">
        <ClubDistribution clubIndex={clubIndex} expandedClub={expandedClub} minMembers={sortBy === "avgPoints" ? minMembers : 2} />
      </div>

      {/* Search + Sort */}
      <div className="mb-4 flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            type="text"
            placeholder="クラブ名・選手名で検索..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-lg border border-border bg-surface py-2 pl-8 pr-3 text-sm outline-none focus:border-primary"
          />
        </div>
        <div className="flex gap-1">
          {([
            { key: "members" as SortKey, label: "人数" },
            { key: "active" as SortKey, label: "アクティブ" },
            { key: "avgPoints" as SortKey, label: "平均点" },
          ]).map((s) => (
            <button
              key={s.key}
              onClick={() => setSortBy(s.key)}
              className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                sortBy === s.key
                  ? "bg-primary/20 text-primary"
                  : "text-muted hover:text-foreground"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Min members slider (平均点ソート時のみ) */}
      {sortBy === "avgPoints" && (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2">
          <span className="text-[10px] text-muted whitespace-nowrap hidden sm:inline">所属人数フィルタ</span>
          <span className="text-[10px] text-muted whitespace-nowrap sm:hidden leading-tight text-center">所属人数<br />フィルタ</span>
          <div className="relative flex-1">
            <input
              type="range"
              min={1}
              max={Math.min(maxMembers, 50)}
              value={minMembers}
              onChange={(e) => setMinMembers(Number(e.target.value))}
              className="w-full accent-primary"
            />
            <div className="mt-0.5 flex justify-between text-[8px] text-muted/50">
              <span>1</span>
              <span>10</span>
              <span>20</span>
              <span>30</span>
              <span>40</span>
              <span>50</span>
            </div>
          </div>
          <span className="w-12 text-right font-mono text-xs font-bold text-primary">{minMembers}名〜</span>
        </div>
      )}

      <p className="mb-3 text-xs text-muted">
        {clubs.length} クラブ{clubs.length !== Object.keys(clubIndex.clubs).length && ` / 全 ${Object.keys(clubIndex.clubs).length} クラブ`}
      </p>

      {/* Club List */}
      <div className="space-y-1.5">
        {clubs.map((club) => (
          <div key={club.name} ref={expandedClub === club.name ? expandedRef : undefined}>
            <ClubCard
              club={club}
              isExpanded={expandedClub === club.name}
              onToggle={() => {
                const next = expandedClub === club.name ? null : club.name;
                setExpandedClub(next);
              }}
              onSelectAthlete={onSelectAthlete}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function ClubCard({
  club,
  isExpanded,
  onToggle,
  onSelectAthlete,
}: {
  club: ClubProfile;
  isExpanded: boolean;
  onToggle: () => void;
  onSelectAthlete?: (name: string, clubName?: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const totalType = club.forestCount + club.sprintCount;

  const visibleMembers = showAll
    ? club.members
    : club.members.slice(0, INITIAL_SHOW);
  const hasMore = club.members.length > INITIAL_SHOW;

  return (
    <div>
      <button
        onClick={onToggle}
        className={`flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-all ${
          isExpanded
            ? "border-primary/30 bg-card-hover"
            : "border-border bg-card hover:border-primary/20 hover:bg-card-hover"
        }`}
      >
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10">
          <Users className="h-4 w-4 text-primary" />
        </div>

        <div className="min-w-0 flex-1">
          <FullText as="p" className="truncate text-sm font-semibold">{club.name}</FullText>
          <p className="text-[10px] text-muted">
            {/* 「人数（増減）」と「アクティブ 人数（増減）」をそれぞれひとかたまりで折り返す */}
            <span className="whitespace-nowrap">{club.memberCount}名<DeltaInline delta={club.delta?.memberCount} /></span>
            {" · "}
            <span className="whitespace-nowrap">アクティブ {club.activeCount}名<DeltaInline delta={club.delta?.activeCount} /></span>
          </p>
        </div>

        {/* Type distribution mini bar */}
        {totalType > 0 && (
          <div className="hidden w-20 sm:block">
            <div className="flex h-1.5 overflow-hidden rounded-full">
              <div
                className="bg-green-500/60"
                style={{ width: `${(club.forestCount / totalType) * 100}%` }}
              />
              <div
                className="bg-blue-500/60"
                style={{ width: `${(club.sprintCount / totalType) * 100}%` }}
              />
            </div>
            <div className="mt-0.5 flex justify-between text-[8px] text-muted">
              <span>F</span>
              <span>S</span>
            </div>
          </div>
        )}

        <span className="text-right">
          <span className="font-mono text-sm font-bold text-primary">
            {club.avgPoints.toLocaleString(undefined, { maximumFractionDigits: 1 })}
          </span>
          {club.delta?.avgPoints && (
            <span className="block">
              <DeltaInlineDecimal delta={club.delta.avgPoints} />
            </span>
          )}
        </span>

        {isExpanded ? (
          <ChevronUp className="h-4 w-4 flex-shrink-0 text-muted" />
        ) : (
          <ChevronDown className="h-4 w-4 flex-shrink-0 text-muted" />
        )}
      </button>

      {isExpanded && (
        <div className="ml-11 mt-1 rounded-lg border border-border bg-surface p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">
              メンバー ({club.members.length}名)
            </span>
            <div className="flex gap-4 text-[10px] text-muted">
              <span className="flex items-center gap-1">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-green-400" /> Forest {club.forestCount}
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-blue-400" /> Sprint {club.sprintCount}
              </span>
            </div>
          </div>

          {/* Column headers */}
          <div className="flex items-center gap-1.5 px-2 pb-1 text-[9px] font-semibold uppercase tracking-wider text-muted/60">
            <span className="w-7 flex-shrink-0 text-center">順位</span>
            <span className="min-w-0 flex-1">名前</span>
            <span className="flex-shrink-0 w-12 text-center">特性</span>
            <span className="w-10 flex-shrink-0 text-right">調子</span>
            <span className="hidden w-8 flex-shrink-0 text-center sm:block">安定</span>
            <span className="hidden w-8 flex-shrink-0 text-right sm:block">大会</span>
            <span className="w-14 flex-shrink-0 text-right">ポイント</span>
          </div>

          <div className="space-y-1">
            {visibleMembers.map((m) => (
              <MemberRow key={m.name} member={m} onSelect={(name) => onSelectAthlete?.(name, club.name)} />
            ))}
          </div>

          {hasMore && (
            <button
              onClick={() => setShowAll(!showAll)}
              className="mt-2 flex w-full items-center justify-center gap-1 rounded bg-white/[0.03] py-1.5 text-[11px] font-medium text-muted transition-colors hover:bg-white/[0.06] hover:text-foreground"
            >
              {showAll ? (
                <>
                  <ChevronUp className="h-3 w-3" />
                  上位{INITIAL_SHOW}名のみ表示
                </>
              ) : (
                <>
                  <ChevronDown className="h-3 w-3" />
                  残り{club.members.length - INITIAL_SHOW}名を表示
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function MemberRow({ member: m, onSelect }: { member: ClubMember; onSelect?: (name: string) => void }) {
  return (
    <button
      onClick={() => onSelect?.(m.name)}
      className="flex w-full items-center gap-1.5 rounded bg-white/[0.03] p-2 text-left transition-colors hover:bg-white/[0.08]">
      {/* Rank */}
      <span className="w-7 flex-shrink-0 text-center text-xs font-bold text-primary">
        {m.bestRank}
      </span>

      {/* Name + class */}
      <div className="min-w-0 flex-1">
        <span className="truncate text-sm">{m.name}</span>
        <span className="ml-1.5 text-[9px] text-muted">{m.className}</span>
      </div>

      {/* Type badge */}
      <span className={`flex-shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${typeBadgeColors[m.athleteType]}`}>
        {typeLabel(m.athleteType)}
      </span>

      {/* Recent form arrow */}
      <span className="flex w-10 flex-shrink-0 items-center justify-end gap-0.5">
        {m.recentForm > 3 ? (
          <TrendingUp className="h-3 w-3 text-green-400" />
        ) : m.recentForm < -3 ? (
          <TrendingDown className="h-3 w-3 text-red-400" />
        ) : (
          <Minus className="h-3 w-3 text-muted/50" />
        )}
        <span className={`text-[9px] font-mono font-bold ${
          m.recentForm > 3 ? "text-green-400" : m.recentForm < -3 ? "text-red-400" : "text-muted/50"
        }`}>
          {m.recentForm > 0 ? "+" : ""}{m.recentForm}%
        </span>
      </span>

      {/* Consistency */}
      <span className="hidden w-8 flex-shrink-0 sm:block" title="安定性">
        {m.eventCount < 2 ? (
          <span className="text-[9px] text-muted/40">—</span>
        ) : (
          <span className={`text-[9px] font-mono font-bold ${
            m.consistency >= 70 ? "text-green-400" : m.consistency >= 40 ? "text-yellow-400/80" : "text-red-400/70"
          }`}>
            {m.consistency}
          </span>
        )}
      </span>

      {/* Event count */}
      <span className="hidden w-8 flex-shrink-0 text-right text-[9px] text-muted sm:block" title="大会数">
        {m.eventCount}大会
      </span>

      {/* Points（補正済み） */}
      <span
        className="w-14 flex-shrink-0 text-right font-mono text-xs font-bold text-primary"
        title="補正済みポイント"
      >
        {(m.adjustedPoints ?? m.avgTotalPoints).toLocaleString(undefined, { maximumFractionDigits: 1 })}
      </span>
    </button>
  );
}

/** 前月比/前年比のインライン表示 (例: (前月比 +2 / 前年比 +5))。ラベルを先に置き、数字と月がつながって読めないようにする */
function DeltaLabel({ mom, yoy, momFrom, decimal }: { mom?: number | null; yoy?: number | null; momFrom?: string; decimal?: boolean }) {
  if (mom == null && yoy == null) return null;

  const fmt = (v: number) => {
    const s = decimal ? Math.abs(v).toFixed(1) : String(Math.abs(v));
    return v > 0 ? `+${s}` : v < 0 ? `-${s}` : "±0";
  };
  const color = (v: number) =>
    v > 0 ? "text-green-400" : v < 0 ? "text-red-400" : "text-muted/50";

  return (
    <span className="ml-1 whitespace-nowrap font-mono text-[8px]">
      (
      {mom != null && <><span className="text-muted/50">{momLabel(momFrom)}比 </span><span className={color(mom)}>{fmt(mom)}</span></>}
      {mom != null && yoy != null && <span className="text-muted/30"> / </span>}
      {yoy != null && <><span className="text-muted/50">前年比 </span><span className={color(yoy)}>{fmt(yoy)}</span></>}
      )
    </span>
  );
}

function DeltaInline({ delta }: { delta?: ClubDelta }) {
  if (!delta) return null;
  return <DeltaLabel mom={delta.mom} yoy={delta.yoy} momFrom={delta.momFrom} />;
}

function DeltaInlineDecimal({ delta }: { delta?: ClubDelta }) {
  if (!delta) return null;
  return <DeltaLabel mom={delta.mom} yoy={delta.yoy} momFrom={delta.momFrom} decimal />;
}
