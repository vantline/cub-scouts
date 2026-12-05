import { describe, expect, it } from 'vitest';
import type { Den, Enrollment } from '../../db/db';
import { countKuma, nextDenName, normalizeRole, planCopyFromPreviousYear, roleConflicts, termsFor } from './denPlan';

const base = { troop_id: 't', client_updated_at: '2026-01-01T00:00:00Z', deleted_at: null, _dirty: 0 as const };
const den = (id: string, name: string, fiscal_year: number, sort_order = 0, extra: Partial<Den> = {}): Den => ({
  ...base, id, fiscal_year, name, leader_member_id: null, sort_order, ...extra,
});
const enr = (scoutId: string, denId: string | null, fiscal_year: number, extra: Partial<Enrollment> = {}): Enrollment => ({
  ...base, id: `e-${scoutId}-${fiscal_year}`, fiscal_year, scout_id: scoutId, den_id: denId, grade: null, rank: null,
  role_term1: null, role_term2: null, role_term3: null, ...extra,
});

describe('termsFor', () => {
  it('くまが3人以上なら中期あり、2人以下なら前期・後期だけ', () => {
    expect(termsFor(3)).toEqual(['role_term1', 'role_term2', 'role_term3']);
    expect(termsFor(2)).toEqual(['role_term1', 'role_term3']);
    expect(termsFor(0)).toEqual(['role_term1', 'role_term3']);
  });

  it('countKuma', () => {
    const ranks = new Map([['a', 'kuma'], ['b', 'kuma'], ['c', 'shika']] as const);
    expect(countKuma(['a', 'b', 'c', 'd'], new Map(ranks))).toBe(2);
  });
});

describe('roleConflicts', () => {
  it('同じ期に組長・次長が2人以上いるところを返す。表示しない期は見ない', () => {
    const members = [
      { role_term1: 'leader', role_term2: 'leader', role_term3: null },
      { role_term1: 'leader', role_term2: 'leader', role_term3: 'sub_leader' },
      { role_term1: 'sub_leader', role_term2: null, role_term3: 'sub_leader' },
    ] as Pick<Enrollment, 'role_term1' | 'role_term2' | 'role_term3'>[];
    expect(roleConflicts(members, ['role_term1', 'role_term3'])).toEqual([
      { term: 'role_term1', role: 'leader', count: 2 },
      { term: 'role_term3', role: 'sub_leader', count: 2 },
    ]);
  });

  it('知らない値は「なし」', () => {
    expect(normalizeRole('den_coach')).toBeNull();
    expect(normalizeRole('sub_leader')).toBe('sub_leader');
  });
});

describe('planCopyFromPreviousYear', () => {
  const dens = [
    den('p1', '1組', 2025, 1),
    den('p2', '2組', 2025, 2),
    den('px', '消した組', 2025, 3, { deleted_at: '2025-05-01T00:00:00Z' }),
    den('c2', '2組', 2026, 1),
  ];
  const enrollments = [
    enr('a', 'p1', 2025, { role_term1: 'leader' }),
    enr('b', 'p2', 2025),
    enr('c', 'p1', 2025),
    enr('c', 'c2', 2026), // 今年度すでに組が決まっている → 変えない
    enr('d', 'px', 2025), // 前年度の組が削除済み
    enr('e', 'p2', 2025), // 今年度は名簿に入らない（小6 など）
  ];

  it('ない組だけ作り、組が未設定の人を前年度と同じ名前の組に入れる', () => {
    const plan = planCopyFromPreviousYear({
      fiscalYear: 2026,
      rosterScouts: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'new' }],
      dens,
      enrollments,
    });
    expect(plan.dens).toEqual([{ name: '1組', sort_order: 1 }]);
    expect(plan.assignments).toEqual([
      { scoutId: 'a', denName: '1組' },
      { scoutId: 'b', denName: '2組' },
    ]);
  });

  it('今年度の所属の組が削除済みなら未設定とみなして入れる', () => {
    const plan = planCopyFromPreviousYear({
      fiscalYear: 2026,
      rosterScouts: [{ id: 'c' }],
      dens: [...dens, den('cx', '3組', 2026, 3, { deleted_at: '2026-05-01T00:00:00Z' })],
      enrollments: [enr('c', 'p1', 2025), enr('c', 'cx', 2026)],
    });
    expect(plan.assignments).toEqual([{ scoutId: 'c', denName: '1組' }]);
  });
});

describe('nextDenName', () => {
  it('使っていない番号の組名', () => {
    expect(nextDenName([])).toBe('1組');
    expect(nextDenName(['1組', '3組'])).toBe('2組');
  });
});
