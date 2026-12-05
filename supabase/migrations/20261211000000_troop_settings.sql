-- =====================================================================
-- 隊の設定（2026-12。docs/screens.md「設定」）
--   ・カブブックが進んでいないと判定する日数（既定 45 日）。設定画面で admin が変える
--   ・troops は端末へは pull だけのテーブル。更新は admin がオンラインのときに直接行う
--     （RLS の troops_update と、authenticated への update 権限は初期 migration で付与済み）
-- =====================================================================

alter table public.troops
  add column stall_days smallint not null default 45 check (stall_days between 7 and 180);

comment on column public.troops.stall_days is 'カブブックが進んでいないと判定する日数（最後の完了からの日数。7〜180）';
