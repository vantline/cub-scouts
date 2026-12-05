/**
 * スカウトの個人情報（保護者氏名・住所）の取得と保存。
 *
 * scout_private は端末（IndexedDB）に保存しない（CLAUDE.md 方針6）ので、同期を通さず、
 * admin がオンラインのときだけ Supabase を直接読み書きする（方針2の例外。2026-12 了承済み）。
 * 読み書きできるのは RLS で admin だけ。取得した値は画面の state にだけ持つ。
 */
import { supabase } from '../../lib/supabase';

export type ScoutPrivate = { guardian_name: string | null; address: string | null };

export async function fetchScoutPrivate(scoutId: string): Promise<ScoutPrivate> {
  const { data, error } = await supabase
    .from('scout_private')
    .select('guardian_name, address')
    .eq('scout_id', scoutId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return { guardian_name: data?.guardian_name ?? null, address: data?.address ?? null };
}

export async function saveScoutPrivate(scoutId: string, troopId: string, value: ScoutPrivate): Promise<void> {
  const { error } = await supabase
    .from('scout_private')
    .upsert({ scout_id: scoutId, troop_id: troopId, ...value }, { onConflict: 'scout_id' });
  if (error) throw new Error(error.message);
}
