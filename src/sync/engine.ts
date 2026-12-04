import type { AppDb } from '../db/db';
import { pullAll } from './pull';
import { pushAll, type PushResult } from './push';
import { RemoteError, type AuthGate, type Remote } from './remote';
import { tableLabel } from './labels';
import { SyncStatusStore } from './status';

/** 1回の同期（push → pull）の制限時間。通信ごとの時間制限（fetchWithTimeout）とは別の、最後の安全装置 */
export const SYNC_RUN_TIMEOUT_MS = 3 * 60_000;

export const SYNC_TIMEOUT_MESSAGE = '同期が時間内に終わりませんでした。電波の良い場所で、もう一度同期してください';

export type SyncOutcome =
  | { ok: true; push: PushResult; received: number }
  | { ok: false; reason: 'offline' | 'needs-login' | 'error'; message?: string };

export type SyncEngineOptions = {
  db: AppDb;
  remote: Remote;
  auth: AuthGate;
  status?: SyncStatusStore;
  isOnline?: () => boolean;
  now?: () => Date;
  /** 1回の同期の制限時間（テスト用に変えられる） */
  runTimeoutMs?: number;
};

/** push → pull を1回実行する。多重に実行しない（実行中に呼ばれたら、終わった後にもう1回だけ実行する） */
export class SyncEngine {
  readonly status: SyncStatusStore;
  private running: Promise<SyncOutcome> | null = null;
  private rerunRequested = false;

  constructor(private readonly opts: SyncEngineOptions) {
    this.status = opts.status ?? new SyncStatusStore();
  }

  sync(): Promise<SyncOutcome> {
    if (this.running) {
      this.rerunRequested = true;
      return this.running;
    }
    this.running = this.loop().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async loop(): Promise<SyncOutcome> {
    let outcome: SyncOutcome;
    do {
      this.rerunRequested = false;
      outcome = await this.runOnce();
    } while (this.rerunRequested && outcome.ok);
    return outcome;
  }

  /**
   * 制限時間を過ぎたら、終わっていない同期を待たずに失敗として返す。
   * 返ってこない通信が1つあるだけで「同期中…」のまま固まり、以降の同期も（多重実行を防ぐために）
   * すべてその完了を待ってしまうのを防ぐ。
   * 取り残された処理が後で進んでも、同期状態の表示は変えさせない（run が古ければ set しない）。
   * データへの書き込みは行ごとに client_updated_at を比べて行うので壊れない。
   * cursor が古い値に戻ることはあるが、その分を次回もう一度受信するだけで済む。
   */
  private async runOnce(): Promise<SyncOutcome> {
    const run = { current: true };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<SyncOutcome>((resolve) => {
      timer = setTimeout(() => {
        run.current = false;
        this.status.set({ lastError: SYNC_TIMEOUT_MESSAGE });
        resolve({ ok: false, reason: 'error', message: SYNC_TIMEOUT_MESSAGE });
      }, this.opts.runTimeoutMs ?? SYNC_RUN_TIMEOUT_MS);
    });
    try {
      return await Promise.race([this.attempt(run), timeout]);
    } finally {
      clearTimeout(timer);
      this.status.set({ phase: 'idle', step: null });
    }
  }

  private async attempt(run: { current: boolean }): Promise<SyncOutcome> {
    const { db, remote, auth } = this.opts;
    const set = (patch: Parameters<SyncStatusStore['set']>[0]) => {
      if (run.current) this.status.set(patch);
    };
    const isOnline = this.opts.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine));
    const now = this.opts.now ?? (() => new Date());

    if (!isOnline()) {
      set({ online: false });
      return { ok: false, reason: 'offline' };
    }
    set({ phase: 'syncing', step: 'ログインの確認', online: true });
    try {
      const session = await auth.ensureSession();
      if (session.state === 'offline') {
        set({ online: false });
        return { ok: false, reason: 'offline' };
      }
      if (session.state === 'needs-login') {
        set({ needsLogin: true });
        return { ok: false, reason: 'needs-login' };
      }

      set({ step: '送信' });
      const push = await pushAll(db, remote, (t) => set({ step: `送信：${tableLabel(t)}` }));
      const pull = await pullAll(db, remote, session.userId, (t) => set({ step: `受信：${tableLabel(t)}` }));
      await db.sync_state.put({ table: '*', cursor: null, last_synced_at: now().toISOString() });
      set({ needsLogin: false, noMembership: pull.troopId === null, lastError: null });
      return { ok: true, push, received: pull.received };
    } catch (e) {
      if (e instanceof RemoteError && e.kind === 'auth') {
        set({ needsLogin: true });
        return { ok: false, reason: 'needs-login', message: e.message };
      }
      if (e instanceof RemoteError && e.kind === 'network') {
        set({ online: false, lastError: e.message });
        return { ok: false, reason: 'offline', message: e.message };
      }
      const message = e instanceof Error ? e.message : String(e);
      set({ lastError: message });
      return { ok: false, reason: 'error', message };
    }
  }
}
