/**
 * 日付・年度のユーティリティ。日付（date 型）は 'YYYY-MM-DD' の文字列で扱う。
 * タイムゾーンのずれを避けるため、日付文字列は Date に変換せず数値として分解して計算する。
 */

/** 端末のローカル日付（日本時間で使う前提）を 'YYYY-MM-DD' で返す */
export function todayLocal(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parts(date: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new Error(`日付の形式が不正です: ${date}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/**
 * 年度。開始月が4なら 2026-04-01〜2027-03-31 が 2026 年度。
 * startMonth は troops.fiscal_year_start_month。
 */
export function fiscalYearOf(date: string, startMonth = 4): number {
  const [y, m] = parts(date);
  return m >= startMonth ? y : y - 1;
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** '2026-12-06' → '12/6(日)'。年が今年と違えば '2025/12/6(土)' */
export function formatDateJa(date: string, today: string = todayLocal()): string {
  const [y, m, d] = parts(date);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const [ty] = parts(today);
  return `${y === ty ? '' : `${y}/`}${m}/${d}(${wd})`;
}

/** 年度の初日と末日。開始月が4なら 2026 年度は ['2026-04-01', '2027-03-31'] */
export function fiscalYearRange(fiscalYear: number, startMonth = 4): [string, string] {
  const pad = (n: number) => String(n).padStart(2, '0');
  const start = `${fiscalYear}-${pad(startMonth)}-01`;
  // 末日 = 翌年度の初日の前日
  const next = new Date(Date.UTC(fiscalYear + 1, startMonth - 1, 1) - 86_400_000);
  const end = `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
  return [start, end];
}
