-- =====================================================================
-- サインの確認（2026-12。docs/screens.md「サインの確認」）
--   ・活動の最後に、その日に完了（取得）とした記録とブックのサインを、複数のリーダーで分担して突き合わせる
--   ・1つの完了記録に1行（id は completion_id から UUIDv5 で決める）。チェックを外すと論理削除、付け直すと復活
--   ・completed_on はチェックしたときの完了日。完了を別の日に付け直したら、日付が合わないのでチェックは無効になる
--   ・completions の updated_by（認定したリーダー）を上書きしないよう、別のテーブルにする
-- =====================================================================

create table public.sign_checks (
  id                uuid primary key,              -- UUIDv5（completion_id から決まる）
  troop_id          uuid not null references public.troops(id),
  completion_id     uuid not null unique references public.completions(id),
  completed_on      date not null,
  client_updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  updated_by        uuid,
  deleted_at        timestamptz
);
comment on table public.sign_checks is 'サインの確認のチェック（完了記録1件に1行。論理削除＝チェックなし）';
comment on column public.sign_checks.completed_on is 'チェックしたときの完了日。完了記録の completed_on と違えばチェックは無効';
comment on column public.sign_checks.updated_by is 'チェックしたリーダー';

create index sign_checks_sync_idx on public.sign_checks (troop_id, server_updated_at);

create trigger trg_sync before insert or update on public.sign_checks
  for each row execute function public.tg_sync_row();

alter table public.sign_checks enable row level security;

create policy sign_checks_select on public.sign_checks for select to authenticated
  using (public.is_troop_member(troop_id));
create policy sign_checks_insert on public.sign_checks for insert to authenticated
  with check (public.is_troop_member(troop_id));
create policy sign_checks_update on public.sign_checks for update to authenticated
  using (public.is_troop_member(troop_id)) with check (public.is_troop_member(troop_id));

-- 最近の Supabase は public のテーブルに権限を自動で付けない。anon には付与しない、delete は誰にも付与しない
grant select, insert, update on public.sign_checks to authenticated;
