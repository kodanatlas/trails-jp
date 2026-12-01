"use client";

import type { ReactNode } from "react";
import roadToConfig from "@/data/road-to-config.json";

// ランキングのページの「最新（365 日）／Road to（暫定）」の切り替えと説明。
// 設計: docs/plans/2026-12-01_e-class-qualification.md

function formatYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return `${y}年${Number(m)}月${Number(d)}日`;
}

const fmt1 = (n: number) => n.toLocaleString("ja-JP", { minimumFractionDigits: 1 });

function QualificationLink() {
  return (
    <>
      ほかの資格は含みません。資格は
      <a href={roadToConfig.sources.list} target="_blank" rel="noopener noreferrer" className="mx-0.5 text-primary hover:underline">
        JOA の資格者名簿
      </a>
      と大会要項が正です。
    </>
  );
}

/** 全日本ミドル・ロング（フォレスト）: 最新の表を期間内で並べ直した推定 */
export function ForestNote({ lineLabel, finalLine, finalLabel }: { lineLabel: string; finalLine: number; finalLabel: string }) {
  return (
    <>
      {lineLabel}の下にボーダーを引いています。最新（365 日）の表の大会ごとの点から、こちらで並べ直した目安です。シーズンの初めはボーダーが低く、毎週上がります（{finalLabel}のボーダーは {fmt1(finalLine)} 点）。順位の番号が飛ぶのは、JOY で名前の出ない選手の分です。<QualificationLink />
    </>
  );
}

/** 全日本スプリント: JOY の RoadTo の表そのもの */
export function SprintNote({ lineLabel, fetchedAt, closed }: { lineLabel: string; fetchedAt: string | null; closed: boolean }) {
  const sc = roadToConfig.sprint;
  return (
    <>
      {lineLabel}の下にボーダーを引いています。JOY の「RoadTo全日本スプリント」の表をそのまま載せています
      {fetchedAt ? `（${fetchedAt}時点）` : ""}。
      {closed ? (
        <>{formatYmd(sc.window.end!)}で締め切られました。この後の大会の結果では動きません。</>
      ) : (
        <>
          締め切りの<strong className="font-semibold text-foreground">{formatYmd(sc.window.end!)}</strong>
          までの大会の結果でボーダーが動きます。
        </>
      )}
      <QualificationLink />
    </>
  );
}

/** 2 つの表の違い（切り替えの下に常に出す） */
export function ForestDiff() {
  return (
    <RoadToDiff
      roadTo={roadToConfig.label}
      roadToText={
        <>
          全日本ミドル・ロングの E クラス出場権を決める表です。{formatYmd(roadToConfig.window.start)}
          （推定）以降の大会の上位 3 大会の合計で、2027 年度の全日本ミドル・ロングの 58 日前の日まで集計します（日程は未定）。今は集計の途中です。
        </>
      }
    />
  );
}

export function SprintDiff({ label }: { label: string }) {
  const sc = roadToConfig.sprint;
  return (
    <RoadToDiff
      roadTo={label}
      roadToText={
        <>
          全日本スプリント（{formatYmd(sc.championshipDate)}）の E クラス出場権を決める表です。
          {formatYmd(sc.window.start)}〜{formatYmd(sc.window.end!)}の大会の上位 3 大会の合計です。
        </>
      }
    />
  );
}

function RoadToDiff({ roadTo, roadToText }: { roadTo: string; roadToText: ReactNode }) {
  return (
    <dl className="mt-2 space-y-1 text-xs leading-relaxed text-muted">
      <div>
        <dt className="inline font-semibold text-foreground">最新（365 日）：</dt>
        <dd className="inline">最新の大会から過去 365 日の大会の上位 3 大会の合計です。JOY の日本ランキングのふだんの表です。</dd>
      </div>
      <div>
        <dt className="inline font-semibold text-foreground">{roadTo}：</dt>
        <dd className="inline">{roadToText}</dd>
      </div>
    </dl>
  );
}

export function RoadToSwitch({
  on,
  onChange,
  optionLabel,
  optionSuffix = "暫定",
  diff,
  children,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  optionLabel: string;
  /** ボタンの括弧の中（暫定／締め切り後） */
  optionSuffix?: string;
  /** 2 つの表の違い（常に出す） */
  diff: ReactNode;
  /** Road to を選んだときの補足 */
  children: ReactNode;
}) {
  const opts = [
    { v: false, label: "最新（365 日）" },
    { v: true, label: `${optionLabel}（${optionSuffix}）` },
  ];
  return (
    <div className="mb-4">
      <div className="flex flex-wrap gap-1">
        {opts.map((o) => (
          <button
            key={o.label}
            onClick={() => onChange(o.v)}
            className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
              on === o.v ? "bg-primary/20 text-primary" : "border border-border text-muted hover:text-foreground"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {diff}
      {on && <p className="mt-2 text-xs leading-relaxed text-muted">{children}</p>}
    </div>
  );
}
