// 月次スナップショットのキー（YYYY-MM）を JST で決める。ビルド環境は UTC で動くため。
export const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

const ym = (y: number, m0: number): string => {
  const d = new Date(Date.UTC(y, m0, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

export function jstMonthKeys(now: Date): { currentMonth: string; prevMonth: string; prevYear: string } {
  const j = new Date(now.getTime() + JST_OFFSET_MS);
  const y = j.getUTCFullYear();
  const m0 = j.getUTCMonth();
  return { currentMonth: ym(y, m0), prevMonth: ym(y, m0 - 1), prevYear: ym(y - 1, m0) };
}
