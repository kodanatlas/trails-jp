import type { LineView } from "@/lib/rankings/road-to-data";
import type { RoadToScore } from "@/lib/rankings/road-to";

// 出場権の目安のカードで、フォレストとスプリントの段が共通に使う部品。

export const fmt = (n: number) => n.toLocaleString("ja-JP", { maximumFractionDigits: 1 });

export function formatDate(ymd: string): string {
  const [, m, d] = ymd.split("-");
  return `${Number(m)}月${Number(d)}日`;
}

/** 2026-02-08 → 2026/2/8（集計期間が年をまたぐので、大会の日付には年を付ける） */
export function formatShortYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return `${y}/${Number(m)}/${Number(d)}`;
}

export function formatYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return `${y}年${Number(m)}月${Number(d)}日`;
}

/** ボーダーとの位置を 1 文で: 内側／並んでいる／○点以上の大会に入れ替えると並ぶ */
export function LineSentence({ view, label, closed = false }: { view: LineView; label: string; closed?: boolean }) {
  if (closed) {
    // 締め切り後: もう入れ替えはできないので、結果だけを書く
    if (view.status === "near") return <>{label}（{fmt(view.points)} 点）と並んでいました（丸めの誤差の範囲）。</>;
    if (view.status === "inside") {
      return <>{label}（{fmt(view.points)} 点）の内側でした（<span className="whitespace-nowrap">余裕 {fmt(view.diff)} 点</span>）。</>;
    }
    return <>{label}（{fmt(view.points)} 点）に {fmt(-view.diff)} 点届きませんでした。</>;
  }
  if (view.status === "near") {
    return <>{label}（{fmt(view.points)} 点）と並んでいます（差 {Math.abs(view.diff)} 点は丸めの誤差の範囲）。</>;
  }
  if (view.status === "inside") {
    return <>{label}（{fmt(view.points)} 点）の内側です（<span className="whitespace-nowrap">余裕 {fmt(view.diff)} 点</span>）。</>;
  }
  const n = view.needed;
  if (!n) {
    return <>{label}（{fmt(view.points)} 点）まで {fmt(-view.diff)} 点です。</>;
  }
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

/** 順位と合計点、上位 3 大会 */
export function RankAndTop({
  rankingLabel,
  rank,
  total,
  overallRank,
  count,
  top,
}: {
  rankingLabel: string;
  rank: number;
  total: number;
  overallRank: number | null;
  count: number;
  top: RoadToScore[];
}) {
  return (
    <>
      <p className="mt-1 text-sm">
        <span className="text-base font-bold">
          {rankingLabel} {rank} 位
        </span>
        <span className="ml-2 font-semibold">{fmt(total)} 点</span>
        {overallRank !== null && <span className="ml-2 text-xs text-muted">参考: 総合 {overallRank} 位</span>}
      </p>
      <div className="mt-1 text-xs text-muted">
        <p>{count >= 3 ? "上位 3 大会" : `期間内の大会は ${count} つ（3 大会の合計で順位が決まります）`}</p>
        <ul className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5">
          {top.map((s, i) => (
            <li key={`${s.date}-${i}`}>
              <span className="font-semibold text-foreground">{fmt(s.points)}</span>{" "}
              {s.date && <span className="whitespace-nowrap">{formatShortYmd(s.date)}</span>} {s.name}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

/** 段の見出し: 種目名と、使っている表・時点 */
export function SectionHeading({ title, sub, asOf }: { title: string; sub: string; asOf: string | null }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <h4 className="text-sm font-semibold">{title}</h4>
      <span className="text-xs text-muted">
        <span className="whitespace-nowrap">{sub}</span>
        {asOf && <span className="ml-2 whitespace-nowrap">JOY {asOf}時点</span>}
      </span>
    </div>
  );
}
