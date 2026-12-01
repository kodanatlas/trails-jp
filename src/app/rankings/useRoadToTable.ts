"use client";

import { useEffect, useMemo, useState } from "react";
import type { JOERankingEntry } from "@/lib/scraper/rankings";
import { borderInfo, roadToKeyFor, toRoadToRows, type BorderInfo } from "@/lib/rankings/road-to-list";
import { isWindowClosed, sprintKeyFor, type RoadToSprintData } from "@/lib/rankings/road-to-sprint";
import { loadRoadToSprint } from "@/lib/rankings/road-to-sprint-load";
import roadToConfig from "@/data/road-to-config.json";

// ランキングのページの Road to（全日本 E クラスの出場権の判定用）の表の状態。
// フォレスト: 最新の表を期間内で並べ直す。スプリント: JOY の RoadTo の表をそのまま読む。
// 設計: docs/plans/2026-12-01_e-class-qualification.md

export type SprintLoad = "idle" | "loading" | "ready" | "missing";

export function useRoadToTable(type: string, className: string, latest: JOERankingEntry[] | undefined, on: boolean) {
  const roadToKey = roadToKeyFor(type, className);
  const sprintKey = sprintKeyFor(type, className);
  const [sprintData, setSprintData] = useState<RoadToSprintData | null>(null);
  const [sprintLoad, setSprintLoad] = useState<SprintLoad>("idle");

  // スプリントの Road to の表は、エリートスプリントを開いたときに一度だけ読む
  useEffect(() => {
    if (sprintKey === null || sprintLoad !== "idle") return;
    setSprintLoad("loading"); // eslint-disable-line react-hooks/set-state-in-effect
    loadRoadToSprint().then((d) => {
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
  const sprintClosed = isWindowClosed(sprintEnd, new Date());

  return { roadToKey, sprintKey, sprintData, sprintLoad, active, rows, lineRank, lineName, border, sprintClosed };
}
