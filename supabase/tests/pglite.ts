/**
 * migration を PGlite（WASM版Postgres）に適用して、トリガー・RLS・権限をテストするためのヘルパー。
 * Supabase 固有の auth スキーマ・ロール・デフォルト権限は最小限のスタブで再現する。
 */
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (
    id uuid primary key, email varchar(255), encrypted_password varchar(255), raw_user_meta_data jsonb,
    last_sign_in_at timestamptz, banned_until timestamptz, updated_at timestamptz
  );
  -- Supabase は pgcrypto を extensions スキーマに入れている
  create schema extensions;
  create extension pgcrypto schema extensions;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated;
  -- 最近の Supabase の既定を再現：public のテーブルには anon / authenticated の権限を自動では付けない
  -- （以前の Supabase は ALL を付けていた。権限は migration で明示的に grant する）
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
`;

export async function createTestDb() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_STUB);
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
  }
  return db;
}

export type Who = { role: 'authenticated'; uid: string } | { role: 'anon' };

/** PostgREST と同じように、ロールと JWT の sub を設定したトランザクションで実行する */
export async function asUser<T>(db: PGlite, who: Who, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    if (who.role === 'authenticated') {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who.uid]);
    }
    await tx.exec(`set local role ${who.role}`);
    return fn(tx);
  });
}

/** PostgREST の upsert（on_conflict=id, Prefer: resolution=merge-duplicates）と同等のSQL */
export async function upsert(tx: Transaction, table: string, row: Record<string, unknown>) {
  const cols = Object.keys(row);
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
  const updates = cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ');
  const sql = `insert into public.${table} (${cols.join(', ')}) values (${placeholders})
               on conflict (id) do update set ${updates} returning *`;
  const res = await tx.query<Record<string, unknown>>(sql, cols.map((c) => row[c]));
  return res.rows;
}
