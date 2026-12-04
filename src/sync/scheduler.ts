import { onLocalChange } from '../db/changes';
import type { SyncEngine } from './engine';

export type SchedulerOptions = {
  /** オンラインの間の定期同期の間隔 */
  intervalMs?: number;
  /** ローカルに書き込んでから push するまでの待ち時間 */
  debounceMs?: number;
};

/**
 * docs/sync.md「同期のタイミング」。起動時・online・フォーカス復帰・定期・ローカル書き込み後に同期する。
 * 手動の「同期」ボタンは engine.sync() を直接呼ぶ。戻り値の関数で停止する（ログアウト時など）。
 */
export function startSyncScheduler(engine: SyncEngine, opts: SchedulerOptions = {}): () => void {
  const intervalMs = opts.intervalMs ?? 3 * 60_000;
  const debounceMs = opts.debounceMs ?? 5_000;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;

  const run = () => void engine.sync();
  const onOnline = () => {
    engine.status.set({ online: true });
    run();
  };
  const onOffline = () => engine.status.set({ online: false });
  const onVisible = () => {
    if (document.visibilityState === 'visible') run();
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  document.addEventListener('visibilitychange', onVisible);
  const interval = setInterval(() => {
    if (navigator.onLine) run();
  }, intervalMs);
  const unsubscribe = onLocalChange(() => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(run, debounceMs);
  });

  run();

  return () => {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    document.removeEventListener('visibilitychange', onVisible);
    clearInterval(interval);
    clearTimeout(debounceTimer);
    unsubscribe();
  };
}
