/**
 * トップページ「更新情報」の純粋ロジック（フレームワーク非依存）。
 *
 * - 新機能アナウンス（静的）の定義
 * - NEW バッジは「アナウンスのうち最新の 1 件だけ」に自動で付ける
 * - データ更新（自動フィード）とアナウンスを日付降順に並べる
 */

export interface NewsEntry {
  date: Date;
  label: string;
  href?: string; // 機能アナウンス等のリンク（任意）
  isNew?: boolean;
}

export interface FeatureAnnouncement {
  date: Date;
  label: string;
  href: string;
}

/** 新機能アナウンス（静的）。NEW は markLatestNewsEntry が自動で付けるので手書きしない。 */
export const FEATURE_ANNOUNCEMENTS: readonly FeatureAnnouncement[] = [
  {
    date: new Date("2026-12-01T00:00:00+09:00"),
    label: "新機能『E クラス出場権のボーダー』を追加 — 全日本ミドル・ロングとスプリントの Road to の順位と、ボーダーまであと何点かをランキングで表示",
    href: "/rankings?type=elite_forest&class=M21E&view=roadto",
  },
  {
    date: new Date("2026-11-27T00:00:00+09:00"),
    label: "新機能『ルーキーリーグ』を追加 — 競技 2 年目までの選手を B クラスの成績で順位付け（大学・中高・一般）",
    href: "/rankings?tab=rookie",
  },
  {
    date: new Date("2026-09-30T00:00:00+09:00"),
    label: "『ミスの傾向』のセルから根拠のレッグを表示 — 割合の元になったレースとレッグを確認し、結果分析の該当レッグへ移動",
    href: "/analysis",
  },
  {
    date: new Date("2026-07-07T00:00:00+09:00"),
    label: "新機能『ミスの傾向』を追加 — どの局面・どの長さのレッグでミスが出やすいかを全キャリアから分析",
    href: "/analysis",
  },
  {
    date: new Date("2026-07-06T00:00:00+09:00"),
    label: "結果分析に『順位が動いたレッグ』を追加・選手ページに固定URL（/a/選手名）を導入",
    href: "/results",
  },
  {
    date: new Date("2026-06-29T00:00:00+09:00"),
    label: "新機能『結果分析』を追加 — LapCenter のスプリットからレッグ別タイム分析",
    href: "/results",
  },
];

/**
 * 最新の 1 件だけに isNew: true を付けた新しい配列を返す（入力は変更しない）。
 * - 同時刻の最新が複数あるときは入力順で先頭の 1 件だけ（厳密に最大 1 件）
 * - 不正な日付（Invalid Date）は対象外
 * - 既存の isNew は上書きする
 */
export function markLatestNewsEntry<T extends { date: Date }>(
  entries: readonly T[],
): Array<T & { isNew: boolean }> {
  if (entries.length === 0) return [];

  let latestIdx = -1;
  let latestTime = -Infinity;
  entries.forEach((entry, idx) => {
    const t = entry.date.getTime();
    if (Number.isNaN(t)) return;
    if (t > latestTime) {
      latestTime = t;
      latestIdx = idx;
    }
  });

  return entries.map((entry, idx) => ({ ...entry, isNew: idx === latestIdx }));
}

/**
 * データ更新（自動）とアナウンスを合わせ、日付降順に並べる。
 * NEW はアナウンスの最新 1 件だけ。データ更新には付けない。
 * 同時刻はデータ更新がアナウンスより先（安定ソート）。
 */
export function prepareUpdatesNews(
  autoEntries: readonly NewsEntry[],
  announcements: readonly FeatureAnnouncement[] = FEATURE_ANNOUNCEMENTS,
): Array<NewsEntry & { isNew: boolean }> {
  const combined: Array<NewsEntry & { isNew: boolean }> = [
    ...autoEntries.map((e) => ({ ...e, isNew: false })),
    ...markLatestNewsEntry(announcements),
  ];
  return combined.sort((a, b) => b.date.getTime() - a.date.getTime());
}
