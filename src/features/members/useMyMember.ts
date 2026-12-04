import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Member, type Troop } from '../../db/db';
import { useUserId } from '../auth/AuthProvider';

export type MyMember =
  | { state: 'loading' }
  /** ローカルにまだ自分の members 行がない（初回同期前、または隊に登録されていない） */
  | { state: 'none' }
  | { state: 'ok'; member: Member; troop: Troop | null; isAdmin: boolean };

/** ログイン中のユーザーの、隊でのメンバー情報（権限の出し分けは利便性のため。実際の制御は RLS） */
export function useMyMember(): MyMember {
  const userId = useUserId();
  const result = useLiveQuery(async () => {
    const member = await db.members
      .where('user_id')
      .equals(userId)
      .filter((m) => m.active)
      .first();
    if (!member) return { state: 'none' as const };
    const troop = (await db.troops.get(member.troop_id)) ?? null;
    return { state: 'ok' as const, member, troop, isAdmin: member.role === 'admin' };
  }, [userId]);
  return result ?? { state: 'loading' };
}
