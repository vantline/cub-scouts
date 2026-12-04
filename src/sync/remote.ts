/**
 * サーバーとの通信の抽象。本番は supabaseRemote.ts、テストはメモリ上のフェイクを使う。
 */
import type { PulledTable, SyncTable } from '../db/db';

export type ServerRow = Record<string, unknown> & { id: string; server_updated_at: string };

/**
 * - network: 通信できない（リトライすれば通る）
 * - auth: トークン切れ・無効（再ログインが必要）
 * - rejected: この行は何度送っても失敗する（RLS違反・制約違反・不正な値）
 * - server: サーバー側の一時的なエラー（5xx）
 */
export type RemoteErrorKind = 'network' | 'auth' | 'rejected' | 'server';

export class RemoteError extends Error {
  constructor(
    readonly kind: RemoteErrorKind,
    message: string,
    readonly code = '',
  ) {
    super(message);
    this.name = 'RemoteError';
  }
}

export type ChangesQuery = {
  /** server_updated_at がこれより後の行（1ページ目だけに使う） */
  since: string;
  /** 2ページ目以降：(server_updated_at, id) がこれより後の行（キーセットページング） */
  after: { server_updated_at: string; id: string } | null;
  /** 隊で絞り込む（troop_id を持つテーブルのみ） */
  troopId: string | null;
  limit: number;
};

export interface Remote {
  /**
   * id で upsert する。戻り値は実際に書き込まれた行。
   * サーバーのトリガーに「古い編集」として捨てられた行は戻り値に含まれない。
   */
  upsert(table: SyncTable, rows: Record<string, unknown>[]): Promise<ServerRow[]>;
  fetchByIds(table: SyncTable, ids: string[]): Promise<ServerRow[]>;
  /** server_updated_at, id の昇順 */
  fetchChanges(table: PulledTable, query: ChangesQuery): Promise<ServerRow[]>;
}

export type SessionCheck =
  | { state: 'ok'; userId: string }
  | { state: 'needs-login' }
  | { state: 'offline' };

export interface AuthGate {
  /** セッションを確認し、期限切れなら更新する（docs/sync.md「認証との関係」） */
  ensureSession(): Promise<SessionCheck>;
}
