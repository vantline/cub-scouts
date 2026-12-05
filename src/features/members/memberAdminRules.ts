/** リーダー管理の型と、サーバーを使わない判定（supabase を読み込まないので、環境変数なしでテストできる） */
export type MemberRole = 'admin' | 'leader';
export const MEMBER_ROLE_LABELS: Record<MemberRole, string> = { admin: '管理者', leader: 'リーダー' };

export type AdminMember = {
  member_id: string;
  user_id: string;
  display_name: string;
  role: MemberRole;
  active: boolean;
  email: string | null;
  last_sign_in_at: string | null;
  banned: boolean;
};

/** 仮パスワードの候補（12文字。読み間違えやすい 0/O・1/l/I は使わない） */
export function generateTempPassword(length = 12): string {
  const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

/** 有効な管理者が最低1人残るか（画面での事前チェック。DB のトリガーでも止める） */
export function wouldLeaveNoAdmin(members: AdminMember[], target: string, next: { role: MemberRole; active: boolean }): boolean {
  const remaining = members.filter((m) =>
    m.member_id === target ? next.role === 'admin' && next.active : m.role === 'admin' && m.active,
  );
  return remaining.length === 0;
}
