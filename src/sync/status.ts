/**
 * 同期状態（その時点の一時的な状態だけを持つ）。
 * 未送信件数・送信できない変更・最終同期時刻は Dexie にあるので queries.ts から useLiveQuery で読む。
 */
export type SyncPhase = 'idle' | 'syncing';

export type SyncStatus = {
  phase: SyncPhase;
  online: boolean;
  /** トークンの更新に失敗した。未送信データは消さずに残っている */
  needsLogin: boolean;
  /** 隊のメンバーとして登録されていない（または無効） */
  noMembership: boolean;
  /** 直近の同期で起きたエラー（通信エラー等）。成功すると null に戻る */
  lastError: string | null;
};

type Listener = () => void;

export class SyncStatusStore {
  private state: SyncStatus;
  private listeners = new Set<Listener>();

  constructor(online = typeof navigator === 'undefined' ? true : navigator.onLine) {
    this.state = { phase: 'idle', online, needsLogin: false, noMembership: false, lastError: null };
  }

  get = (): SyncStatus => this.state;

  set(patch: Partial<SyncStatus>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  /** useSyncExternalStore にそのまま渡せる */
  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}
