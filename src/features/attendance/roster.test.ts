import { describe, expect, it } from 'vitest';
import type { Attendance, Den, Enrollment, Scout } from '../../db/db';
import { buildRoster, buildScoutGroups, countStatuses, normalizeStatus } from './roster';

const T = 'troop';
const base = { troop_id: T, client_updated_at: '2026-01-01T00:00:00Z', deleted_at: null, _dirty: 0 as const };

const scout = (id: string, kana: string, extra: Partial<Scout> = {}): Scout => ({
  ...base, id, name: kana, name_kana: kana, gender: null, birth_date: null, joined_on: null,
  registration_no: null, school: null, status: 'active', left_on: null, note: null, ...extra,
});
const den = (id: string, name: string, sort_order: number): Den => ({
  ...base, id, fiscal_year: 2026, name, leader_member_id: null, sort_order,
});
const enrollment = (scoutId: string, denId: string | null, fiscal_year = 2026, extra: Partial<Enrollment> = {}): Enrollment => ({
  ...base, id: `e-${scoutId}-${fiscal_year}`, fiscal_year, scout_id: scoutId, den_id: denId, grade: null, rank: null,
  role_term1: null, role_term2: null, role_term3: null, ...extra,
});
const att = (scoutId: string, status: Attendance['status'], extra: Partial<Attendance> = {}): Attendance => ({
  ...base, id: `a-${scoutId}`, activity_id: 'act', scout_id: scoutId, status, note: null, ...extra,
});

const dens = [den('d2', '2組', 2), den('d1', '1組', 1)];
const scouts = [scout('s1', 'あおき'), scout('s2', 'いとう'), scout('s3', 'うえだ'), scout('s4', 'えんどう')];
const enrollments = [enrollment('s1', 'd1'), enrollment('s2', 'd2'), enrollment('s3', 'd1'), enrollment('s4', null)];

describe('buildRoster', () => {
  it('隊全体の活動：その年度の所属者を組の順・かな順に並べる（組未設定は最後）', () => {
    const r = buildRoster({ activity: { id: 'act' }, fiscalYear: 2026, scouts, enrollments, dens, attendances: [] });
    expect(r.usedFallback).toBe(false);
    expect(r.groups.map((g) => [g.den?.name ?? null, g.rows.map((x) => x.scout.id)])).toEqual([
      ['1組', ['s1', 's3']],
      ['2組', ['s2']],
      [null, ['s4']],
    ]);
  });

  it('その年度に所属していなくても、記録済みの出欠があれば表示する', () => {
    const r = buildRoster({
      activity: { id: 'act' }, fiscalYear: 2026, scouts: [...scouts, scout('s6', 'かとう')], enrollments, dens,
      attendances: [att('s6', 'late')],
    });
    expect(r.rows.map((x) => x.scout.id)).toEqual(['s1', 's2', 's3', 's4', 's6']);
    expect(r.rows.at(-1)?.status).toBe('late');
  });

  it('古い版の出欠（absent_notified）は欠席として扱う', () => {
    const r = buildRoster({
      activity: { id: 'act' }, fiscalYear: 2026, scouts, enrollments, dens,
      attendances: [att('s1', 'absent_notified' as Attendance['status'])],
    });
    expect(r.rows[0].status).toBe('absent');
    expect(r.counts.absent).toBe(1);
  });

  it('別の年度の所属や、論理削除された所属・スカウト・出欠は使わない', () => {
    const r = buildRoster({
      activity: { id: 'act' }, fiscalYear: 2026,
      scouts: [...scouts, scout('s5', 'おの', { deleted_at: '2026-05-01T00:00:00Z' })],
      enrollments: [...enrollments, enrollment('s5', 'd1'), enrollment('s1', 'd2', 2025),
        enrollment('s2', 'd2', 2026, { id: 'dup', deleted_at: '2026-05-01T00:00:00Z' })],
      dens,
      attendances: [att('s1', 'absent', { deleted_at: '2026-05-01T00:00:00Z' })],
    });
    expect(r.rows.map((x) => x.scout.id)).toEqual(['s1', 's2', 's3', 's4']);
    expect(r.rows[0].status).toBeNull();
  });

  it('退団済みでも、その年度に所属していれば表示する（過去の活動のため）', () => {
    const r = buildRoster({
      activity: { id: 'act' }, fiscalYear: 2026,
      scouts: [scout('s1', 'あおき', { status: 'left' })], enrollments: [enrollment('s1', 'd1')], dens, attendances: [],
    });
    expect(r.rows).toHaveLength(1);
  });

  it('その年度の所属が1件もなければ、在籍中の全員を表示する', () => {
    const r = buildRoster({
      activity: { id: 'act' }, fiscalYear: 2026,
      scouts: [...scouts, scout('s9', 'わだ', { status: 'advanced' })], enrollments: [], dens, attendances: [],
    });
    expect(r.usedFallback).toBe(true);
    expect(r.rows.map((x) => x.scout.id)).toEqual(['s1', 's2', 's3', 's4']);
    expect(r.groups).toHaveLength(1);
  });

  it('他の活動の出欠は混ざらない', () => {
    const r = buildRoster({
      activity: { id: 'act' }, fiscalYear: 2026, scouts, enrollments, dens,
      attendances: [att('s1', 'present', { activity_id: 'other' })],
    });
    expect(r.counts.none).toBe(4);
  });
});

describe('countStatuses', () => {
  it('状態ごとの件数と合計', () => {
    expect(
      countStatuses([{ status: 'present' }, { status: 'late' }, { status: 'excused' }, { status: 'absent' }, { status: null }]),
    ).toEqual({ present: 1, absent: 1, excused: 1, late: 1, early_leave: 0, none: 1, total: 5 });
  });
});

describe('normalizeStatus', () => {
  it('5種類はそのまま、未入力は null、知らない値は欠席', () => {
    expect(normalizeStatus('early_leave')).toBe('early_leave');
    expect(normalizeStatus(null)).toBeNull();
    expect(normalizeStatus('absent_notified')).toBe('absent');
  });
});

describe('buildScoutGroups', () => {
  it('その年度の所属者（在籍中のみ）を組ごとに、組の順・かな順で並べる', () => {
    const r = buildScoutGroups({
      fiscalYear: 2026,
      scouts: [...scouts, scout('s5', 'おの', { status: 'left' }), scout('s6', 'かとう')],
      enrollments: [...enrollments, enrollment('s5', 'd1')],
      dens,
    });
    expect(r.usedFallback).toBe(false);
    expect(r.groups.map((g) => [g.den?.name ?? null, g.scouts.map((s) => s.id)])).toEqual([
      ['1組', ['s1', 's3']],
      ['2組', ['s2']],
      [null, ['s4']],
    ]);
  });

  it('その年度の所属がなければ在籍中の全員を組未設定として返す', () => {
    const r = buildScoutGroups({ fiscalYear: 2027, scouts, enrollments, dens });
    expect(r.usedFallback).toBe(true);
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0].den).toBeNull();
    expect(r.groups[0].scouts.map((s) => s.id)).toEqual(['s1', 's2', 's3', 's4']);
  });
});
