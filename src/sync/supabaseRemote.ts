import { isAuthRetryableFetchError, type PostgrestError, type SupabaseClient } from '@supabase/supabase-js';
import { SYNC_TABLES, type PulledTable, type SyncTable } from '../db/db';
import { RemoteError, type AuthGate, type ChangesQuery, type Remote, type ServerRow, type SessionCheck } from './remote';

const TROOP_SCOPED = new Set<string>([...SYNC_TABLES, 'members']);

/** 期限の何ミリ秒前からトークンを更新するか */
const REFRESH_MARGIN_MS = 60_000;

/** PostgREST のエラーを、リトライで直るかどうかで分類する */
export function classifyError(error: PostgrestError | null, status: number): RemoteError {
  const code = error?.code ?? '';
  const message = error?.message ?? `HTTP ${status}`;
  // fetch 自体が失敗した場合、supabase-js は status 0 を返す
  if (status === 0 || /Failed to fetch|NetworkError|fetch failed|Load failed/i.test(message)) {
    return new RemoteError('network', message, code);
  }
  if (status === 401 || code === 'PGRST301' || code === 'PGRST303') {
    return new RemoteError('auth', message, code);
  }
  // 42501 = insufficient_privilege（RLS違反）、23xxx = 制約違反、22xxx = 不正な値
  if (status === 403 || code === '42501' || code.startsWith('23') || code.startsWith('22')) {
    return new RemoteError('rejected', message, code);
  }
  if (status >= 500) return new RemoteError('server', message, code);
  if (status >= 400) return new RemoteError('rejected', message, code);
  return new RemoteError('server', message, code);
}

/** PostgREST の論理式で使う値のクォート（タイムスタンプの `.` や `:` を含むため） */
const quote = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

export function createSupabaseRemote(client: SupabaseClient): Remote {
  return {
    async upsert(table: SyncTable, rows: Record<string, unknown>[]) {
      const { data, error, status } = await client
        .from(table)
        .upsert(rows, { onConflict: 'id', defaultToNull: false })
        .select();
      if (error) throw classifyError(error, status);
      return (data ?? []) as ServerRow[];
    },

    async fetchByIds(table: SyncTable, ids: string[]) {
      if (ids.length === 0) return [];
      const { data, error, status } = await client.from(table).select('*').in('id', ids);
      if (error) throw classifyError(error, status);
      return (data ?? []) as ServerRow[];
    },

    async fetchChanges(table: PulledTable, q: ChangesQuery) {
      let query = client
        .from(table)
        .select('*')
        .order('server_updated_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(q.limit);
      if (q.after) {
        const t = quote(q.after.server_updated_at);
        query = query.or(`server_updated_at.gt.${t},and(server_updated_at.eq.${t},id.gt.${q.after.id})`);
      } else {
        query = query.gt('server_updated_at', q.since);
      }
      if (q.troopId && TROOP_SCOPED.has(table)) query = query.eq('troop_id', q.troopId);
      const { data, error, status } = await query;
      if (error) throw classifyError(error, status);
      return (data ?? []) as ServerRow[];
    },
  };
}

export function createSupabaseAuthGate(client: SupabaseClient): AuthGate {
  return {
    async ensureSession(): Promise<SessionCheck> {
      // getSession は通常ローカルに保存されたセッションを返すだけだが、期限が近いと内部でトークンを更新する。
      // その更新が通信できずに失敗した場合は、セッションが空でも「再ログインが必要」にしない
      const { data, error } = await client.auth.getSession();
      if (error && isAuthRetryableFetchError(error)) return { state: 'offline' };
      const session = data.session;
      if (!session) return { state: 'needs-login' };
      const expiresAt = (session.expires_at ?? 0) * 1000;
      if (expiresAt - REFRESH_MARGIN_MS > Date.now()) {
        return { state: 'ok', userId: session.user.id };
      }
      const refreshed = await client.auth.refreshSession();
      if (refreshed.error) {
        // 通信できないだけなら「再ログインが必要」にしない（オフライン時に認証エラーを出さない）
        if (isAuthRetryableFetchError(refreshed.error)) return { state: 'offline' };
        return { state: 'needs-login' };
      }
      if (!refreshed.data.session) return { state: 'needs-login' };
      return { state: 'ok', userId: refreshed.data.session.user.id };
    },
  };
}
