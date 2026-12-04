-- 【仮】の履修マスタ（code が T で始まる。supabase/dev/curriculum_test.csv で入れたもの）を片付ける。
-- 2026-12 の仕様見直しで本番の履修マスタ（supabase/master/curriculum.csv）に置き換えたため。
-- 物理削除はしない（CLAUDE.md 方針4）。仮の項目に付いていた完了・修了記録も論理削除する。
begin;

update public.completions c
   set deleted_at = now(), client_updated_at = clock_timestamp()
  from public.curriculum_items i
 where i.id = c.item_id and i.code like 'T%' and c.deleted_at is null;

update public.awards a
   set deleted_at = now(), client_updated_at = clock_timestamp()
  from public.curriculum_items i
 where i.id = a.item_id and i.code like 'T%' and a.deleted_at is null;

update public.curriculum_items
   set deleted_at = now()
 where code like 'T%' and deleted_at is null;

commit;
