import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/db';
import { completionId } from '../../lib/uuid';
import { toggleCompletion } from './completionActions';

const base = { troopId: 't', scoutId: 's', itemId: 'i', scoutName: '山田' };
const id = completionId('s', 'i');
const current = async () => {
  const row = await db.completions.get(id);
  return row && row.deleted_at === null ? row : undefined;
};

beforeEach(async () => {
  await db.completions.clear();
});

describe('toggleCompletion', () => {
  it('未完了なら指定日で完了にし、同じ日ならそのまま取り消し、もう一度押すと同じ id で復活する', async () => {
    const confirm = vi.fn(() => true);
    await toggleCompletion({ ...base, date: '2026-12-06', existing: undefined, confirm });
    const created = await current();
    expect(created).toMatchObject({ id, completed_on: '2026-12-06', _dirty: 1 });

    await toggleCompletion({ ...base, date: '2026-12-06', existing: created, confirm });
    expect(confirm).not.toHaveBeenCalled();
    expect(await current()).toBeUndefined();
    expect((await db.completions.get(id))?.deleted_at).not.toBeNull(); // 物理削除しない

    await toggleCompletion({ ...base, date: '2026-12-13', existing: undefined, confirm });
    expect(await current()).toMatchObject({ id, completed_on: '2026-12-13' });
    expect(await db.completions.count()).toBe(1);
  });

  it('別の日に完了済みなら確認し、キャンセルされたら何もしない', async () => {
    await toggleCompletion({ ...base, date: '2026-12-06', existing: undefined });
    const created = await current();
    const no = vi.fn(() => false);
    await toggleCompletion({ ...base, date: '2026-12-13', existing: created, confirm: no });
    expect(no).toHaveBeenCalledOnce();
    expect(await current()).toMatchObject({ completed_on: '2026-12-06' });

    await toggleCompletion({ ...base, date: '2026-12-13', existing: created, confirm: () => true });
    expect(await current()).toBeUndefined();
  });
});
