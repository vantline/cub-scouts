import { describe, expect, it } from 'vitest';
import type { Completion, CurriculumItem } from '../../db/db';
import {
  buildForest,
  countProgress,
  indexCompletions,
  indexForest,
  isValidOn,
  leavesOf,
  matchesQuery,
  pathOf,
} from './tree';

const item = (id: string, parent: string | null, extra: Partial<CurriculumItem> = {}): CurriculumItem => ({
  id,
  book_type: 'cubbook',
  parent_id: parent,
  level: 1,
  code: id,
  name: `項目${id}`,
  sort_order: 0,
  required_count: null,
  valid_from: null,
  valid_to: null,
  server_updated_at: '2026-12-01T00:00:00Z',
  updated_by: null,
  deleted_at: null,
  ...extra,
});

const items: CurriculumItem[] = [
  item('A', null, { sort_order: 2 }),
  item('B', null, { sort_order: 1 }),
  item('A-2', 'A', { level: 2, code: 'A-10' }),
  item('A-1', 'A', { level: 2, code: 'A-2' }),
  item('A-1-1', 'A-1', { level: 3 }),
  item('A-1-2', 'A-1', { level: 3 }),
  item('B-1', 'B', { level: 2, deleted_at: '2026-12-01T00:00:00Z' }),
  item('B-1-1', 'B-1', { level: 3 }), // 親が削除されている
  item('C', null, { book_type: 'challenge' }),
  item('OLD', 'A', { level: 2, valid_to: '2025-03-31' }),
];

describe('buildForest', () => {
  it('sort_order → code（数値順）で並べ、削除された項目とその子孫は含めない', () => {
    const forest = buildForest(items, { bookType: 'cubbook', date: '2026-12-05' });
    expect(forest.map((n) => n.item.id)).toEqual(['B', 'A']);
    expect(forest[0].children).toEqual([]);
    expect(forest[1].children.map((n) => n.item.id)).toEqual(['A-1', 'A-2']); // A-2 < A-10
    expect(indexForest(forest).has('B-1-1')).toBe(false);
  });

  it('指定日に有効でない項目は除く。日付を指定しなければ含める', () => {
    expect(indexForest(buildForest(items, { date: '2026-12-05' })).has('OLD')).toBe(false);
    expect(indexForest(buildForest(items, { date: '2025-03-31' })).has('OLD')).toBe(true);
    expect(indexForest(buildForest(items)).has('OLD')).toBe(true);
  });

  it('book_type で絞り込む', () => {
    expect(buildForest(items, { bookType: 'challenge' }).map((n) => n.item.id)).toEqual(['C']);
  });
});

describe('isValidOn', () => {
  it('valid_from / valid_to の両端を含む', () => {
    const r = { valid_from: '2026-04-01', valid_to: '2027-03-31' };
    expect(isValidOn(r, '2026-03-31')).toBe(false);
    expect(isValidOn(r, '2026-04-01')).toBe(true);
    expect(isValidOn(r, '2027-03-31')).toBe(true);
    expect(isValidOn(r, '2027-04-01')).toBe(false);
    expect(isValidOn({ valid_from: null, valid_to: null }, '2000-01-01')).toBe(true);
  });
});

describe('末端・経路・進捗', () => {
  const forest = buildForest(items, { bookType: 'cubbook', date: '2026-12-05' });
  const index = indexForest(forest);
  const a = index.get('A')!;

  it('leavesOf は子のないノードを返す（子のないノード自身も末端）', () => {
    expect(leavesOf(a).map((n) => n.item.id)).toEqual(['A-1-1', 'A-1-2', 'A-2']);
    expect(leavesOf(index.get('B')!).map((n) => n.item.id)).toEqual(['B']);
  });

  it('pathOf は根からの経路', () => {
    expect(pathOf(index.get('A-1-2')!).map((i) => i.id)).toEqual(['A', 'A-1', 'A-1-2']);
  });

  it('countProgress は末端の完了数を数える（末端以外の完了は数えない）', () => {
    expect(countProgress(a, new Set(['A-1-1', 'A-2', 'A-1', 'X']))).toEqual({ done: 2, total: 3 });
    expect(countProgress(index.get('A-1')!, new Set())).toEqual({ done: 0, total: 2 });
  });
});

describe('indexCompletions', () => {
  it('論理削除された完了記録は含めない', () => {
    const c = (id: string, scout: string, itemId: string, deleted: string | null = null) =>
      ({ id, scout_id: scout, item_id: itemId, deleted_at: deleted }) as Completion;
    const idx = indexCompletions([c('1', 's1', 'A-1-1'), c('2', 's1', 'A-2', '2026-12-01'), c('3', 's2', 'A-2')]);
    expect([...idx.get('s1')!.keys()]).toEqual(['A-1-1']);
    expect([...idx.get('s2')!.keys()]).toEqual(['A-2']);
  });
});

describe('matchesQuery', () => {
  it('番号・名前の部分一致。全角半角・大文字小文字を区別しない', () => {
    const i = { code: 'U-1', name: 'なわ結び' };
    expect(matchesQuery(i, '')).toBe(true);
    expect(matchesQuery(i, 'ｕ－１')).toBe(true);
    expect(matchesQuery(i, 'なわ')).toBe(true);
    expect(matchesQuery(i, 'テント')).toBe(false);
  });
});
