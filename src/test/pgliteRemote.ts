/**
 * 同期テスト用の Remote 実装。本物の migration を適用した PGlite に対して、
 * PostgREST と同じ形の SQL（jsonb_populate_recordset + on conflict）を投げる。
 * これにより LWW トリガー・RLS・制約が本番と同じように効いた状態で同期ロジックを検証できる。
 */
import type { PGlite } from '@electric-sql/pglite';
import { asUser } from '../../supabase/tests/pglite';
import type { PulledTable, SyncTable } from '../db/db';
import { RemoteError, type AuthGate, type ChangesQuery, type Remote, type ServerRow, type SessionCheck } from '../sync/remote';

function toRemoteError(e: unknown): RemoteError {
  const code = (e as { code?: string }).code ?? '';
  const message = e instanceof Error ? e.message : String(e);
  if (code === '42501' || code.startsWith('23') || code.startsWith('22')) {
    return new RemoteError('rejected', message, code);
  }
  return new RemoteError('server', message, code);
}

export type TestRemote = Remote & {
  /** false にすると全リクエストが通信エラーになる */
  online: boolean;
  /** upsert の直前に呼ばれるフック（push 中の再編集を再現する） */
  beforeUpsert?: (table: SyncTable, rows: Record<string, unknown>[]) => Promise<void>;
  upsertCalls: number;
};

export function createPgliteRemote(pg: PGlite, userId: string): TestRemote {
  const who = { role: 'authenticated', uid: userId } as const;

  const remote: TestRemote = {
    online: true,
    upsertCalls: 0,

    async upsert(table, rows) {
      if (!remote.online) throw new RemoteError('network', 'Failed to fetch');
      remote.upsertCalls++;
      await remote.beforeUpsert?.(table, rows);
      const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
      const sets = cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ');
      const sql = `
        insert into public.${table} (${cols.join(', ')})
        select ${cols.join(', ')} from jsonb_populate_recordset(null::public.${table}, $1::jsonb)
        on conflict (id) do update set ${sets}
        returning to_jsonb(${table}.*) as j`;
      try {
        const res = await asUser(pg, who, (tx) => tx.query<{ j: ServerRow }>(sql, [JSON.stringify(rows)]));
        return res.rows.map((r) => r.j);
      } catch (e) {
        throw toRemoteError(e);
      }
    },

    async fetchByIds(table, ids) {
      if (!remote.online) throw new RemoteError('network', 'Failed to fetch');
      const res = await asUser(pg, who, (tx) =>
        tx.query<{ j: ServerRow }>(`select to_jsonb(t.*) as j from public.${table} t where id = any($1::uuid[])`, [ids]),
      );
      return res.rows.map((r) => r.j);
    },

    async fetchChanges(table: PulledTable, q: ChangesQuery) {
      if (!remote.online) throw new RemoteError('network', 'Failed to fetch');
      const params: unknown[] = [];
      const where: string[] = [];
      if (q.after) {
        params.push(q.after.server_updated_at, q.after.id);
        where.push(`(server_updated_at, id) > ($1::timestamptz, $2::uuid)`);
      } else {
        params.push(q.since);
        where.push(`server_updated_at > $1::timestamptz`);
      }
      if (q.troopId && table !== 'troops' && table !== 'curriculum_items') {
        params.push(q.troopId);
        where.push(`troop_id = $${params.length}::uuid`);
      }
      params.push(q.limit);
      const sql = `select to_jsonb(t.*) as j from public.${table} t where ${where.join(' and ')}
                   order by server_updated_at, id limit $${params.length}`;
      const res = await asUser(pg, who, (tx) => tx.query<{ j: ServerRow }>(sql, params));
      return res.rows.map((r) => r.j);
    },
  };
  return remote;
}

export function fakeAuth(userId: string): AuthGate & { state: SessionCheck['state'] } {
  const gate = {
    state: 'ok' as SessionCheck['state'],
    async ensureSession(): Promise<SessionCheck> {
      if (gate.state === 'ok') return { state: 'ok', userId };
      return { state: gate.state } as SessionCheck;
    },
  };
  return gate;
}
