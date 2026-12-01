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
export function ForestNote({ lineLabel, finalLine }: { lineLabel: string; finalLine: number }) {
  return (
    <>
      全日本ミドル・ロングの E クラス出場権の判定に使うランキングの目安です。
      {formatYmd(roadToConfig.window.start)}以降の大会の上位 3 大会の合計で並べ直しています（終わりの日は未定）。
      区切りの線は{lineLabel}のボーダーです。シーズンの初めはボーダーが低く、毎週上がります（昨季の最終のボーダーは {fmt1(finalLine)} 点）。
      順位の番号が飛ぶのは、JOY で名前の出ない選手の分です。
      <QualificationLink />
    </>
  );
}

/** 全日本スプリント: JOY の RoadTo の表そのもの */
export function SprintNote({ lineLabel, fetchedAt }: { lineLabel: string; fetchedAt: string | null }) {
  const sc = roadToConfig.sprint;
  return (
    <>
      全日本スプリント（{formatYmd(sc.championshipDate)}）の E クラス出場権の判定に使う、JOY の「RoadTo全日本スプリント」の表です
      {fetchedAt ? `（${fetchedAt}時点）` : ""}。集計期間は{formatYmd(sc.window.start)}〜
      <strong className="font-semibold text-foreground">{formatYmd(sc.window.end!)}</strong>
      で、締め切りまでの大会の結果でボーダーが動きます。区切りの線は{lineLabel}のボーダーです。
      <QualificationLink />
    </>
  );
}

export function RoadToSwitch({
  on,
  onChange,
  optionLabel,
  children,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  optionLabel: string;
  children: ReactNode;
}) {
  const opts = [
    { v: false, label: "最新（365 日）" },
    { v: true, label: `${optionLabel}（暫定）` },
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
      {on && <p className="mt-2 text-xs leading-relaxed text-muted">{children}</p>}
    </div>
  );
}
