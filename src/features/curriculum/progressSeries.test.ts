import { describe, expect, it } from 'vitest';
import { axisTicks, monthlyCumulative } from './progressSeries';

const counts = (r: ReturnType<typeof monthlyCumulative>) => r.points.map((p) => p.count);

describe('monthlyCumulative', () => {
  const dates = ['2026-03-31', '2026-04-01', '2026-04-30', '2026-06-15', '2027-01-10', '2027-04-01'];

  it('年度の開始月から12か月、月末時点の累計を出す（年度より後は数えない）', () => {
    const r = monthlyCumulative(dates, { fiscalYear: 2026, startMonth: 4, today: '2027-05-01', includeBefore: false });
    expect(r.points.map((p) => p.month)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3]);
    expect(counts(r)).toEqual([2, 2, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4]);
    expect(r.before).toBe(1);
    expect(r.start).toBe(0);
  });

  it('includeBefore なら年度より前の分から積み上げる', () => {
    const r = monthlyCumulative(dates, { fiscalYear: 2026, startMonth: 4, today: '2027-05-01', includeBefore: true });
    expect(counts(r)).toEqual([3, 3, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5]);
    expect(r.start).toBe(1);
  });

  it('今日より後の月は null', () => {
    const r = monthlyCumulative(dates, { fiscalYear: 2026, startMonth: 4, today: '2026-06-01', includeBefore: false });
    expect(counts(r)).toEqual([2, 2, 3, null, null, null, null, null, null, null, null, null]);
  });

  it('記録がなければ 0 が続く', () => {
    expect(counts(monthlyCumulative([], { fiscalYear: 2026, startMonth: 4, today: '2026-05-10', includeBefore: true }))).toEqual([
      0, 0, null, null, null, null, null, null, null, null, null, null,
    ]);
  });
});

it('年度が始まる前は start も null', () => {
  expect(monthlyCumulative(['2026-03-01'], { fiscalYear: 2026, startMonth: 4, today: '2026-03-31', includeBefore: true }).start).toBeNull();
});

describe('axisTicks', () => {
  it('上端は総数ちょうど、途中は 1・2・5 × 10^n 刻み', () => {
    expect(axisTicks(0)).toEqual([0, 1]);
    expect(axisTicks(4)).toEqual([0, 1, 2, 3, 4]);
    expect(axisTicks(7)).toEqual([0, 2, 4, 7]);
    expect(axisTicks(10)).toEqual([0, 5, 10]);
    // マスタの項目数（くま20・しか15・うさぎ14・チャレンジ章40）
    expect(axisTicks(20)).toEqual([0, 5, 10, 15, 20]);
    expect(axisTicks(15)).toEqual([0, 5, 10, 15]);
    expect(axisTicks(14)).toEqual([0, 5, 10, 14]);
    expect(axisTicks(23)).toEqual([0, 10, 23]);
    expect(axisTicks(40)).toEqual([0, 10, 20, 30, 40]);
    expect(axisTicks(26)).toEqual([0, 10, 20, 26]);
  });
});
