"use client";

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { CHEER_ENABLED } from "@/lib/feature-flags";
import { Search, User, Users, GitCompareArrows, Heart, Loader2, ArrowLeft } from "lucide-react";
import type { AthleteIndex, ClubIndex, AthleteSummary } from "@/lib/analysis/types";
import { AthleteDetail } from "./AthleteDetail";
import { ClubAnalysis } from "./ClubAnalysis";
import { CompareAthletes, COMPARE_COLORS } from "./CompareAthletes";
import type { CompareEntry } from "./CompareAthletes";
import { AthleteDistribution } from "./DistributionCharts";
import { SupportTab } from "./SupportTab";
import { FullText } from "@/components/FullText";

type Tab = "athlete" | "clubs" | "compare" | "support";

/**
 * 選手選択と URL を同期する（key = 空白除去名）。
 * 選択中はシェア可能な正規 URL /a/<key>（SSR 選手ページ）をアドレスバーに表示し、
 * 解除時は /analysis に戻す。/a/<key> のままリロードするとサーバーレンダリングの
 * 選手ページへ着地する（意図した挙動）。
 * 第1引数に history.state を渡して既存の popstate 状態機械（pushState/replaceState の
 * state オブジェクト）を壊さないこと。
 * ?tab= は初期表示専用の深リンク（トップ「今週の応援」等）なので、ユーザーが
 * タブ切替や選手選択で操作を始めたら常に除去する（リロード時の意図しないタブ復元を防ぐ）。
 */
