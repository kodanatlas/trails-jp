import Link from "@/components/AppLink";
import { normalizeNameKey } from "@/lib/name-key";
import { STALE_DAYS, daysSince, formatJstDate, type RoadToData, type RoadToView } from "@/lib/rankings/road-to-data";
import { LineSentence, RankAndTop, SectionHeading, fmt, formatYmd } from "./RoadToLine";

// 出場権の目安: 全日本ミドル・ロング（フォレスト）の段。最新の表から Road to を計算し直した推定。

export function RoadToForestSection({ data, view, name }: { data: RoadToData; view: RoadToView; name: string }) {
  const age = daysSince(data.generatedAt, new Date());
  const stale = age !== null && age > STALE_DAYS;
  const windowText = `集計 ${formatYmd(data.window.start)}〜${data.window.end ? formatYmd(data.window.end) : "（終わりの日は未定）"}`;
  return (
    <div>
      <SectionHeading title="ミドル・ロング（フォレスト）" sub={`${data.label}（暫定）`} asOf={formatJstDate(data.generatedAt)} />
      {stale && (
        <p className="mt-2 rounded bg-amber-500/10 px-2 py-1 text-xs text-amber-700 dark:text-amber-300">
          データが古くなっています（取り込みから {age} 日）。最新の順位は JOY でご確認ください。
        </p>
      )}
      <p className="mt-1 text-xs text-muted">{windowText}</p>
      <RankAndTop
        rankingLabel={view.rankingLabel}
        rank={view.rank}
        total={view.total}
        overallRank={view.overallRank}
        count={view.count}
        top={view.top}
      />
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
      <p className="mt-2 text-sm">
        <Link
          href={`/rankings?type=elite_forest&class=${view.key === "WE" ? "W21E" : "M21E"}&view=roadto&focus=${encodeURIComponent(normalizeNameKey(name))}`}
          className="font-medium text-primary hover:underline"
        >
          ランキングでボーダー前後の選手を見る →
        </Link>
      </p>
      <p className="mt-2 text-xs text-muted">
        JOA の規則（{view.key === "WE" ? "女子ランキング 50 位以内で W21E" : "女子を含む総合 70 位以内で M21E"}
        ）から計算した目安です。他の選手の点が今のままの場合の計算で、昨季のボーダーは年により 100 点ほど動きます。ロングの E は 16 歳以上（年度末の年齢）です。
      </p>
    </div>
  );
}
