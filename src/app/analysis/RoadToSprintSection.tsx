import Link from "@/components/AppLink";
import { normalizeNameKey } from "@/lib/name-key";
import { STALE_DAYS, daysSince, formatJstDate } from "@/lib/rankings/road-to-data";
import type { RoadToSprintData, SprintView } from "@/lib/rankings/road-to-sprint";
import config from "@/data/road-to-config.json";
import { LineSentence, RankAndTop, SectionHeading, formatYmd } from "./RoadToLine";

// 出場権の目安: 全日本スプリントの段。JOY の「RoadTo全日本スプリント」の表の順位をそのまま使う。

export function RoadToSprintSection({
  data,
  view,
  name,
  closed,
}: {
  data: RoadToSprintData;
  view: SprintView;
  name: string;
  closed: boolean;
}) {
  const sc = config.sprint;
  const age = daysSince(data.generatedAt, new Date());
  const stale = age !== null && age > STALE_DAYS;
  const borderLabel = `${closed ? "締め切り時点の" : "今の"} ${view.lineRank} 位のボーダー`;
  return (
    <div>
      <SectionHeading
        title="スプリント"
        sub={`${data.label}（${closed ? "締め切り後" : "暫定"}）`}
        asOf={formatJstDate(data.generatedAt)}
      />
      {stale && (
        <p className="mt-2 rounded bg-amber-500/10 px-2 py-1 text-xs text-amber-700 dark:text-amber-300">
          データが古くなっています（取り込みから {age} 日）。最新の順位は JOY でご確認ください。
        </p>
      )}
      <p className="mt-1 text-xs text-muted">
        全日本スプリント {formatYmd(sc.championshipDate)} ・ 集計 {formatYmd(data.window.start)}〜{data.window.end ? formatYmd(data.window.end) : "（未定）"}
      </p>
      <RankAndTop
        rankingLabel={view.rankingLabel}
        rank={view.rank}
        total={view.total}
        overallRank={view.overallRank}
        count={view.count}
        top={view.top}
      />
      <p className="mt-3 text-sm">
        {view.current ? (
          <LineSentence view={view.current} label={borderLabel} closed={closed} />
        ) : view.allInside ? (
          <>まだ {view.lineRank} 位まで埋まっていないため、ボーダーの内側{closed ? "でした" : "です"}。</>
        ) : null}
      </p>
      {!closed && data.window.end && (
        <p className="mt-1 text-xs text-muted">
          締め切りの {formatYmd(data.window.end)} までの大会の結果で、順位とボーダーが動きます。
        </p>
      )}
      <p className="mt-2 text-sm">
        <Link
          href={`/rankings?type=elite_sprint&class=${view.key === "SW" ? "S_W" : "S_Open"}&view=roadto&focus=${encodeURIComponent(normalizeNameKey(name))}`}
          className="font-medium text-primary hover:underline"
        >
          ランキングでボーダー前後の選手を見る →
        </Link>
      </p>
      <p className="mt-2 text-xs text-muted">
        JOA の規則（{view.key === "SW" ? "女子ランキング 30 位以内で WE" : "女子を含む総合 60 位以内で ME"}
        ）による目安です。順位は JOY の「RoadTo全日本スプリント」の表のとおりで、年齢の制限はありません。
      </p>
    </div>
  );
}
