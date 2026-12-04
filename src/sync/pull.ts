import { PULL_TABLES, SYNC_TABLES, type AppDb, type PulledTable } from '../db/db';
import { decideMerge, maxServerTs } from './merge';
import type { Remote, ServerRow } from './remote';

export const PULL_PAGE_SIZE = 1000;
/** 同時にコミットされた行を取りこぼさないために cursor からさかのぼる時間 */
export const PULL_LOOKBACK_MS = 5_000;
export const INITIAL_CURSOR = '1970-01-01T00:00:00.000Z';

const SYNC_TABLE_SET = new Set<string>(SYNC_TABLES);

export type PullResult = { received: number; troopId: string | null };

/** docs/sync.md「pull」。userId は自分の隊（members）を特定するために使う */
export async function pullAll(
  db: AppDb,
  remote: Remote,
  userId: string,
  onTable?: (table: PulledTable) => void,
): Promise<PullResult> {
  let received = 0;
  let troopId: string | null = null;
  for (const table of PULL_TABLES) {
    if (SYNC_TABLE_SET.has(table)) {
      // members を取り込んだ後に自分の隊を決める。所属がなければ隊のデータは取らない
      troopId ??= await findMyTroopId(db, userId);
      if (!troopId) continue;
    }
    onTable?.(table);
    received += await pullTable(db, remote, table, troopId);
  }
  return { received, troopId };
}

async function findMyTroopId(db: AppDb, userId: string): Promise<string | null> {
  const mine = await db.members.where('user_id').equals(userId).filter((m) => m.active).first();
  return mine?.troop_id ?? null;
}

export async function pullTable(db: AppDb, remote: Remote, table: PulledTable, troopId: string | null): Promise<number> {
  const state = await db.sync_state.get(table);
  let cursor = state?.cursor ?? null;
  const since = new Date(Date.parse(cursor ?? INITIAL_CURSOR) - PULL_LOOKBACK_MS).toISOString();
  let after: { server_updated_at: string; id: string } | null = null;
  let received = 0;

  for (;;) {
    const page = await remote.fetchChanges(table, { since, after, troopId, limit: PULL_PAGE_SIZE });
    if (page.length === 0) break;
    received += page.length;
    const last = page[page.length - 1];
    after = { server_updated_at: last.server_updated_at, id: last.id };
    cursor = maxServerTs(cursor, last.server_updated_at);
    // ページごとに cursor を保存する（途中で通信が切れても次回は続きから取れる）
    const newCursor = cursor;
    await db.transaction('rw', db.table(table), db.sync_state, async () => {
      await mergeRows(db, table, page);
      await db.sync_state.put({ table, cursor: newCursor, last_synced_at: new Date().toISOString() });
    });
    if (page.length < PULL_PAGE_SIZE) break;
  }
  return received;
}

async function mergeRows(db: AppDb, table: PulledTable, rows: ServerRow[]) {
  const t = db.table(table);
  const isSync = SYNC_TABLE_SET.has(table);
  const locals = await t.bulkGet(rows.map((r) => r.id));
  const toPut: Record<string, unknown>[] = [];
  rows.forEach((server, i) => {
    if (!isSync) {
      toPut.push(server);
      return;
    }
    const decision = decideMerge(locals[i], server);
    if (decision !== 'keep-local') toPut.push({ ...server, _dirty: 0, _rejected: null });
  });
  if (toPut.length > 0) await t.bulkPut(toPut);
}
