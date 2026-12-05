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

// 2026年度に小4（しか）
const B = { birth_date: '2016-08-01' };
const dens = [den('d2', '2組', 2), den('d1', '1組', 1)];
const scouts = [scout('s1', 'あおき', B), scout('s2', 'いとう', B), scout('s3', 'うえだ', B), scout('s4', 'えんどう', B)];
const enrollments = [enrollment('s1', 'd1'), enrollment('s2', 'd2'), enrollment('s3', 'd1'), enrollment('s4', null)];
const activity = { id: 'act', held_on: '2026-06-07' };

describe('buildRoster', () => {
  it('活動日に名簿に入る人を組の順・かな順に並べる（組未設定は最後）', () => {
    const r = buildRoster({ activity, fiscalYear: 2026, scouts, enrollments, dens, attendances: [] });
    expect(r.groups.map((g) => [g.den?.name ?? null, g.rows.map((x) => x.scout.id)])).toEqual([
      ['1組', ['s1', 's3']],
      ['2組', ['s2']],
      [null, ['s4']],
    ]);
    expect(r.missingBirthDate).toBe(0);
  });

  it('年度所属がなくても小3〜小5 なら組未設定で出す。対象年齢外・生年月日なしは出さない', () => {
    const r = buildRoster({
      activity, fiscalYear: 2026,
      scouts: [...scouts, scout('s7', 'き', { birth_date: '2014-12-01' }), scout('s8', 'く', { birth_date: '2018-04-02' }), scout('s9', 'け')],
      enrollments: [], dens, attendances: [],
    });
    expect(r.groups).toHaveLength(1);
    expect(r.rows.map((x) => x.scout.id)).toEqual(['s1', 's2', 's3', 's4']);
    expect(r.missingBirthDate).toBe(1);
  });

  it('組の中は、くま → しか → うさぎ、同じ年次はふりがな順', () => {
    const r = buildRoster({
      activity, fiscalYear: 2026,
      scouts: [
        scout('u1', 'あ', { birth_date: '2017-06-01' }), // うさぎ
        scout('k1', 'た', { birth_date: '2015-06-01' }), // くま
        scout('s1', 'か', { birth_date: '2016-06-01' }), // しか
        scout('k2', 'さ', { birth_date: '2016-03-01' }), // 早生まれでくま
        scout('u2', 'い', { birth_date: '2018-04-01' }), // 早生まれでうさぎ
      ],
      enrollments: ['u1', 'k1', 's1', 'k2', 'u2'].map((id) => enrollment(id, 'd1')), dens, attendances: [],
    });
    expect(r.rows.map((x) => x.scout.id)).toEqual(['k2', 'k1', 's1', 'u1', 'u2']);
  });

  it('名簿に入らなくても、記録済みの出欠があれば表示する', () => {
    const r = buildRoster({
      activity, fiscalYear: 2026, scouts: [...scouts, scout('s6', 'かとう', { birth_date: '2010-01-01' })], enrollments, dens,
      attendances: [att('s6', 'late')],
    });
    expect(r.rows.map((x) => x.scout.id)).toEqual(['s1', 's2', 's3', 's4', 's6']);
    expect(r.rows.at(-1)?.status).toBe('late');
  });

  it('古い版の出欠（absent_notified）は欠席として扱う', () => {
    const r = buildRoster({
      activity, fiscalYear: 2026, scouts, enrollments, dens,
      attendances: [att('s1', 'absent_notified' as Attendance['status'])],
    });
    expect(r.rows[0].status).toBe('absent');
    expect(r.counts.absent).toBe(1);
  });

  it('別の年度の所属や、論理削除された所属・組・スカウト・出欠は使わない', () => {
    const r = buildRoster({
      activity, fiscalYear: 2026,
      scouts: [...scouts, scout('s5', 'おの', { ...B, deleted_at: '2026-05-01T00:00:00Z' })],
      enrollments: [enrollment('s1', 'd1'), enrollment('s2', 'gone'), enrollment('s3', 'd2', 2025), enrollment('s5', 'd1')],
      dens: [...dens, { ...den('gone', '消えた組', 0), deleted_at: '2026-05-01T00:00:00Z' }],
      attendances: [att('s1', 'absent', { deleted_at: '2026-05-01T00:00:00Z' })],
    });
    expect(r.groups.map((g) => [g.den?.name ?? null, g.rows.map((x) => x.scout.id)])).toEqual([
      ['1組', ['s1']],
      [null, ['s2', 's3', 's4']],
    ]);
    expect(r.rows[0].status).toBeNull();
  });

  it('休隊・退団の人は、休隊日・退団日が活動日より後のときだけ出す', () => {
    const r = buildRoster({
      activity, fiscalYear: 2026,
      scouts: [
        scout('a', 'あ', { ...B, status: 'left', left_on: '2026-06-08' }),
        scout('b', 'い', { ...B, status: 'left', left_on: '2026-06-07' }),
        scout('c', 'う', { ...B, status: 'suspended', left_on: '2026-09-01' }),
        scout('d', 'え', { ...B, status: 'suspended', left_on: '2026-04-01' }),
        scout('e', 'お', { ...B, status: 'left', left_on: null }),
      ],
      enrollments: [], dens, attendances: [],
    });
    expect(r.rows.map((x) => x.scout.id)).toEqual(['a', 'c']);
  });

  it('入隊日が活動日より後の人は出さない', () => {
    const r = buildRoster({
      activity, fiscalYear: 2026,
      scouts: [scout('a', 'あ', { ...B, joined_on: '2026-06-07' }), scout('b', 'い', { ...B, joined_on: '2026-06-08' })],
      enrollments: [], dens, attendances: [],
    });
    expect(r.rows.map((x) => x.scout.id)).toEqual(['a']);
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
  it('今の名簿（在籍中で小3〜小5）を組ごとに組の順・かな順で並べ、年次を生年月日から決める', () => {
    const r = buildScoutGroups({
      fiscalYear: 2026,
      scouts: [
        scout('s1', 'あおき', { birth_date: '2017-06-01' }),
        scout('s2', 'いとう', { birth_date: '2015-05-01' }),
        scout('s3', 'うえだ', { birth_date: '2016-06-01' }),
        scout('s4', 'えんどう', { birth_date: '2016-06-01' }),
        scout('s5', 'おの', { ...B, status: 'left', left_on: '2026-09-01' }),
        scout('s6', 'かとう', { ...B, status: 'suspended', left_on: '2026-09-01' }),
        scout('s7', 'きむら'),
      ],
      enrollments: [...enrollments, enrollment('s5', 'd1')],
      dens,
    });
    expect(r.groups.map((g) => [g.den?.name ?? null, g.scouts.map((s) => s.id)])).toEqual([
      ['1組', ['s1', 's3']],
      ['2組', ['s2']],
      [null, ['s4']],
    ]);
    expect(Object.fromEntries(r.rankByScout)).toEqual({ s1: 'usagi', s2: 'kuma', s3: 'shika', s4: 'shika' });
    expect(r.missingBirthDate).toBe(1);
  });

  it("order: 'gradeKana' なら組の中を くま → しか → うさぎ → ふりがな順にする（組と役割）", () => {
    const r = buildScoutGroups({
      fiscalYear: 2026,
      scouts: [
        scout('s1', 'あおき', { birth_date: '2017-06-01' }),
        scout('s2', 'いとう', { birth_date: '2015-05-01' }),
        scout('s3', 'うえだ', { birth_date: '2016-06-01' }),
      ],
      enrollments: [enrollment('s1', 'd1'), enrollment('s2', 'd1'), enrollment('s3', 'd1')],
      dens,
      order: 'gradeKana',
    });
    expect(r.groups[0].scouts.map((s) => s.id)).toEqual(['s2', 's3', 's1']);
  });

  it('期間を渡すと、期間中に休隊・退団した人も含める（照会用）', () => {
    const r = buildScoutGroups({
      fiscalYear: 2026,
      scouts: [scout('s1', 'あ', B), scout('s5', 'お', { ...B, status: 'left', left_on: '2026-09-01' })],
      enrollments: [],
      dens,
      period: ['2026-04-01', '2027-03-31'],
    });
    expect(r.groups[0].scouts.map((s) => s.id)).toEqual(['s1', 's5']);
  });
});
