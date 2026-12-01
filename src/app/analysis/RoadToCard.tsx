"use client";

import { useEffect, useMemo, useState } from "react";
import { Flag } from "lucide-react";
import Link from "@/components/AppLink";
import { normalizeNameKey } from "@/lib/name-key";
import {
  STALE_DAYS,
  buildRoadToView,
  daysSince,
  formatJstDate,
  type LineView,
  type RoadToData,
} from "@/lib/rankings/road-to-data";
import config from "@/data/road-to-config.json";

// 全日本 E クラス出場権（日本ランキングによる資格）の目安。設計: docs/plans/2026-12-01_e-class-qualification.md

let cache: Promise<RoadToData | null> | null = null;

function loadRoadTo(): Promise<RoadToData | null> {
  if (!cache) {
    cache = fetch("/data/road-to.json")
      .then((r) => (r.ok ? (r.json() as Promise<RoadToData>) : null))
      .catch(() => null);
  }
  return cache;
}

const fmt = (n: number) => n.toLocaleString("ja-JP", { maximumFractionDigits: 1 });

function formatDate(ymd: string): string {
  const [, m, d] = ymd.split("-");
  return `${Number(m)}月${Number(d)}日`;
}

function LineSentence({ view, label }: { view: LineView; label: string }) {
  if (view.status === "near") {
    return <>{label}（{fmt(view.points)} 点）と並んでいます（差 {Math.abs(view.diff)} 点は丸めの誤差の範囲）。</>;
  }
  if (view.status === "inside") {
    return <>{label}（{fmt(view.points)} 点）の内側です（<span className="whitespace-nowrap">余裕 {fmt(view.diff)} 点</span>）。</>;
  }
  const n = view.needed;
  if (!n) return null;
  if (n.replaces) {
    return (
      <>
        3 番めの {fmt(n.replaces.points)} 点を <strong className="whitespace-nowrap">{fmt(n.points)} 点以上</strong>
        <span className="whitespace-nowrap">の大会に入れ替えると、</span>
        <span className="whitespace-nowrap">{label}（{fmt(view.points)} 点）に並びます。</span>
      </>
    );
  }
  return (
    <>
      あと 1 大会で <strong className="whitespace-nowrap">{fmt(n.points)} 点以上</strong>を取ると、<span className="whitespace-nowrap">{label}（{fmt(view.points)} 点）に並びます。</span>
    </>
  );
}

export function RoadToCard({ name }: { name: string }) {
  const [data, setData] = useState<RoadToData | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    loadRoadTo().then((d) => {
      if (!cancelled) setData(d);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const view = useMemo(() => (data ? buildRoadToView(data, name) : null), [data, name]);
  if (!data || !view) return null;

  const asOf = formatJstDate(data.generatedAt);
  const age = daysSince(data.generatedAt, new Date());
  const stale = age !== null && age > STALE_DAYS;
  const windowText = `集計 ${formatDate(data.window.start)}〜${data.window.end ? formatDate(data.window.end) : "（終わりの日は未定）"}`;

  return (
    <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="road-to-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 id="road-to-heading" className="flex items-center gap-1.5 text-sm font-semibold">
          <Flag className="h-4 w-4 text-primary" aria-hidden />
          全日本 E クラス出場権の目安
        </h3>
        {asOf && <span className="text-xs text-muted">JOY {asOf}時点</span>}
      </div>
      {stale && (
        <p className="mt-2 rounded bg-amber-500/10 px-2 py-1 text-xs text-amber-700 dark:text-amber-300">
          データが古くなっています（取り込みから {age} 日）。最新の順位は JOY でご確認ください。
        </p>
      )}

      <p className="mt-3 text-sm">
        <span className="block text-muted">
          ランキングによる資格 ・ <span className="whitespace-nowrap">{data.label}（暫定）</span>
        </span>
        <span className="mb-1 block text-xs text-muted">{windowText}</span>
        <span className="text-base font-bold">
          {view.rankingLabel} {view.rank} 位
        </span>
        <span className="ml-2 font-semibold">{fmt(view.total)} 点</span>
        {view.overallRank !== null && <span className="ml-2 text-xs text-muted">参考: 総合 {view.overallRank} 位</span>}
      </p>
      <div className="mt-1 text-xs text-muted">
        <p>{view.count >= 3 ? "上位 3 大会" : `期間内の大会は ${view.count} つ（3 大会の合計で順位が決まります）`}</p>
        <ul className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5">
          {view.top.map((s, i) => (
            <li key={`${s.date}-${i}`}>
              <span className="font-semibold text-foreground">{fmt(s.points)}</span>{" "}
              <span className="whitespace-nowrap">{formatDate(s.date)}</span> {s.name}
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-3 text-sm">
        <LineSentence view={view.final} label={`昨季の ${view.lineRank} 位のボーダー`} />
      </p>
      {view.current && (
        <p className="mt-1 text-xs text-muted">
          参考: 今の {view.lineRank} 位のボーダーは {fmt(view.current.points)} 点
          {view.current.status === "outside" && `（あと ${fmt(-view.current.diff)} 点）`}
          。<span className="whitespace-nowrap">シーズンが進むと毎週上がります。</span>
        </p>
      )}

      <p className="mt-3 text-sm">
        <Link
          href={`/rankings?type=elite_forest&class=${view.key === "WE" ? "W21E" : "M21E"}&view=roadto&focus=${encodeURIComponent(normalizeNameKey(name))}`}
          className="font-medium text-primary hover:underline"
        >
          ランキングでボーダー前後の選手を見る →
        </Link>
      </p>

      <ul className="mt-3 list-disc space-y-0.5 pl-4 text-xs text-muted">
        <li>
          JOA の規則（{view.key === "WE" ? "女子ランキング 50 位以内で W21E" : "女子を含む総合 70 位以内で M21E"}
          ）から計算した目安です。他の選手の点が今のままの場合の計算で、昨季のボーダーは年により 100 点ほど動きます。
        </li>
        <li>
          強化選手・前年の全日本の順位・A クラスの上位・インカレなど、ほかの資格は含みません。競技者登録者に限られ、ロングの E は 16 歳以上（年度末の年齢）です。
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
