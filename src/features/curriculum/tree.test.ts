import { describe, expect, it } from 'vitest';
import type { Completion, CurriculumItem } from '../../db/db';
import {
  buildForest,
  countProgress,
  indexCompletions,
  indexForest,
  isValidOn,
  itemLabel,
  pathOf,
  rankRoot,
  unitsOf,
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

describe('経路', () => {
  it('pathOf は根からの経路', () => {
    const index = indexForest(buildForest(items, { bookType: 'cubbook', date: '2026-12-05' }));
    expect(pathOf(index.get('A-1-2')!).map((i) => i.id)).toEqual(['A', 'A-1', 'A-1-2']);
  });
});

describe('完了の単位と進捗（カブブックは細目、チャレンジ章は課目）', () => {
  const cub = (code: string, parent: string | null, level: number) =>
    item(`cub:${code}`, parent && `cub:${parent}`, { code, level, name: code });
  const ch = (code: string, parent: string | null, level: number) =>
    item(`ch:${code}`, parent && `ch:${parent}`, { code, level, name: code, book_type: 'challenge' });
  const master = [
    cub('U', null, 1), cub('U-1', 'U', 2), cub('U-1-1', 'U-1', 3), cub('U-1-1-1', 'U-1-1', 4), cub('U-1-1-2', 'U-1-1', 4),
    cub('U-1-2', 'U-1', 3), cub('U-1-2-1', 'U-1-2', 4),
    cub('K', null, 1), cub('K-1', 'K', 2), cub('K-1-1', 'K-1', 3), cub('K-1-1-1', 'K-1-1', 4),
    ch('1', null, 1), ch('1-1', '1', 2), ch('1-1-1', '1-1', 3), ch('1-1-2', '1-1', 3), ch('1-2', '1', 2),
  ];
  const forest = buildForest(master);
  const index = indexForest(forest);

  it('unitsOf：カブブックは細目（level 4）、チャレンジ章は課目（level 2）。細目より下は対象外', () => {
    expect(unitsOf(index.get('cub:U')!).map((n) => n.item.code)).toEqual(['U-1-1-1', 'U-1-1-2', 'U-1-2-1']);
    expect(unitsOf(index.get('ch:1')!).map((n) => n.item.code)).toEqual(['1-1', '1-2']);
    expect(unitsOf(index.get('ch:1-1-1')!)).toEqual([]);
  });

  it('countProgress は完了の単位だけを数える', () => {
    const done = new Set(['cub:U-1-1-1', 'cub:U-1', 'cub:K-1-1-1']);
    expect(countProgress(index.get('cub:U')!, done)).toEqual({ done: 1, total: 3 });
    expect(countProgress(index.get('ch:1')!, new Set(['ch:1-2', 'ch:1-1-1']))).toEqual({ done: 1, total: 2 });
  });

  it('rankRoot は年次の根を返す', () => {
    expect(rankRoot(forest, 'kuma')?.item.code).toBe('K');
    expect(rankRoot(forest, 'shika')).toBeUndefined();
  });

  it('itemLabel は code の最後の番号と名前。年次は番号を出さない', () => {
    expect(itemLabel({ code: 'U-1-5-2', name: '細目', book_type: 'cubbook', level: 4 })).toBe('2 細目');
    expect(itemLabel({ code: 'U', name: 'うさぎ', book_type: 'cubbook', level: 1 })).toBe('うさぎ');
    expect(itemLabel({ code: '3-10', name: '特技博士', book_type: 'challenge', level: 2 })).toBe('10 特技博士');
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
