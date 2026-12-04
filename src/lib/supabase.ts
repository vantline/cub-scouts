import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

if (!url || !anonKey) {
  throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY が設定されていません（.env.example 参照）');
}

/**
 * Supabase クライアント。
 * ⚠ UI から直接 from(...).insert/update しないこと。サーバーへの書き込みは src/sync/ だけが行う（CLAUDE.md 方針2）。
 *   例外は scout_private（端末に保存しないので、admin がオンライン時に直接読み書きする）。
 */
export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true },
});
