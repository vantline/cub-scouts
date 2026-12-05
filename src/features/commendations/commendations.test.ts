import { describe, expect, it } from 'vitest';
import type { Activity, Attendance, Commendation, Den, Enrollment } from '../../db/db';
import { attendeesOf, commendationEntries, countCommendations, summarizeTitles, titleSuggestions } from './commendations';

const base = { troop_id: 't', client_updated_at: '2026-01-01T00:00:00Z', deleted_at: null, _dirty: 0 as const };
const act = (id: string, held_on: string, extra: Partial<Activity> = {}): Activity => ({
  ...base, id, held_on, kind: 'troop_meeting', title: id, place: null, target_den_id: null, note: null, ...extra,
});
const att = (activityId: string, scoutId: string, status: Attendance['status'], extra: Partial<Attendance> = {}): Attendance => ({
  ...base, id: `${activityId}-${scoutId}`, activity_id: activityId, scout_id: scoutId, status, note: null, ...extra,
});
const den = (id: string, fiscal_year = 2026, extra: Partial<Den> = {}): Den => ({
  ...base, id, fiscal_year, name: id, leader_member_id: null, sort_order: 0, ...extra,
});
const enr = (scoutId: string, denId: string, fiscal_year = 2026): Enrollment => ({
  ...base, id: `e-${scoutId}-${fiscal_year}`, fiscal_year, scout_id: scoutId, den_id: denId, grade: null, rank: null,
  role_term1: null, role_term2: null, role_term3: null,
});
let seq = 0;
const com = (activityId: string, kind: Commendation['kind'], title: string, target: string, extra: Partial<Commendation> = {}): Commendation => ({
  ...base, id: `c${++seq}`, client_updated_at: `2026-01-01T00:00:${String(seq).padStart(2, '0')}Z`, activity_id: activityId, kind, title,
  scout_id: kind === 'individual' ? target : null, den_id: kind === 'den' ? target : null, note: null, ...extra,
});

const activities = [act('a1', '2026-05-10'), act('a2', '2026-06-07'), act('old', '2026-03-29'), act('del', '2026-07-01', { deleted_at: '2026-07-02T00:00:00Z' })];
const attendances = [
  att('a1', 's1', 'present'), att('a1', 's2', 'late'), att('a1', 's3', 'absent'), att('a1', 's4', 'early_leave'),
  att('a1', 's5', 'excused'), att('a1', 's6', 'present', { deleted_at: '2026-05-11T00:00:00Z' }),
  att('a2', 's1', 'present'),
];
const dens = [den('d1'), den('d2'), den('gone', 2026, { deleted_at: '2026-05-01T00:00:00Z' }), den('d1-2025', 2025)];
const enrollments = [enr('s1', 'd1'), enr('s2', 'd1'), enr('s3', 'd1'), enr('s4', 'd2'), enr('s5', 'd2'), enr('s6', 'd1'), enr('s2', 'd1-2025', 2025)];
const input = { activities, attendances, dens, enrollments, startMonth: 4 };

describe('attendeesOf', () => {
  it('出席・遅刻・早退を出席として数える（公休・欠席・論理削除は数えない）', () => {
    expect([...attendeesOf('a1', attendances)].sort()).toEqual(['s1', 's2', 's4']);
  });
});

describe('commendationEntries', () => {
  it('組賞の受賞者は、その年度にその組に所属していて、その活動に出席した人', () => {
    const entries = commendationEntries({ ...input, commendations: [com('a1', 'den', '元気賞', 'd1'), com('a1', 'den', '元気賞', 'd2')] });
    expect(entries.map((e) => [e.den?.id, e.recipients])).toEqual([
      ['d1', ['s1', 's2']],
      ['d2', ['s4']],
    ]);
  });

  it('個人賞は scout_id。出席していなくても消さない', () => {
    const entries = commendationEntries({ ...input, commendations: [com('a1', 'individual', 'がんばった賞', 's3')] });
    expect(entries[0].recipients).toEqual(['s3']);
  });

  it('削除された表彰・削除された活動・削除された組は数えない。期間で絞り込み、活動日の順に並べる', () => {
    const entries = commendationEntries(
      {
        ...input,
        commendations: [
          com('a2', 'individual', 'B', 's1'),
          com('a1', 'individual', 'A', 's1'),
          com('a1', 'individual', 'x', 's1', { deleted_at: '2026-05-11T00:00:00Z' }),
          com('del', 'individual', 'x', 's1'),
          com('old', 'individual', '前年度', 's1'),
          com('a1', 'den', '消えた組', 'gone'),
        ],
      },
      ['2026-04-01', '2027-03-31'],
    );
    expect(entries.map((e) => [e.commendation.title, e.recipients])).toEqual([
      ['A', ['s1']],
      ['消えた組', []],
      ['B', ['s1']],
    ]);
  });
});

describe('countCommendations', () => {
  it('スカウトは個人賞・組賞・合計と賞の名前、組は組賞の数だけ', () => {
    const entries = commendationEntries({
      ...input,
      commendations: [
        com('a1', 'den', '元気賞', 'd1'),
        com('a1', 'individual', 'がんばった賞', 's1'),
        com('a2', 'individual', 'がんばった賞', 's1'),
        com('a1', 'individual', 'あいさつ賞', 's4'),
      ],
    });
    const { byScout, byDen } = countCommendations(entries);
    expect(byScout.get('s1')).toEqual({ individual: 2, den: 1, total: 3, titles: ['元気賞', 'がんばった賞', 'がんばった賞'] });
    expect(byScout.get('s2')).toEqual({ individual: 0, den: 1, total: 1, titles: ['元気賞'] });
    expect(byScout.get('s3')).toBeUndefined();
    expect(byDen.get('d1')).toEqual({ count: 1, titles: ['元気賞'] });
    expect(byDen.get('d2')).toBeUndefined(); // 個人賞は組の数に入れない
  });
});

describe('titleSuggestions / summarizeTitles', () => {
  it('使った回数の多い順。削除したものは候補にしない', () => {
    expect(
      titleSuggestions([
        com('a1', 'individual', '元気賞', 's1'),
        com('a1', 'individual', 'がんばった賞', 's1'),
        com('a1', 'individual', 'がんばった賞', 's2'),
        com('a1', 'individual', '消した賞', 's2', { deleted_at: '2026-05-01T00:00:00Z' }),
      ]),
    ).toEqual(['がんばった賞', '元気賞']);
  });

  it('同じ名前をまとめる', () => {
    expect(summarizeTitles(['A', 'B', 'A'])).toBe('A×2・B');
    expect(summarizeTitles([])).toBe('');
  });
});
