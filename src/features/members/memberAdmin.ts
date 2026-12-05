/**
 * リーダー管理（admin だけ。docs/screens.md「③ リーダー管理」）。
 *
 * members は端末へ同期するだけのテーブル（pull のみ）で、メールアドレス・ログインの停止・パスワードは
 * auth.users にあるので、同期を通さず、admin がオンラインのときだけ DB 関数（supabase/migrations/20261209000000_member_admin.sql）を
 * 直接呼ぶ（CLAUDE.md 方針2の例外。scout_private と同じ扱い）。メールアドレスは画面の state にだけ持ち、端末には保存しない。
 * 変更は次の同期で各端末の members に届く。
 */
import { supabase } from '../../lib/supabase';
import type { AdminMember, MemberRole } from './memberAdminRules';

export * from './memberAdminRules';

/** DB 関数のエラー（日本語のメッセージ）をそのまま画面に出せるようにする */
function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export async function listMembers(troopId: string): Promise<AdminMember[]> {
  const { data, error } = await supabase.rpc('admin_list_members', { p_troop_id: troopId });
  fail(error);
  return (data ?? []) as AdminMember[];
}

export async function addMember(troopId: string, email: string, displayName: string, role: MemberRole): Promise<void> {
  const { error } = await supabase.rpc('admin_add_member', {
    p_troop_id: troopId,
    p_email: email,
    p_display_name: displayName,
    p_role: role,
  });
  fail(error);
}

export async function updateMember(memberId: string, displayName: string, role: MemberRole): Promise<void> {
  const { error } = await supabase.rpc('admin_update_member', { p_member_id: memberId, p_display_name: displayName, p_role: role });
  fail(error);
}

export async function setMemberActive(memberId: string, active: boolean): Promise<void> {
  const { error } = await supabase.rpc('admin_set_member_active', { p_member_id: memberId, p_active: active });
  fail(error);
}

export async function setTempPassword(memberId: string, password: string): Promise<void> {
  const { error } = await supabase.rpc('admin_set_temp_password', { p_member_id: memberId, p_password: password });
  fail(error);
}
