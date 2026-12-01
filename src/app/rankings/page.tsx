import type { Metadata } from "next";
import { RANKING_CONFIGS, RANKING_CONFIGS_FULL } from "@/lib/scraper/rankings";
import { RankingView } from "./RankingView";
import { RankingsTabs } from "./RankingsTabs";
import { RookieLeagueView } from "./RookieLeagueView";
import rankingsMeta from "@/data/rankings-meta.json";

export const metadata: Metadata = {
  title: "ランキング",
  description: "JOYと連携したオリエンテーリング日本ランキングと、競技2年目までのルーキーリーグ（Bクラス）。",
};

// 画面に出す表: 年齢別（無差別）に加え、エリートフォレスト（Road to の切り替えつき）とエリートスプリント
const VIEW_CONFIGS = [
  ...RANKING_CONFIGS.slice(0, 1),
  ...RANKING_CONFIGS_FULL.filter((c) => c.type === "elite_forest"),
  ...RANKING_CONFIGS.slice(1),
  ...RANKING_CONFIGS_FULL.filter((c) => c.type === "elite_sprint"),
];

export default function RankingsPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <div className="mb-1 flex items-center gap-2">
        <h1 className="text-2xl font-bold">ランキング</h1>
        <span className="rounded bg-accent/20 px-2 py-0.5 text-[10px] font-medium text-accent">
          JOY 連携
        </span>
      </div>
      <p className="mb-6 text-xs text-muted">
        JOY のランキングを週次で手動取込。最終更新: {rankingsMeta.generatedAtJst} JST
      </p>
      <RankingsTabs joy={<RankingView rankingConfigs={VIEW_CONFIGS} />} rookie={<RookieLeagueView />} />
    </div>
  );
}
