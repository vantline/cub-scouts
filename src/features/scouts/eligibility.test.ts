import { describe, expect, it } from 'vitest';
import { gradeLabel, isCurrentlyOnRoster, isOnRoster, normalizeScoutStatus, schoolGrade, scoutRank } from './eligibility';

type S = Parameters<typeof isOnRoster>[0];
const s = (extra: Partial<S> = {}): S => ({
  birth_date: '2016-08-01', joined_on: null, status: 'active', left_on: null, deleted_at: null, ...extra,
});

describe('schoolGrade', () => {
  it('4/2〜翌年4/1 生まれが同じ学年', () => {
    expect(schoolGrade('2017-04-02', 2026)).toBe(3);
    expect(schoolGrade('2018-04-01', 2026)).toBe(3);
    expect(schoolGrade('2018-04-02', 2026)).toBe(2);
    expect(schoolGrade('2017-04-01', 2026)).toBe(4);
    expect(schoolGrade('2018-01-15', 2026)).toBe(3);
  });

  it('生年月日がなければ null', () => {
    expect(schoolGrade(null, 2026)).toBeNull();
    expect(schoolGrade('', 2026)).toBeNull();
  });
});

describe('scoutRank', () => {
  it('小3=うさぎ・小4=しか・小5=くま、それ以外は null', () => {
    expect(scoutRank({ birth_date: '2017-06-01' }, 2026)).toBe('usagi');
    expect(scoutRank({ birth_date: '2016-06-01' }, 2026)).toBe('shika');
    expect(scoutRank({ birth_date: '2015-06-01' }, 2026)).toBe('kuma');
    expect(scoutRank({ birth_date: '2014-06-01' }, 2026)).toBeNull();
    expect(scoutRank({ birth_date: '2018-06-01' }, 2026)).toBeNull();
    // 年度が進むと年次も進む
    expect(scoutRank({ birth_date: '2017-06-01' }, 2027)).toBe('shika');
  });
});

describe('isOnRoster / isCurrentlyOnRoster', () => {
  it('在籍中で小3〜小5 なら入る', () => {
    expect(isOnRoster(s(), 2026, '2026-06-07', '2026-06-07')).toBe(true);
    expect(isCurrentlyOnRoster(s(), 2026)).toBe(true);
    expect(isCurrentlyOnRoster(s(), 2028)).toBe(false); // 小6
  });

  it('休隊・退団は、日付が期間の初日より後なら期間の名簿に入る。今の名簿には入らない', () => {
    const left = s({ status: 'left', left_on: '2026-09-01' });
    expect(isOnRoster(left, 2026, '2026-08-31', '2026-08-31')).toBe(true);
    expect(isOnRoster(left, 2026, '2026-09-01', '2026-09-01')).toBe(false);
    expect(isOnRoster(left, 2026, '2026-04-01', '2027-03-31')).toBe(true);
    expect(isCurrentlyOnRoster(left, 2026)).toBe(false);
    expect(isOnRoster(s({ status: 'suspended', left_on: null }), 2026, '2026-04-01', '2027-03-31')).toBe(false);
  });

  it('入隊日が期間の末日より後なら入らない。論理削除も入らない', () => {
    expect(isOnRoster(s({ joined_on: '2026-10-01' }), 2026, '2026-06-07', '2026-06-07')).toBe(false);
    expect(isOnRoster(s({ joined_on: '2026-10-01' }), 2026, '2026-04-01', '2027-03-31')).toBe(true);
    expect(isOnRoster(s({ deleted_at: '2026-01-01T00:00:00Z' }), 2026, '2026-04-01', '2027-03-31')).toBe(false);
  });
});

describe('normalizeScoutStatus / gradeLabel', () => {
  it('古い advanced は在籍、知らない値は退団', () => {
    expect(normalizeScoutStatus('advanced')).toBe('active');
    expect(normalizeScoutStatus('suspended')).toBe('suspended');
    expect(normalizeScoutStatus('xxx')).toBe('left');
  });

  it('学年の表示', () => {
    expect(gradeLabel(3)).toBe('小3');
    expect(gradeLabel(7)).toBe('中1');
    expect(gradeLabel(0)).toBe('未就学');
    expect(gradeLabel(null)).toBe('—');
  });
});
