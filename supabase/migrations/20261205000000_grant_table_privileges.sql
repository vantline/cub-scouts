-- =====================================================================
-- テーブル権限の明示的な付与
--   最近の Supabase プロジェクトは、public スキーマのテーブルに anon / authenticated の
--   権限を既定では付与しない（Data API に公開するには GRANT が必要）。
--   付与しないと RLS の判定以前に「permission denied for table ...」になる。
--
--   方針
--   ・anon には何も付与しない
--   ・DELETE は誰にも付与しない（論理削除のみ）
--   ・行ごとの可否は RLS で決める（ここでは操作の種類だけを許す）
-- =====================================================================

grant usage on schema public to authenticated;

-- 隊・メンバー・履修マスタ（端末は pull のみ。更新は RLS で admin に限定）
grant select, update         on public.troops           to authenticated;
grant select, insert, update on public.members          to authenticated;
grant select, insert, update on public.curriculum_items to authenticated;

-- 同期対象テーブル（PostgREST の upsert には insert と update の両方が必要）
grant select, insert, update on public.scouts      to authenticated;
grant select, insert, update on public.dens        to authenticated;
grant select, insert, update on public.enrollments to authenticated;
grant select, insert, update on public.activities  to authenticated;
grant select, insert, update on public.attendances to authenticated;
grant select, insert, update on public.completions to authenticated;
grant select, insert, update on public.awards      to authenticated;

-- 機微情報（端末には保存しない。RLS で admin のみ）
grant select, insert, update on public.scout_private to authenticated;
