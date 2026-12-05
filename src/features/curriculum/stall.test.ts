import { describe, expect, it } from 'vitest';
import type { Award, Completion, CurriculumItem } from '../../db/db';
import { daysBetween, findStalledScouts, STALL_DAYS, stallDaysOf } from './stall';
import type { Rank } from './tree';

const item = (id: string, parent: string | null, level: number, code = id): CurriculumItem => ({
  id,
  book_type: 'cubbook',
  parent_id: parent,
  level,
  code,
  name: id,
  sort_order: 0,
  required_count: null,
  valid_from: null,
  valid_to: null,
  server_updated_at: '2026-04-01T00:00:00Z',
  updated_by: null,
  deleted_at: null,
});

// くま（K）：細目 2 つ
const items = [item('K', null, 1, 'K'), item('K-1', 'K', 2), item('K-1-1', 'K-1', 3), item('K-1-1-1', 'K-1-1', 4), item('K-1-1-2', 'K-1-1', 4)];

const done = (scout: string, itemId: string, on: string, deleted = false): Completion =>
  ({ id: `${scout}-${itemId}`, troop_id: 't', scout_id: scout, item_id: itemId, completed_on: on, note: null, deleted_at: deleted ? 'x' : null }) as Completion;

const run = (opts: { completions?: Completion[]; awards?: Award[]; today?: string; joined?: string | null; rank?: Rank | null }) =>
  findStalledScouts({
    scouts: [{ id: 's', joined_on: opts.joined ?? null }],
    rankByScout: new Map(opts.rank === null ? [] : [['s', opts.rank ?? 'kuma']]),
    items,
    completions: opts.completions ?? [],
    awards: opts.awards ?? [],
    fiscalYear: 2026,
    startMonth: 4,
    today: opts.today ?? '2026-12-06',
  }).get('s');

describe('daysBetween', () => {
  it('日数の差', () => {
    expect(daysBetween('2026-10-22', '2026-12-06')).toBe(45);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });
});

describe('findStalledScouts', () => {
  it(`最後の完了から ${STALL_DAYS} 日以上たっていれば検知する（ちょうど ${STALL_DAYS} 日から）`, () => {
    expect(run({ completions: [done('s', 'K-1-1-1', '2026-10-22')] })).toEqual({ since: '2026-10-22', days: 45, hasCompletion: true });
    expect(run({ completions: [done('s', 'K-1-1-1', '2026-10-23')] })).toBeUndefined();
  });

  it('完了がなければ年度の初日（入隊が後なら入隊日）から数える', () => {
    expect(run({})).toEqual({ since: '2026-04-01', days: 249, hasCompletion: false });
    expect(run({ joined: '2026-11-01' })).toBeUndefined();
    expect(run({ joined: '2026-10-01' })?.since).toBe('2026-10-01');
  });

  it('前年度の完了は年度の初日に置き換える。取り消した完了・未来の日付は数えない', () => {
    expect(run({ completions: [done('s', 'K-1-1-1', '2026-03-01')] })?.since).toBe('2026-04-01');
    expect(run({ completions: [done('s', 'K-1-1-1', '2026-12-01', true)] })?.since).toBe('2026-04-01');
    expect(run({ completions: [done('s', 'K-1-1-1', '2026-12-20')] })?.since).toBe('2026-04-01');
  });

  it('ほかの年次の細目の完了は進みに数えない', () => {
    expect(run({ rank: 'shika', completions: [done('s', 'K-1-1-1', '2026-12-01')] })).toBeUndefined(); // しかのマスタがない
    expect(run({ completions: [done('s', 'S-1-1-1', '2026-12-01')] })?.since).toBe('2026-04-01');
  });

  it('細目を全部終えた人・課程の修了を記録した人・年次のない人は対象外', () => {
    expect(run({ completions: [done('s', 'K-1-1-1', '2026-05-01'), done('s', 'K-1-1-2', '2026-05-02')] })).toBeUndefined();
    const award = { id: 'a', scout_id: 's', item_id: 'K', completed_on: '2026-06-01', awarded_on: null, deleted_at: null } as Award;
    expect(run({ awards: [award] })).toBeUndefined();
    expect(run({ awards: [{ ...award, completed_on: null }] })).toBeDefined();
    expect(run({ rank: null })).toBeUndefined();
  });

  it('今日が選択中の年度に入っていなければ検知しない', () => {
    expect(run({ today: '2027-04-10' })).toBeUndefined();
  });
});

describe('判定日数（隊の設定）', () => {
  it('隊の stall_days を使い、無ければ既定の 45 日', () => {
    expect(stallDaysOf({ stall_days: 30 })).toBe(30);
    expect(stallDaysOf({})).toBe(STALL_DAYS);
    expect(stallDaysOf(null)).toBe(STALL_DAYS);
  });

  it('days を渡すとその日数で判定する', () => {
    const args = {
      scouts: [{ id: 's', joined_on: null }],
      rankByScout: new Map([['s', 'kuma' as const]]),
      items,
      completions: [done('s', 'K-1-1-1', '2026-11-06')],
      awards: [],
      fiscalYear: 2026,
      startMonth: 4,
      today: '2026-12-06',
    };
    expect(findStalledScouts(args).get('s')).toBeUndefined();
    expect(findStalledScouts({ ...args, days: 30 }).get('s')?.days).toBe(30);
  });
});
