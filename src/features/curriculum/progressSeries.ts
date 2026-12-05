/**
 * ブックの記録画面の進捗グラフ（月ごとの完了・取得数の推移）の集計。
 * 日付は 'YYYY-MM-DD' の文字列のまま比較する（lib/dates と同じ方針）。
 */
import { fiscalYearRange } from '../../lib/dates';

export type MonthPoint = {
  /** 月（1〜12） */
  month: number;
  /** その月末までの累計。まだ来ていない月は null（線を引かない） */
  count: number | null;
};

export type MonthlyProgress = {
  /** 年度初め（開始月の1日）時点の数。年度がまだ始まっていなければ null */
  start: number | null;
  points: MonthPoint[];
  /** 年度より前に完了・取得した数 */
  before: number;
};

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * 年度の各月末時点の累計数。横軸は年度の開始月から12か月。
 * - includeBefore: true なら年度より前の分も累計に含める（カブブック）。false なら今年度の分だけ数える（チャレンジ章）
 * - 年度より後の日付は数えない
 * - today より後の月は null
 */
export function monthlyCumulative(
  dates: readonly string[],
  opts: { fiscalYear: number; startMonth: number; today: string; includeBefore: boolean },
): MonthlyProgress {
  const [start, end] = fiscalYearRange(opts.fiscalYear, opts.startMonth);
  const before = dates.filter((d) => d < start).length;
  const inYear = dates.filter((d) => d >= start && d <= end).sort();
  const todayMonth = opts.today.slice(0, 7);
  const initial = opts.includeBefore ? before : 0;

  const points: MonthPoint[] = [];
  let i = 0;
  let count = initial;
  for (let k = 0; k < 12; k++) {
    const m0 = opts.startMonth - 1 + k;
    const ym = `${opts.fiscalYear + Math.floor(m0 / 12)}-${pad((m0 % 12) + 1)}`;
    while (i < inYear.length && inYear[i].slice(0, 7) <= ym) {
      count++;
      i++;
    }
    points.push({ month: (m0 % 12) + 1, count: ym > todayMonth ? null : count });
  }
  return { start: opts.today < start ? null : initial, points, before };
}

/**
 * 縦軸の目盛り。上端は max（総数）ちょうどにし、途中は 1・2・5 × 10^n 刻みで4本前後。
 * 上端のすぐ下の目盛りは、文字が重なるので出さない。
 */
export function axisTicks(max: number): number[] {
  const top = Math.max(max, 1);
  let step = 1;
  for (let base = 1; ; base *= 10) {
    const s = [1, 2, 5].map((x) => x * base).find((x) => top / x <= 4);
    if (s) {
      step = s;
      break;
    }
  }
  const ticks: number[] = [];
  for (let v = 0; v < top; v += step) if (top - v > step / 2) ticks.push(v);
  ticks.push(top);
  return ticks;
}
