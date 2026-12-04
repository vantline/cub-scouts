import { createClient } from '@supabase/supabase-js';
import { fetchWithTimeout } from './fetchWithTimeout';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
// publishable key（sb_publishable_）を使う。旧 anon key は2027年初めに廃止予定なので、移行用の予備としてだけ読む。
// ⚠ secret key（sb_secret_）は絶対に入れない（RLS を飛び越える）
const apiKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as
  | string
  | undefined;

if (!url || !apiKey) {
  throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY が設定されていません（docs/setup.md 参照）');
}
if (apiKey.startsWith('sb_secret_')) {
  throw new Error('secret key はアプリに入れられません。publishable key を設定してください');
}

/**
 * Supabase クライアント。
 * ⚠ UI から直接 from(...).insert/update しないこと。サーバーへの書き込みは src/sync/ だけが行う（CLAUDE.md 方針2）。
 *   例外は scout_private（端末に保存しないので、admin がオンライン時に直接読み書きする）。
 */
export const supabase = createClient(url, apiKey, {
  auth: { persistSession: true, autoRefreshToken: true },
  // 返ってこない通信で同期が止まらないように、すべての通信に時間制限を付ける（fetchWithTimeout.ts）
  global: { fetch: fetchWithTimeout() },
});
