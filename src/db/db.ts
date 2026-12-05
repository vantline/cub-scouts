import Dexie, { type EntityTable } from 'dexie';
import type { Tables } from './database.types';

/**
 * ローカル専用のカラム（`_` で始まるものはサーバーへ送らない）
 * - _dirty: 1 = 未送信。boolean はインデックスに使えないので数値
 * - _rejected: サーバーに拒否された（RLS違反・制約違反など）編集。
 *   client_updated_at が一致する間は push しない。再編集すると client_updated_at が変わるので再送される
 */
export type LocalMeta = {
  _dirty: 0 | 1;
  _rejected?: { client_updated_at: string; code: string; message: string } | null;
};

/** 端末で編集し、サーバーと双方向に同期するテーブル（push は親→子の順） */
export const SYNC_TABLES = [
  'scouts',
  'dens',
  'enrollments',
  'activities',
  'attendances',
  'completions',
  'sign_checks',
  'awards',
  'commendations',
] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

/** サーバーから取得するだけのテーブル */
export const PULL_ONLY_TABLES = ['troops', 'members', 'curriculum_items'] as const;
export type PullOnlyTable = (typeof PULL_ONLY_TABLES)[number];

/** pull の順序。members を先に取って自分の隊を確定させてから隊別のテーブルを取る */
export const PULL_TABLES = [...PULL_ONLY_TABLES, ...SYNC_TABLES] as const;
export type PulledTable = (typeof PULL_TABLES)[number];

/** 未送信のローカル行は server_updated_at / updated_by をまだ持たない */
export type LocalRow<T extends SyncTable> = Omit<Tables<T>, 'server_updated_at' | 'updated_by'> & {
  server_updated_at?: string;
  updated_by?: string | null;
} & LocalMeta;
export type Scout = LocalRow<'scouts'>;
export type Den = LocalRow<'dens'>;
export type Enrollment = LocalRow<'enrollments'>;
export type Activity = LocalRow<'activities'>;
export type Attendance = LocalRow<'attendances'>;
export type Completion = LocalRow<'completions'>;
export type Award = LocalRow<'awards'>;
export type Commendation = LocalRow<'commendations'>;
export type SignCheck = LocalRow<'sign_checks'>;
export type Troop = Tables<'troops'>;
export type Member = Tables<'members'>;
export type CurriculumItem = Tables<'curriculum_items'>;

export type SyncStateRow = {
  /** テーブル名。'*' は全体の最終同期時刻 */
  table: string;
  /** そのテーブルで取り込んだ最大の server_updated_at（サーバーの文字列そのまま） */
  cursor: string | null;
  last_synced_at: string | null;
};

export type AppDb = Dexie & {
  scouts: EntityTable<Scout, 'id'>;
  dens: EntityTable<Den, 'id'>;
  enrollments: EntityTable<Enrollment, 'id'>;
  activities: EntityTable<Activity, 'id'>;
  attendances: EntityTable<Attendance, 'id'>;
  completions: EntityTable<Completion, 'id'>;
  awards: EntityTable<Award, 'id'>;
  commendations: EntityTable<Commendation, 'id'>;
  sign_checks: EntityTable<SignCheck, 'id'>;
  curriculum_items: EntityTable<CurriculumItem, 'id'>;
  members: EntityTable<Member, 'id'>;
  troops: EntityTable<Troop, 'id'>;
  sync_state: EntityTable<SyncStateRow, 'table'>;
};

// scout_private はここに定義しない（端末に保存しない：CLAUDE.md 方針6）
export function createDb(name = 'cub-scouts'): AppDb {
  const db = new Dexie(name) as AppDb;
  db.version(1).stores({
    scouts: 'id, troop_id, _dirty, status',
    dens: 'id, troop_id, _dirty, fiscal_year',
    enrollments: 'id, troop_id, _dirty, [scout_id+fiscal_year], fiscal_year',
    activities: 'id, troop_id, _dirty, held_on',
    attendances: 'id, troop_id, _dirty, [activity_id+scout_id], activity_id, scout_id',
    completions: 'id, troop_id, _dirty, [scout_id+item_id], scout_id, item_id',
    awards: 'id, troop_id, _dirty, [scout_id+item_id], scout_id',
    curriculum_items: 'id, parent_id, book_type',
    members: 'id, user_id',
    troops: 'id',
    sync_state: 'table',
  });
  // v2：表彰（commendations）を追加
  db.version(2).stores({
    commendations: 'id, troop_id, _dirty, activity_id, scout_id',
  });
  // v3：サインの確認（sign_checks）を追加
  db.version(3).stores({
    sign_checks: 'id, troop_id, _dirty, completed_on',
  });
  return db;
}

export const db = createDb();
