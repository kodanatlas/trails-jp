"use client";

import { useEffect, useMemo, useState } from "react";
import type { JOERankingEntry } from "@/lib/scraper/rankings";
import { borderInfo, roadToKeyFor, toRoadToRows, type BorderInfo } from "@/lib/rankings/road-to-list";
import { sprintKeyFor, type RoadToSprintData } from "@/lib/rankings/road-to-sprint";
import roadToConfig from "@/data/road-to-config.json";

// ランキングのページの Road to（全日本 E クラスの出場権の判定用）の表の状態。
// フォレスト: 最新の表を期間内で並べ直す。スプリント: JOY の RoadTo の表をそのまま読む。
// 設計: docs/plans/2026-12-01_e-class-qualification.md

export type SprintLoad = "idle" | "loading" | "ready" | "missing";

let sprintCache: Promise<RoadToSprintData | null> | null = null;

function loadSprint(): Promise<RoadToSprintData | null> {
  if (!sprintCache) {
    sprintCache = fetch("/data/road-to-sprint.json")
      .then((r) => (r.ok ? (r.json() as Promise<RoadToSprintData>) : null))
      .catch(() => null);
  }
  return sprintCache;
}

/** JST の今日（YYYY-MM-DD） */
function todayJst(now: Date): string {
  return new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

export function useRoadToTable(type: string, className: string, latest: JOERankingEntry[] | undefined, on: boolean) {
  const roadToKey = roadToKeyFor(type, className);
  const sprintKey = sprintKeyFor(type, className);
  const [sprintData, setSprintData] = useState<RoadToSprintData | null>(null);
  const [sprintLoad, setSprintLoad] = useState<SprintLoad>("idle");

  // スプリントの Road to の表は、エリートスプリントを開いたときに一度だけ読む
  useEffect(() => {
    if (sprintKey === null || sprintLoad !== "idle") return;
    setSprintLoad("loading"); // eslint-disable-line react-hooks/set-state-in-effect
    loadSprint().then((d) => {
      setSprintData(d);
      setSprintLoad(d ? "ready" : "missing");
    });
  }, [sprintKey, sprintLoad]);

  const showForest = on && roadToKey !== null;
  const showSprint = on && sprintKey !== null && sprintData !== null;
  const active = showForest || showSprint;

  const rows = useMemo((): JOERankingEntry[] => {
    if (showSprint && sprintKey && sprintData) return sprintData.tables[sprintKey];
    if (!latest) return [];
    return showForest ? toRoadToRows(latest, roadToConfig.window) : latest;
  }, [latest, showForest, showSprint, sprintKey, sprintData]);

  const lineRank = showForest && roadToKey
    ? roadToConfig.lines[roadToKey].rank
    : showSprint && sprintKey
      ? roadToConfig.sprint.lines[sprintKey].rank
      : null;
  const lineName = roadToKey === "WE" || sprintKey === "SW" ? "女子" : "総合";
  // ボーダーの点は絞り込む前の表から出す（検索しても変わらない）
  const border: BorderInfo | null = lineRank === null ? null : borderInfo(rows, lineRank);
  const sprintEnd = roadToConfig.sprint.window.end;
  const sprintClosed = sprintEnd !== null && todayJst(new Date()) > sprintEnd;

  return { roadToKey, sprintKey, sprintData, sprintLoad, active, rows, lineRank, lineName, border, sprintClosed };
}
