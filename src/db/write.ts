/**
 * UI から同期対象テーブルへ書き込むための関数（docs/sync.md「書き込み（ローカル）」）。
 * UI は Dexie のテーブルへ直接 put せず、必ずここを通す。
 */
import { db as defaultDb, type AppDb, type LocalRow, type SyncTable } from './db';
import { notifyLocalChange } from './changes';

/** UI が指定する項目（同期用のカラムはここで付ける） */
export type EditableRow<T extends SyncTable> = Omit<
  LocalRow<T>,
  'client_updated_at' | 'server_updated_at' | 'updated_by' | 'deleted_at' | '_dirty' | '_rejected'
> & { deleted_at?: string | null };

/**
 * 編集時刻を決める。端末の時計が戻った場合や同じミリ秒に2回編集した場合でも、
 * 前回より必ず新しい値にする（古い値だとサーバーのトリガーに捨てられるため）。
 */
export function nextClientUpdatedAt(previous: string | undefined, now: Date = new Date()): string {
  if (!previous) return now.toISOString();
  const prev = Date.parse(previous);
  return new Date(Math.max(now.getTime(), prev + 1)).toISOString();
}

type Table<T extends SyncTable> = AppDb[T] & {
  get(id: string): Promise<LocalRow<T> | undefined>;
  put(row: LocalRow<T>): Promise<string>;
  bulkGet(ids: string[]): Promise<(LocalRow<T> | undefined)[]>;
  bulkPut(rows: LocalRow<T>[]): Promise<string>;
};

function table<T extends SyncTable>(db: AppDb, name: T): Table<T> {
  return db.table(name) as unknown as Table<T>;
}

/** 行を作成または更新する（全項目を指定する。部分更新は patchRow） */
export async function saveRow<T extends SyncTable>(name: T, row: EditableRow<T>, db: AppDb = defaultDb) {
  await db.transaction('rw', db.table(name), async () => {
    const t = table(db, name);
    const existing = await t.get(row.id);
    await t.put({
      ...existing,
      ...row,
      deleted_at: row.deleted_at ?? null,
      client_updated_at: nextClientUpdatedAt(existing?.client_updated_at),
      _dirty: 1,
      _rejected: null,
    } as LocalRow<T>);
  });
  notifyLocalChange();
}

/** 既存行の一部の項目だけを更新する */
export async function patchRow<T extends SyncTable>(
  name: T,
  id: string,
  patch: Partial<EditableRow<T>>,
  db: AppDb = defaultDb,
) {
  await db.transaction('rw', db.table(name), async () => {
    const t = table(db, name);
    const existing = await t.get(id);
    if (!existing) throw new Error(`${name} ${id} がローカルにありません`);
    await t.put({
      ...existing,
      ...patch,
      id,
      client_updated_at: nextClientUpdatedAt(existing.client_updated_at),
      _dirty: 1,
      _rejected: null,
    } as LocalRow<T>);
  });
  notifyLocalChange();
}

/** 論理削除（行は消さない） */
export async function softDelete<T extends SyncTable>(name: T, id: string, db: AppDb = defaultDb) {
  await patchRow(name, id, { deleted_at: new Date().toISOString() } as Partial<EditableRow<T>>, db);
}

/** 複数行をまとめて作成または更新する（「全員出席」など）。1トランザクション・通知1回 */
export async function saveRows<T extends SyncTable>(name: T, rows: EditableRow<T>[], db: AppDb = defaultDb) {
  if (rows.length === 0) return;
  await db.transaction('rw', db.table(name), async () => {
    const t = table(db, name);
    const existing = await t.bulkGet(rows.map((r) => r.id));
    await t.bulkPut(
      rows.map(
        (row, i) =>
          ({
            ...existing[i],
            ...row,
            deleted_at: row.deleted_at ?? null,
            client_updated_at: nextClientUpdatedAt(existing[i]?.client_updated_at),
            _dirty: 1,
            _rejected: null,
          }) as LocalRow<T>,
      ),
    );
  });
  notifyLocalChange();
}
