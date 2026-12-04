-- =====================================================================
-- 権限の補強
--   Supabase は public スキーマのテーブル・関数に対して anon / authenticated へ
--   ALL を付与するのがデフォルト。RLS が効かない操作（TRUNCATE 等）や、
--   今後追加するテーブルの DELETE も塞いでおく。
-- =====================================================================

-- RLS の対象外になる操作は既存テーブルから剥奪する
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;

-- 今後このロール（migration を流す postgres）が作るテーブルにも同じ制限を既定で掛ける。
-- ※ CLAUDE.md のルールどおり、新テーブルの migration でも明示的に revoke すること（二重の保険）
alter default privileges in schema public
  revoke delete, truncate, references, trigger on tables from authenticated;
alter default privileges in schema public
  revoke all on tables from anon;

-- RLS ヘルパーは anon から呼べる必要がない（/rest/v1/rpc 経由の呼び出しも塞ぐ）
revoke execute on function public.is_troop_member(uuid) from anon, public;
revoke execute on function public.is_troop_admin(uuid)  from anon, public;
revoke execute on function public.is_any_admin()        from anon, public;
grant  execute on function public.is_troop_member(uuid) to authenticated;
grant  execute on function public.is_troop_admin(uuid)  to authenticated;
grant  execute on function public.is_any_admin()        to authenticated;
