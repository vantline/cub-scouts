import { describe, expect, it } from 'vitest';
import { fiscalYearOf, formatDateJa, todayLocal, fiscalYearRange } from './dates';

describe('fiscalYearOf', () => {
  it('4月始まり', () => {
    expect(fiscalYearOf('2026-04-01')).toBe(2026);
    expect(fiscalYearOf('2027-03-31')).toBe(2026);
    expect(fiscalYearOf('2026-03-31')).toBe(2025);
  });
  it('開始月を変えられる（9月始まり）', () => {
    expect(fiscalYearOf('2026-08-31', 9)).toBe(2025);
    expect(fiscalYearOf('2026-09-01', 9)).toBe(2026);
  });
  it('1月始まりは暦年と同じ', () => {
    expect(fiscalYearOf('2026-01-01', 1)).toBe(2026);
  });
});

describe('formatDateJa', () => {
  it('今年なら年を省略し、曜日を付ける', () => {
    expect(formatDateJa('2026-12-06', '2026-12-05')).toBe('12/6(日)');
  });
  it('今年でなければ年を付ける', () => {
    expect(formatDateJa('2025-12-06', '2026-01-10')).toBe('2025/12/6(土)');
  });
});

describe('todayLocal', () => {
  it('ローカル日付をゼロ埋めで返す', () => {
    expect(todayLocal(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('fiscalYearRange', () => {
  it('開始月から年度の初日と末日を返す（うるう年・1月開始も）', () => {
    expect(fiscalYearRange(2026, 4)).toEqual(['2026-04-01', '2027-03-31']);
    expect(fiscalYearRange(2027, 3)).toEqual(['2027-03-01', '2028-02-29']);
    expect(fiscalYearRange(2026, 1)).toEqual(['2026-01-01', '2026-12-31']);
  });
});