function syncAthleteUrl(key: string | null) {
  if (key) {
    history.replaceState(history.state, "", `/a/${encodeURIComponent(key)}`);
    return;
  }
  const url = new URL(window.location.href);
  url.pathname = "/analysis";
  url.searchParams.delete("athlete");
  url.searchParams.delete("tab");
  url.searchParams.delete("vs");
  url.searchParams.delete("fp");
  history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

const allTabs: { id: Tab; label: string; icon: typeof User }[] = [
  { id: "athlete", label: "選手分析", icon: User },
  { id: "clubs", label: "クラブ", icon: Users },
  { id: "compare", label: "比較", icon: GitCompareArrows },
  { id: "support", label: "応援", icon: Heart },
];
// 応援機能は一旦非表示（2026-12-01 本人指示）。戻すときは CHEER_ENABLED を true に
const tabs = allTabs.filter((t) => CHEER_ENABLED || t.id !== "support");

export function AnalysisHub() {
  const [activeTab, setActiveTab] = useState<Tab>("athlete");
  const [athleteIndex, setAthleteIndex] = useState<AthleteIndex | null>(null);
  const [clubIndex, setClubIndex] = useState<ClubIndex | null>(null);
  const [loading, setLoading] = useState(true);

  // 選手検索
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedAthlete, setSelectedAthlete] = useState<AthleteSummary | null>(null);

  // 他タブから選手へ遷移した場合の戻り先
  const [fromClub, setFromClub] = useState<string | null>(null);
  const [fromSupport, setFromSupport] = useState(false);

  // 比較用
  const [compareEntries, setCompareEntries] = useState<CompareEntry[]>([
    { id: "1", athlete: null, color: COMPARE_COLORS[0] },
    { id: "2", athlete: null, color: COMPARE_COLORS[1] },
  ]);

  const initialAthleteHandled = useRef(false);
  // popstate（進む/戻る）で選手を復元するために index を ref でも保持する
  const athleteIndexRef = useRef<AthleteIndex | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/data/athlete-index.json").then((r) => r.json()),
      fetch("/data/club-stats.json").then((r) => r.json()),
    ]).then(([ai, ci]) => {
      setAthleteIndex(ai);
      athleteIndexRef.current = ai;
      setClubIndex(ci);
      setLoading(false);

      // URLパラメータから選手を自動選択（ランキングページからの遷移等）
      if (!initialAthleteHandled.current) {
        const params = new URLSearchParams(window.location.search);
        const athleteParam = params.get("athlete");
        let athleteOpened = false;
        if (athleteParam && ai?.athletes) {
          const summary = ai.athletes[athleteParam];
          if (summary) {
            setSelectedAthlete(summary);
            setSearchQuery(athleteParam);
            setActiveTab("athlete");
            athleteOpened = true;
            syncAthleteUrl(athleteParam); // 旧形式リンクのアドレスバーも正規 URL /a/<key> に正規化
          }
        }
        // ?q= 検索プリフィル（トップ hero の選手検索から）。?athlete= が優先。
        // 完全一致（キー=空白除去名）ならワンクリック省略して選手を直接開く
        const qParam = params.get("q");
        if (!athleteOpened && qParam) {
          const exact = ai?.athletes?.[qParam.replace(/\s+/g, "")];
          if (exact) {
            setSelectedAthlete(exact);
            athleteOpened = true;
            syncAthleteUrl(qParam.replace(/\s+/g, ""));
          }
          setSearchQuery(qParam);
          setActiveTab("athlete");
        }
        // アドレスバーが /a/<key> のまま本ハブが描画された場合（ハブで選手を開いた後に別ページへ
        // 移動し「戻る」で帰ってきた等。syncAthleteUrl が URL だけ /a/<key> に書き換えているため）は
        // その選手を開き直す。URL はそのまま（?vs= 等の対戦成績の状態を保持するため正規化しない）。
        const pathMatch = window.location.pathname.match(/^\/a\/([^/]+)\/?$/);
        if (!athleteOpened && pathMatch && ai?.athletes) {
          const key = decodeURIComponent(pathMatch[1]).replace(/\s+/g, "");
          const summary = ai.athletes[key];
          if (summary) {
            setSelectedAthlete(summary);
            setSearchQuery(key);
            setActiveTab("athlete");
            athleteOpened = true;
          }
        }
        // ?tab= 深リンク（トップ「今週の応援」→応援タブ等）。?athlete= が優先
        const tabParam = params.get("tab");
        if (!athleteOpened && tabParam && tabs.some((t) => t.id === tabParam)) {
          setActiveTab(tabParam as Tab);
        }
        initialAthleteHandled.current = true;
      }
    }).catch(() => setLoading(false));
  }, []);

  // ブラウザ戻るボタン対応
  const handlePopState = useCallback((e: PopStateEvent) => {
    const state = e.state;
    if (state?.tab === "clubs" && state?.club) {
      setActiveTab("clubs");
      setFromClub(state.club);
      setFromSupport(false);
      setSelectedAthlete(null);
      setSearchQuery("");
    } else if (CHEER_ENABLED && state?.tab === "support") {
      setActiveTab("support");
      setFromSupport(false);
      setFromClub(null);
      setSelectedAthlete(null);
      setSearchQuery("");
    } else if (
      state?.tab === "athlete" &&
      state?.athlete &&
      athleteIndexRef.current?.athletes[state.athlete]
    ) {
      // 進むボタンで選手エントリに戻ったとき、選手表示を復元する（URL は /a/<key> のため空ハブだと不整合）
      setActiveTab("athlete");
      setSelectedAthlete(athleteIndexRef.current.athletes[state.athlete]);
      setSearchQuery(state.athlete);
      setFromClub(state.fromClub ?? null);
      setFromSupport(!!state.fromSupport);
    } else if (state?.tab) {
      setActiveTab(state.tab);
      setSelectedAthlete(null);
      setSearchQuery("");
      setFromClub(null);
      setFromSupport(false);
    }
  }, []);

  useEffect(() => {
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [handlePopState]);

  const searchResults = useMemo(() => {
    if (!athleteIndex || !searchQuery) return [];
    const isAsciiOnly = /^[\x00-\x7F]+$/.test(searchQuery);
    if (isAsciiOnly && searchQuery.length < 2) return [];
    const q = searchQuery.toLowerCase();
    return Object.values(athleteIndex.athletes)
      .filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.clubs.some((c) => c.toLowerCase().includes(q))
      )
      .sort((a, b) => a.bestRank - b.bestRank)
      .slice(0, 20);
  }, [athleteIndex, searchQuery]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
        <span className="ml-2 text-sm text-muted">データを読み込み中...</span>
      </div>
    );
  }

  if (!athleteIndex || !clubIndex) {
    return (
      <div className="rounded-lg border border-border bg-card py-16 text-center text-sm text-muted">
        分析データの読み込みに失敗しました
      </div>
    );
  }

  return (
    <div>
      {/* Tab Bar */}
      <div className="mb-5 flex gap-1.5">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              setSelectedAthlete(null);
              setSearchQuery("");
              setFromClub(null);
              setFromSupport(false);
              syncAthleteUrl(null);
            }}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === tab.id
                ? "bg-primary text-background"
                : "border border-border text-muted hover:text-foreground"
            }`}
          >
            <tab.icon className="h-3.5 w-3.5" />
            {tab.label}
          </button>
        ))}
      </div>

      {/* Athlete Tab */}
      {activeTab === "athlete" && (
        <div>
          {/* 補正済みポイントの補足（今回の変更点） */}
          <div className="mb-4 rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs leading-relaxed text-muted">
            ポイントは
            <span className="font-semibold text-foreground">「補正済みポイント」</span>
            です。直近1年の各大会をフォレスト基準に補正し、フォレスト／スプリント混在で
            <span className="font-semibold text-foreground">上位3大会を合計</span>
            しています。
            <span className="font-semibold text-foreground">2026年11月にスプリントの補正を見直しました</span>
            （同じ選手でのフォレストとの差を実測し、水準ごとに約190〜340点を差し引く。女子の大会二重計上も修正）。
            <a href="/docs/analysis-system#adjusted" className="ml-1 underline hover:text-foreground">
              補正の考え方
            </a>
          </div>
          {/* Search */}
          <div className="relative mb-4">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              type="text"
              placeholder="選手名またはクラブ名で検索..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (selectedAthlete) syncAthleteUrl(null); // 選手解除時は ?athlete を除去
                setSelectedAthlete(null);
              }}
              className="w-full rounded-lg border border-border bg-surface py-2 pl-8 pr-3 text-sm outline-none focus:border-primary"
            />
          </div>

          {/* Search Results */}
          {searchQuery.length >= 1 && !selectedAthlete && searchResults.length >= 0 && (
            <div className="mb-4 space-y-1">
              {searchResults.length === 0 && (
                <p className="py-8 text-center text-sm text-muted">該当する選手がいません</p>
              )}
              {searchResults.map((a) => (
                <button
                  key={a.name}
                  onClick={() => {
                    setSelectedAthlete(a);
                    setSearchQuery(a.name);
                    syncAthleteUrl(a.name);
                  }}
                  className="flex w-full items-center gap-3 rounded-lg border border-border bg-card p-3 text-left transition-all hover:border-primary/30 hover:bg-card-hover"
                >
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                    {a.bestRank}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{a.name}</p>
                    <FullText as="p" className="truncate text-xs text-muted">{a.clubs.join(" / ")}</FullText>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm font-bold text-primary">
                      {(a.adjustedPoints ?? a.avgTotalPoints).toLocaleString(undefined, { maximumFractionDigits: 1 })}
                    </p>
                    <p className="text-[11px] text-muted">補正済み・{a.appearances.length}カテゴリ</p>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Athlete Detail */}
          {selectedAthlete && (
            <>
              {fromClub && (
                <button
                  onClick={() => {
                    history.back();
                  }}
                  className="mb-3 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted transition-colors hover:bg-card hover:text-foreground"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {fromClub} に戻る
                </button>
              )}
              {fromSupport && (
                <button
                  onClick={() => {
                    history.back();
                  }}
                  className="mb-3 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted transition-colors hover:bg-card hover:text-foreground"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  応援に戻る
                </button>
              )}
              <AthleteDetail summary={selectedAthlete} athleteIndex={athleteIndex} />
            </>
          )}

          {/* Distribution chart (shown when no search or when athlete selected) */}
          {(!searchQuery || selectedAthlete) && (
            <div className="mt-4">
              <AthleteDistribution
                athleteIndex={athleteIndex}
                selectedAthlete={selectedAthlete}
              />
            </div>
          )}
        </div>
      )}

      {/* Clubs Tab */}
      {activeTab === "clubs" && (
        <ClubAnalysis
          clubIndex={clubIndex}
          athleteIndex={athleteIndex}
          initialExpandedClub={fromClub}
          onSelectAthlete={(name, clubName) => {
            const athlete = athleteIndex.athletes[name];
            if (athlete) {
              // 戻る先としてクラブタブの状態を履歴に記録
              history.replaceState({ tab: "clubs", club: clubName }, "");
              history.pushState({ tab: "athlete", athlete: name, fromClub: clubName }, "");
              syncAthleteUrl(name); // pushState 直後なので新エントリの URL のみ更新（state は保持）
              setFromClub(clubName ?? null);
              setActiveTab("athlete");
              setSearchQuery(name);
              setSelectedAthlete(athlete);
              window.scrollTo({ top: 0 });
            }
          }}
        />
      )}

      {/* Compare Tab */}
      {activeTab === "compare" && (
        <CompareAthletes
          athleteIndex={athleteIndex}
          entries={compareEntries}
          onEntriesChange={setCompareEntries}
        />
      )}

      {/* Support Tab */}
      {CHEER_ENABLED && activeTab === "support" && (
        <SupportTab
          athleteIndex={athleteIndex}
          onSelectAthlete={(athlete) => {
            history.replaceState({ tab: "support" }, "");
            history.pushState({ tab: "athlete", athlete: athlete.name, fromSupport: true }, "");
            syncAthleteUrl(athlete.name); // pushState 直後なので新エントリの URL のみ更新（state は保持）
            setFromSupport(true);
            setFromClub(null);
            setActiveTab("athlete");
            setSearchQuery(athlete.name);
            setSelectedAthlete(athlete);
            window.scrollTo({ top: 0 });
          }}
        />
      )}
    </div>
  );
}
