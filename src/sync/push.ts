import { SYNC_TABLES, type AppDb, type LocalMeta, type SyncTable } from '../db/db';
import { toPayload } from './merge';
import { RemoteError, type Remote, type ServerRow } from './remote';

export const PUSH_BATCH_SIZE = 500;

type DirtyRow = Record<string, unknown> & LocalMeta & { id: string; client_updated_at: string };

export type PushResult = { sent: number; rejected: number };

/** 拒否済みで、その後に再編集されていない行は送らない */
const isSendable = (r: DirtyRow) => !r._rejected || r._rejected.client_updated_at !== r.client_updated_at;

/** docs/sync.md「push」。network / auth / server エラーは呼び出し元へ投げて同期を中断する */
export async function pushAll(db: AppDb, remote: Remote, onTable?: (table: SyncTable) => void): Promise<PushResult> {
  const result: PushResult = { sent: 0, rejected: 0 };
  for (const table of SYNC_TABLES) {
    const dirty = ((await db.table(table).where('_dirty').equals(1).toArray()) as DirtyRow[]).filter(isSendable);
    if (dirty.length > 0) onTable?.(table);
    for (let i = 0; i < dirty.length; i += PUSH_BATCH_SIZE) {
      const r = await pushBatch(db, remote, table, dirty.slice(i, i + PUSH_BATCH_SIZE));
      result.sent += r.sent;
      result.rejected += r.rejected;
    }
  }
  return result;
}

async function pushBatch(db: AppDb, remote: Remote, table: SyncTable, rows: DirtyRow[]): Promise<PushResult> {
  let written: ServerRow[];
  try {
    written = await remote.upsert(table, rows.map(toPayload));
  } catch (e) {
    if (!(e instanceof RemoteError) || e.kind !== 'rejected') throw e;
    if (rows.length === 1) {
      await markRejected(db, table, rows[0], e);
      return { sent: 0, rejected: 1 };
    }
    // まとめて送ると1行の失敗で全体が失敗するので、1行ずつ送り直してどの行が悪いかを特定する
    const total: PushResult = { sent: 0, rejected: 0 };
    for (const row of rows) {
      const r = await pushBatch(db, remote, table, [row]);
      total.sent += r.sent;
      total.rejected += r.rejected;
    }
    return total;
  }

  // トリガーに「古い編集」として捨てられた行。サーバーの正しい値をすぐ取得して揃える
  // （サーバー側の行が cursor より前に取り込み済みだと、次の pull では戻ってこないため）
  const writtenById = new Map(written.map((r) => [r.id, r]));
  const discardedIds = rows.filter((r) => !writtenById.has(r.id)).map((r) => r.id);
  const current = discardedIds.length > 0 ? await remote.fetchByIds(table, discardedIds) : [];
  const serverById = new Map([...current.map((r) => [r.id, r] as const), ...writtenById]);

  await db.transaction('rw', db.table(table), async () => {
    for (const sent of rows) {
      const local = (await db.table(table).get(sent.id)) as DirtyRow | undefined;
      // push 中に再編集された行は dirty のまま残す
      if (!local || local.client_updated_at !== sent.client_updated_at) continue;
      const server = serverById.get(sent.id);
      if (!server) {
        await db.table(table).update(sent.id, { _dirty: 0 });
        continue;
      }
      await db.table(table).put({ ...server, _dirty: 0, _rejected: null });
    }
  });
  return { sent: rows.length, rejected: 0 };
}

async function markRejected(db: AppDb, table: SyncTable, row: DirtyRow, e: RemoteError) {
  await db.transaction('rw', db.table(table), async () => {
    const local = (await db.table(table).get(row.id)) as DirtyRow | undefined;
    if (!local || local.client_updated_at !== row.client_updated_at) return;
    await db.table(table).update(row.id, {
      _rejected: { client_updated_at: row.client_updated_at, code: e.code, message: e.message },
    });
  });
}
