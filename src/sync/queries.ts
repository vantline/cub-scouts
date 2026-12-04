import { SYNC_TABLES, type AppDb, type LocalMeta, type SyncTable } from '../db/db';

/** 未送信の件数（全テーブルの _dirty = 1 の合計）。useLiveQuery(() => countPending(db)) で使う */
export async function countPending(db: AppDb): Promise<number> {
  const counts = await Promise.all(SYNC_TABLES.map((t) => db.table(t).where('_dirty').equals(1).count()));
  return counts.reduce((a, b) => a + b, 0);
}

export type RejectedChange = {
  table: SyncTable;
  id: string;
  code: string;
  message: string;
  row: Record<string, unknown>;
};

/** サーバーに拒否され、再編集もされていない変更（「送信できない変更」の一覧） */
export async function listRejected(db: AppDb): Promise<RejectedChange[]> {
  const out: RejectedChange[] = [];
  for (const table of SYNC_TABLES) {
    const rows = (await db.table(table).where('_dirty').equals(1).toArray()) as (LocalMeta &
      Record<string, unknown> & { id: string; client_updated_at: string })[];
    for (const row of rows) {
      if (row._rejected && row._rejected.client_updated_at === row.client_updated_at) {
        out.push({ table, id: row.id, code: row._rejected.code, message: row._rejected.message, row });
      }
    }
  }
  return out;
}

export async function getLastSyncedAt(db: AppDb): Promise<string | null> {
  return (await db.sync_state.get('*'))?.last_synced_at ?? null;
}
