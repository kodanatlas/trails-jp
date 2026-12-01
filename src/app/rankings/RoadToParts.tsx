"use client";

import type { ReactNode } from "react";
import type { JOERankingEntry } from "@/lib/scraper/rankings";
import { rowGap, type BorderInfo } from "@/lib/rankings/road-to-list";

// Road to の表の部品: 各行のボーダーとの差・ボーダーの区切り・表の上の案内。

const n0 = (v: number) => v.toLocaleString("ja-JP");

/** 各行: 上位 3 大会の点と、今の暫定のボーダーとの差 */
export function GapLine({ entry, line }: { entry: JOERankingEntry; line: number }) {
  const g = rowGap(entry, line);
  const scores = g.top.map(n0).join(" ／ ");
  let gap: ReactNode = null;
  if (g.status === "near") {
    gap = <span className="text-muted">ボーダーと並んでいます（丸めの誤差の範囲）</span>;
  } else if (g.status === "inside") {
    gap = <span className="text-positive">ボーダーの内側（余裕 {n0(g.diff)} 点）</span>;
  } else if (g.needed !== null) {
    gap = (
      <span className="text-accent">
        ボーダーまで {n0(-g.diff)} 点：{g.replaces ? "3 番めを" : "あと 1 大会で"}
        <span className="whitespace-nowrap font-semibold">{n0(g.needed)} 点以上</span>
        {g.replaces ? "の大会に" : ""}
      </span>
    );
  } else {
    // JOY の合計（小数）では外側だが、大会ごとの点（整数）の和ではもう届いている場合
    gap = <span className="text-accent">ボーダーまで {n0(-g.diff)} 点</span>;
  }
  return (
    <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] leading-snug">
      <span className="whitespace-nowrap font-mono tabular-nums text-muted">{scores}</span>
      {gap}
    </div>
  );
}

/** ボーダーの区切り。ボーダーの位置が名前の出ない選手なら、どの順位の点を使ったかを添える */
export function BorderSeparator({ lineName, lineRank, border }: { lineName: string; lineRank: number; border: BorderInfo }) {
  const usedRank = border.kind === "line" && border.hiddenAtLine ? border.rank : null;
  return (
    <div id="ranking-border" className="py-1.5" role="separator">
      <div className="flex items-center gap-2">
        <div className="h-0.5 flex-1 bg-accent/70" />
        <span className="whitespace-nowrap text-[11px] font-medium text-accent">
          ここまで {lineName} {lineRank} 位（今の暫定のボーダー）
        </span>
        <div className="h-0.5 flex-1 bg-accent/70" />
      </div>
      {usedRank !== null && (
        <p className="mt-1 text-center text-[11px] text-muted">
          {lineRank} 位の選手は JOY で名前が出ないため、{usedRank} 位の点をボーダーの目安にしています
        </p>
      )}
    </div>
  );
}

/** 表の上の案内: ボーダーへの移動、またはボーダーの人数に満たないこと */
export function BorderJump({ lineName, lineRank, border, visible }: {
  lineName: string;
  lineRank: number;
  border: BorderInfo;
  /** 絞り込んだ表の中にボーダーが出ているか */
  visible: boolean;
}) {
  if (border.kind === "allInside") {
    return <span className="text-xs text-muted">まだ {lineRank} 位まで埋まっていないため、全員がボーダーの内側です</span>;
  }
  if (border.kind !== "line" || !visible) return null;
  return (
    <a
      href="#ranking-border"
      onClick={(e) => {
        e.preventDefault();
        document.getElementById("ranking-border")?.scrollIntoView({ behavior: "smooth", block: "center" });
      }}
      className="whitespace-nowrap text-xs font-medium text-accent hover:underline"
    >
      ボーダー（{lineName} {lineRank} 位）へ ↓
    </a>
  );
}
