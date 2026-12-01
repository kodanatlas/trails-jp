"use client";

import { useEffect, useMemo, useState } from "react";
import { Flag } from "lucide-react";
import { buildRoadToView, type RoadToData } from "@/lib/rankings/road-to-data";
import { buildSprintView, isWindowClosed, type RoadToSprintData } from "@/lib/rankings/road-to-sprint";
import { loadRoadToSprint } from "@/lib/rankings/road-to-sprint-load";
import config from "@/data/road-to-config.json";
import { RoadToForestSection } from "./RoadToForestSection";
import { RoadToSprintSection } from "./RoadToSprintSection";

// 全日本 E クラス出場権（日本ランキングによる資格）の目安。ミドル・ロング（フォレスト）とスプリントの 2 段。
// 設計: docs/plans/2026-12-01_e-class-qualification.md

let forestCache: Promise<RoadToData | null> | null = null;

function loadRoadTo(): Promise<RoadToData | null> {
  if (!forestCache) {
    forestCache = fetch("/data/road-to.json")
      .then((r) => (r.ok ? (r.json() as Promise<RoadToData>) : null))
      .catch(() => null);
  }
  return forestCache;
}

const SPRINT_RANKS = { SO: config.sprint.lines.SO.rank, SW: config.sprint.lines.SW.rank };

export function RoadToCard({ name }: { name: string }) {
  // 2 つの表がそろってから描く（片方ずつ届いてカードが伸び縮みしないように）
  const [loaded, setLoaded] = useState<{ forest: RoadToData | null; sprint: RoadToSprintData | null } | null>(null);
  const forest = loaded?.forest ?? null;
  const sprint = loaded?.sprint ?? null;

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadRoadTo(), loadRoadToSprint()]).then(([f, s]) => {
      if (!cancelled) setLoaded({ forest: f, sprint: s });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const forestView = useMemo(() => (forest ? buildRoadToView(forest, name) : null), [forest, name]);
  const sprintView = useMemo(() => (sprint ? buildSprintView(sprint, name, SPRINT_RANKS) : null), [sprint, name]);
  if (!forestView && !sprintView) return null;

  return (
    <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="road-to-heading">
      <h3 id="road-to-heading" className="flex items-center gap-1.5 text-sm font-semibold">
        <Flag className="h-4 w-4 text-primary" aria-hidden />
        全日本 E クラス出場権の目安
      </h3>
      <p className="mt-1 text-xs text-muted">日本ランキング（Road to）による資格の目安です。</p>

      <div className="mt-3 divide-y divide-border">
        {forest && forestView && (
          <div className="pb-4">
            <RoadToForestSection data={forest} view={forestView} name={name} />
          </div>
        )}
        {sprint && sprintView && (
          <div className={forestView ? "pt-4" : undefined}>
            <RoadToSprintSection
              data={sprint}
              view={sprintView}
              name={name}
              closed={isWindowClosed(sprint.window.end, new Date())}
            />
          </div>
        )}
      </div>

      <ul className="mt-4 list-disc space-y-0.5 border-t border-border pl-4 pt-3 text-xs text-muted">
        <li>
          強化選手・前年の全日本の順位・公認大会での成績・インカレなど、ほかの資格は含みません。競技者登録者に限られます。
        </li>
        <li>
          資格は{" "}
          <a href={config.sources.list} target="_blank" rel="noopener noreferrer" className="text-primary underline">
            JOA の資格者名簿
          </a>
          と大会要項が正です（
          <a href={config.sources.qualification} target="_blank" rel="noopener noreferrer" className="text-primary underline">
            出場資格規則
          </a>
          ・
          <a href={config.sources.ranking} target="_blank" rel="noopener noreferrer" className="text-primary underline">
            日本ランキング規則
          </a>
          ）。
        </li>
      </ul>
    </section>
  );
}
