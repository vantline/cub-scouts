-- =====================================================================
-- 表彰（2026-12。docs/screens.md「表彰の仕様」）
--   ・個人賞（kind = individual）と組賞（kind = den）。賞の名前は自由入力。ポイントや優劣は持たない
--   ・表彰は活動に紐づく。組賞を受けたスカウトは保存せず、出欠から毎回計算する
--   ・登録・論理削除は全リーダー（出欠と同じ）
-- =====================================================================

create table public.commendations (
  id                uuid primary key,              -- UUIDv4（同じ活動で同じ賞を2回出すこともある）
  troop_id          uuid not null references public.troops(id),
  activity_id       uuid not null references public.activities(id),
  kind              text not null check (kind in ('individual', 'den')),
  title             text not null check (length(btrim(title)) between 1 and 100),
  scout_id          uuid references public.scouts(id),
  den_id            uuid references public.dens(id),
  note              text,
  client_updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  updated_by        uuid,
  deleted_at        timestamptz,
  constraint commendations_target_check check (
    (kind = 'individual' and scout_id is not null and den_id is null)
    or (kind = 'den' and den_id is not null and scout_id is null)
  )
);
comment on table public.commendations is '表彰（individual=個人賞 / den=組賞）。組賞の受賞者は出欠から計算する';
comment on column public.commendations.title is '賞の名前（自由入力）';
comment on column public.commendations.scout_id is '個人賞の受賞者';
comment on column public.commendations.den_id is '組賞の組（活動の年度の組）';

create index commendations_sync_idx on public.commendations (troop_id, server_updated_at);

create trigger trg_sync before insert or update on public.commendations
  for each row execute function public.tg_sync_row();

alter table public.commendations enable row level security;

create policy commendations_select on public.commendations for select to authenticated
  using (public.is_troop_member(troop_id));
create policy commendations_insert on public.commendations for insert to authenticated
  with check (public.is_troop_member(troop_id));
create policy commendations_update on public.commendations for update to authenticated
  using (public.is_troop_member(troop_id)) with check (public.is_troop_member(troop_id));

-- 最近の Supabase は public のテーブルに権限を自動で付けない。anon には付与しない、delete は誰にも付与しない
grant select, insert, update on public.commendations to authenticated;
