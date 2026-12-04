import type { Completion } from '../../db/db';
import { saveRow, softDelete } from '../../db/write';
import { formatDateJa } from '../../lib/dates';
import { completionId } from '../../lib/uuid';

/**
 * 細目の完了をタップで切り替える。
 * - 未完了 → 指定日で完了にする（id は (scout, item) から決まるので、取り消し済みの行は復活する）
 * - 同じ日に完了済み → そのまま取り消す（押し間違いをすぐ直せるように）
 * - 別の日に完了済み → 確認してから取り消す
 */
export async function toggleCompletion(args: {
  troopId: string;
  scoutId: string;
  itemId: string;
  date: string;
  existing: Completion | undefined;
  scoutName: string;
  confirm?: (message: string) => boolean;
}) {
  const { existing } = args;
  if (!existing) {
    await saveRow('completions', {
      id: completionId(args.scoutId, args.itemId),
      troop_id: args.troopId,
      scout_id: args.scoutId,
      item_id: args.itemId,
      completed_on: args.date,
      note: null,
    });
    return;
  }
  const ask = args.confirm ?? ((m: string) => window.confirm(m));
  if (existing.completed_on !== args.date && !ask(`${args.scoutName}さんの ${formatDateJa(existing.completed_on)} の完了を取り消しますか？`)) {
    return;
  }
  await softDelete('completions', existing.id);
}
