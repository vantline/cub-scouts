/** アプリ全体で使う同期エンジンの組み立て（テストでは engine.ts を直接使う） */
import { useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { supabase } from '../lib/supabase';
import { SyncEngine } from './engine';
import { countPending, getLastSyncedAt, listRejected } from './queries';
import { startSyncScheduler } from './scheduler';
import { createSupabaseAuthGate, createSupabaseRemote } from './supabaseRemote';

export const syncEngine = new SyncEngine({
  db,
  remote: createSupabaseRemote(supabase),
  auth: createSupabaseAuthGate(supabase),
});

/** ログイン済みになったら呼ぶ。戻り値でスケジューラを止める */
export const startSync = () => startSyncScheduler(syncEngine);

export function useSyncStatus() {
  const status = useSyncExternalStore(syncEngine.status.subscribe, syncEngine.status.get);
  const pending = useLiveQuery(() => countPending(db), [], 0);
  const rejected = useLiveQuery(() => listRejected(db), [], []);
  const lastSyncedAt = useLiveQuery(() => getLastSyncedAt(db), [], null);
  return { ...status, pending, rejected, lastSyncedAt };
}
