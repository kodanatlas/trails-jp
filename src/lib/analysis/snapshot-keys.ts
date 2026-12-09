// 月次スナップショットのキー（YYYY-MM）を JST で決める。ビルド環境は UTC で動くため。
export const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

const ym = (y: number, m0: number): string => {
  const d = new Date(Date.UTC(y, m0, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/**
 * 前月比の比較元を示す短いラベル。比較元が前月そのもの（または不明）なら「前月」、
 * 前月の行が無く、それより前の月と比べたときは「10月」のように月を出す。
 */
export function momLabel(momFrom: string | null | undefined, prevMonth?: string): string {
  if (!momFrom || momFrom === prevMonth) return "前月";
  const m = Number(momFrom.slice(5, 7));
  return Number.isInteger(m) && m >= 1 && m <= 12 ? `${m}月` : "前月";
}

/** 前月の行が無いときに比べてよい最も古い月（当月の 3 か月前）。それより古い値は前月比として出さない */
export const MOM_FALLBACK_MAX_MONTHS = 3;

export function jstMonthKeys(now: Date): { currentMonth: string; prevMonth: string; prevYear: string; momFloor: string } {
  const j = new Date(now.getTime() + JST_OFFSET_MS);
  const y = j.getUTCFullYear();
  const m0 = j.getUTCMonth();
  return {
    currentMonth: ym(y, m0),
    prevMonth: ym(y, m0 - 1),
    prevYear: ym(y - 1, m0),
    momFloor: ym(y, m0 - MOM_FALLBACK_MAX_MONTHS),
  };
}
