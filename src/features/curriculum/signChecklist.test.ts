import { describe, expect, it } from 'vitest';
import type { Completion, CurriculumItem, Den } from '../../db/db';
import { buildSignChecklist, checkedCompletionIds } from './signChecklist';

const item = (id: string, parent: string | null, level: number, book: 'cubbook' | 'challenge', name: string, sort = 0): CurriculumItem => ({
  id,
  book_type: book,
  parent_id: parent,
  level,
  code: id,
  name,
  sort_order: sort,
  required_count: null,
  valid_from: null,
  valid_to: null,
  server_updated_at: '',
  updated_by: null,
  deleted_at: null,
});

const items = [
  item('K', null, 1, 'cubbook', 'くま'),
  item('K-1', 'K', 2, 'cubbook', '信仰'),
  item('K-1-1', 'K-1', 3, 'cubbook', '課目A'),
  item('K-1-1-1', 'K-1-1', 4, 'cubbook', '細目1', 1),
  item('K-1-1-2', 'K-1-1', 4, 'cubbook', '細目2', 2),
  item('1', null, 1, 'challenge', '社会生活'),
  item('1-3', '1', 2, 'challenge', '友情'),
];

const c = (id: string, scout: string, itemId: string, on = '2026-12-06', deleted = false) =>
  ({ id, scout_id: scout, item_id: itemId, completed_on: on, deleted_at: deleted ? 'x' : null }) as Completion;
const den = { id: 'd1', name: '1組' } as Den;
const scouts = [
  { id: 'a', name: '青木', deleted_at: null },
  { id: 'b', name: '伊藤', deleted_at: null },
  { id: 'z', name: '鈴木', deleted_at: null },
];

describe('buildSignChecklist', () => {
  it('その日の完了を、組 → スカウト（groups の順）→ マスタの順に並べる。組にいない人は最後', () => {
    const r = buildSignChecklist({
      date: '2026-12-06',
      items,
      scouts,
      groups: [{ den, scouts: [{ id: 'b' }, { id: 'a' }] }],
      completions: [
        c('1', 'a', '1-3'),
        c('2', 'a', 'K-1-1-2'),
        c('3', 'a', 'K-1-1-1'),
        c('4', 'b', 'K-1-1-1', '2026-12-05'), // 別の日
        c('5', 'b', 'K-1-1-2', '2026-12-06', true), // 取り消し
        c('6', 'z', 'K-1-1-1'),
      ],
    });
    expect(r.total).toBe(4);
    expect(r.groups.map((g) => [g.den?.name ?? null, g.scouts.map((s) => s.scout.name)])).toEqual([
      ['1組', ['青木']],
      [null, ['鈴木']],
    ]);
    expect(r.groups.map((g) => !!g.other)).toEqual([false, true]);
    expect(r.groups[0].scouts[0].rows).toEqual([
      { completionId: '3', book: 'cubbook', label: '1 細目1', context: 'くま ＞ 1 課目A ＞ 1' },
      { completionId: '2', book: 'cubbook', label: '2 細目2', context: 'くま ＞ 1 課目A ＞ 2' },
      { completionId: '1', book: 'challenge', label: '3 友情', context: 'チャレンジ章 ＞ 社会生活' },
    ]);
  });
});

describe('checkedCompletionIds', () => {
  const comp = (id: string, on: string, deleted = false) => ({ id, completed_on: on, deleted_at: deleted ? 'x' : null });
  const chk = (id: string, on: string, deleted = false) => ({ completion_id: id, completed_on: on, deleted_at: deleted ? 'x' : null });

  it('外していない・完了日がチェックしたときと同じ・完了が取り消されていないチェックだけ有効', () => {
    const completions = [comp('a', '2026-12-06'), comp('b', '2026-12-06'), comp('c', '2026-12-13'), comp('d', '2026-12-06', true)];
    const checks = [chk('a', '2026-12-06'), chk('b', '2026-12-06', true), chk('c', '2026-12-06'), chk('d', '2026-12-06'), chk('x', '2026-12-06')];
    expect(checkedCompletionIds(checks, completions)).toEqual(new Set(['a']));
  });
});
