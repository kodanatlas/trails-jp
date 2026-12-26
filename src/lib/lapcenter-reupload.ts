/**
 * LapCenter が同じ大会を掲載し直すと番号が変わり、古い番号はトップへ転送される（クラスが取れない）。
 * 保存済みの番号（events.json・lc_leg_events・lc_leg_splits）は変えず、取得とリンクだけ新しい番号へ読み替える。
 * 番号を差し替えると cron が新規として取り込み、lc_leg_splits が二重になるため。
 * 追加する前に、新旧でクラス番号とクラス名が一致することを確かめる。
 */
const LC_REUPLOADED_IDS: Record<number, number> = {
  9986: 9989, // 朝霧マウンテンオリエンテーリング 1日目 (2026-09-05)
  10177: 10182, // 2026年度関東・北東ミドルセレ (2026-12-20・12/23 に掲載し直し)
};

export const LC_REUPLOADED_TARGET_IDS: number[] = Object.values(LC_REUPLOADED_IDS);

export function liveLcEventId(eventId: number): number {
  return LC_REUPLOADED_IDS[eventId] ?? eventId;
}

export function liveLcUrl(url: string): string {
  return url.replace(
    /(mulka2\.com\/lapcenter\/.*[?&]event=)(\d+)/,
    (_, prefix: string, id: string) => `${prefix}${liveLcEventId(Number(id))}`
  );
}
