/**
 * 隊の設定（admin だけ。docs/screens.md「設定」）。
 *
 * troops は端末へ pull するだけのテーブルなので、同期を通さず、admin がオンラインのときだけ直接更新する
 * （CLAUDE.md 方針2の例外。リーダー管理と同じ扱い。権限は RLS の troops_update で admin に限る）。
 * 変更は次の同期で各端末の troops に届く。
 */
import { supabase } from '../../lib/supabase';
import { STALL_DAYS_MAX, STALL_DAYS_MIN } from '../curriculum/stall';

/** 入力された判定日数を検証する。正しければ数値、そうでなければエラーの文言 */
export function parseStallDays(input: string): number | string {
  const v = input.trim();
  if (!/^\d+$/.test(v)) return '日数を数字で入力してください';
  const n = Number(v);
  if (n < STALL_DAYS_MIN || n > STALL_DAYS_MAX) return `${STALL_DAYS_MIN}〜${STALL_DAYS_MAX}日で入力してください`;
  return n;
}

export async function updateStallDays(troopId: string, days: number): Promise<void> {
  const { data, error } = await supabase.from('troops').update({ stall_days: days }).eq('id', troopId).select('id');
  if (error) throw new Error(error.message);
  // RLS で弾かれると、エラーではなく 0 件になる
  if (!data || data.length === 0) throw new Error('変更できませんでした（管理者だけが変更できます）');
}
