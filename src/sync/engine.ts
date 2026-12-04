import type { AppDb } from '../db/db';
import { pullAll } from './pull';
import { pushAll, type PushResult } from './push';
import { RemoteError, type AuthGate, type Remote } from './remote';
import { SyncStatusStore } from './status';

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

  private async runOnce(): Promise<SyncOutcome> {
    const { db, remote, auth } = this.opts;
    const isOnline = this.opts.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine));
    const now = this.opts.now ?? (() => new Date());

    if (!isOnline()) {
      this.status.set({ online: false });
      return { ok: false, reason: 'offline' };
    }
    this.status.set({ phase: 'syncing', online: true });
    try {
      const session = await auth.ensureSession();
      if (session.state === 'offline') {
        this.status.set({ online: false });
        return { ok: false, reason: 'offline' };
      }
      if (session.state === 'needs-login') {
        this.status.set({ needsLogin: true });
        return { ok: false, reason: 'needs-login' };
      }

      const push = await pushAll(db, remote);
      const pull = await pullAll(db, remote, session.userId);
      await db.sync_state.put({ table: '*', cursor: null, last_synced_at: now().toISOString() });
      this.status.set({ needsLogin: false, noMembership: pull.troopId === null, lastError: null });
      return { ok: true, push, received: pull.received };
    } catch (e) {
      if (e instanceof RemoteError && e.kind === 'auth') {
        this.status.set({ needsLogin: true });
        return { ok: false, reason: 'needs-login', message: e.message };
      }
      if (e instanceof RemoteError && e.kind === 'network') {
        this.status.set({ online: false, lastError: e.message });
        return { ok: false, reason: 'offline', message: e.message };
      }
      const message = e instanceof Error ? e.message : String(e);
      this.status.set({ lastError: message });
      return { ok: false, reason: 'error', message };
    } finally {
      this.status.set({ phase: 'idle' });
    }
  }
}
