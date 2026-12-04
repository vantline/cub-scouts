-- =====================================================================
-- カブスカウト隊管理アプリ 初期スキーマ
--   設計方針は docs/data-model.md / docs/sync.md を参照
--   ・同期対象テーブルは共通カラム（id, troop_id, client_updated_at,
--     server_updated_at, updated_by, deleted_at）を持つ
--   ・競合は client_updated_at が新しい方を採用（トリガーで判定）
--   ・物理削除はしない（deleted_at による論理削除）
-- =====================================================================

-- ---------------------------------------------------------------------
-- 共通トリガー関数
-- ---------------------------------------------------------------------

-- 同期対象テーブル用（troop_id あり）
--   UPDATE 時、送られてきた client_updated_at が既存以下なら更新を捨てる。
--   これにより、クライアントは通常の upsert を投げるだけで LWW が成立する。
create or replace function public.tg_sync_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.client_updated_at <= old.client_updated_at then
      return null;  -- 古い（または同一の再送）編集は無視
    end if;
    new.id       := old.id;        -- 主キーは変更させない
    new.troop_id := old.troop_id;  -- 隊の付け替えは禁止
  end if;
  new.server_updated_at := clock_timestamp();
  new.updated_by        := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;

-- マスタ・管理系テーブル用（LWW 判定なし、更新時刻のみ付与）
create or replace function public.tg_touch_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.server_updated_at := clock_timestamp();
  new.updated_by        := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 隊・メンバー（リーダー）
-- ---------------------------------------------------------------------

create table public.troops (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,                      -- 例: ○○第1団 カブ隊
  fiscal_year_start_month smallint not null default 4   -- 年度の開始月（要確認）
    check (fiscal_year_start_month between 1 and 12),
  server_updated_at timestamptz not null default now(),
  updated_by        uuid
);
comment on table public.troops is '隊';

create table public.members (
  id                uuid primary key default gen_random_uuid(),
  troop_id          uuid not null references public.troops(id),
  user_id           uuid not null references auth.users(id) on delete cascade,
  display_name      text not null,
  role              text not null default 'leader' check (role in ('admin', 'leader')),
  active            boolean not null default true,
  server_updated_at timestamptz not null default now(),
  updated_by        uuid,
  unique (troop_id, user_id)
);
comment on table public.members is '隊に所属するリーダー（アプリ利用者）。role=admin は隊長等';

-- ---------------------------------------------------------------------
-- RLS 用ヘルパー（security definer で members を参照）
-- ---------------------------------------------------------------------

create or replace function public.is_troop_member(p_troop_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.troop_id = p_troop_id
      and m.user_id  = auth.uid()
      and m.active
  );
$$;

create or replace function public.is_troop_admin(p_troop_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.troop_id = p_troop_id
      and m.user_id  = auth.uid()
      and m.active
      and m.role = 'admin'
  );
$$;

create or replace function public.is_any_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.user_id = auth.uid() and m.active and m.role = 'admin'
  );
$$;

-- ---------------------------------------------------------------------
-- スカウト
-- ---------------------------------------------------------------------

create table public.scouts (
  id                uuid primary key,
  troop_id          uuid not null references public.troops(id),
  name              text not null,
  name_kana         text not null,
  gender            text check (gender in ('male', 'female', 'other')),
  birth_date        date,
  joined_on         date,                          -- 登録日（入隊日）
  registration_no   text,                          -- 登録番号
  school            text,                          -- 小学校
  status            text not null default 'active'
                    check (status in ('active', 'advanced', 'left')),  -- 在籍/上進/退団
  left_on           date,                          -- 上進・退団日
  note              text,
  client_updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  updated_by        uuid,
  deleted_at        timestamptz
);
comment on table public.scouts is 'スカウト（端末に同期される。機微情報は scout_private へ）';
create unique index scouts_registration_no_uq
  on public.scouts (troop_id, registration_no)
  where registration_no is not null and deleted_at is null;

-- 機微な個人情報：端末（IndexedDB）には同期しない。admin のみ参照可。
create table public.scout_private (
  scout_id          uuid primary key references public.scouts(id),
  troop_id          uuid not null references public.troops(id),
  guardian_name     text,                          -- 保護者氏名
  address           text,                          -- 住所
  server_updated_at timestamptz not null default now(),
  updated_by        uuid
);
comment on table public.scout_private is 'スカウトの機微情報。オンライン時のみ取得、ローカル保存禁止';

-- ---------------------------------------------------------------------
-- 組・年度所属
-- ---------------------------------------------------------------------

create table public.dens (
  id                uuid primary key,
  troop_id          uuid not null references public.troops(id),
  fiscal_year       smallint not null,
  name              text not null,                 -- 例: 1組
  leader_member_id  uuid references public.members(id),  -- デンリーダー（任意）
  sort_order        smallint not null default 0,
  client_updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  updated_by        uuid,
  deleted_at        timestamptz
);
comment on table public.dens is '組マスタ（年度ごと）';

create table public.enrollments (
  id                uuid primary key,              -- UUIDv5(scout_id, fiscal_year)
  troop_id          uuid not null references public.troops(id),
  fiscal_year       smallint not null,
  scout_id          uuid not null references public.scouts(id),
  den_id            uuid references public.dens(id),
  grade             smallint check (grade between 1 and 6),   -- 学年
  rank              text check (rank in ('usagi', 'shika', 'kuma')),  -- 課程
  role_term1        text,                          -- 前期役割
  role_term2        text,                          -- 中期役割
  role_term3        text,                          -- 後期役割
  client_updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  updated_by        uuid,
  deleted_at        timestamptz,
  unique (scout_id, fiscal_year)
);
comment on table public.enrollments is '年度所属（組・学年・課程・役割）';

-- ---------------------------------------------------------------------
-- 活動・出欠
-- ---------------------------------------------------------------------

create table public.activities (
  id                uuid primary key,
  troop_id          uuid not null references public.troops(id),
  held_on           date not null,
  kind              text not null
                    check (kind in ('troop_meeting', 'den_meeting', 'camp', 'event', 'other')),
  title             text not null,
  place             text,
  target_den_id     uuid references public.dens(id),  -- null = 隊全体
  note              text,
  client_updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  updated_by        uuid,
  deleted_at        timestamptz
);
comment on table public.activities is '活動';

create table public.attendances (
  id                uuid primary key,              -- UUIDv5(activity_id, scout_id)
  troop_id          uuid not null references public.troops(id),
  activity_id       uuid not null references public.activities(id),
  scout_id          uuid not null references public.scouts(id),
  status            text not null
                    check (status in ('present', 'absent_notified', 'absent')),
  note              text,
  client_updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  updated_by        uuid,
  deleted_at        timestamptz,
  unique (activity_id, scout_id)
);
comment on table public.attendances is '出欠（出席/欠席・連絡あり/欠席・連絡なし）';

-- ---------------------------------------------------------------------
-- 履修マスタ・履修記録
-- ---------------------------------------------------------------------

create table public.curriculum_items (
  id                uuid primary key default gen_random_uuid(),
  book_type         text not null check (book_type in ('cubbook', 'challenge')),
  parent_id         uuid references public.curriculum_items(id),
  level             smallint not null check (level between 1 and 3),  -- 1=大 2=中 3=小
  code              text,                          -- 表示・CSV突合用の番号
  name              text not null,
  sort_order        integer not null default 0,
  required_count    smallint,                      -- 修了に必要な子の完了数（null=全部）
  valid_from        date,
  valid_to          date,                          -- 教育規定改定で廃止された場合に設定
  server_updated_at timestamptz not null default now(),
  updated_by        uuid,
  deleted_at        timestamptz,
  check ((level = 1) = (parent_id is null))
);
comment on table public.curriculum_items is '履修マスタ（カブブック／チャレンジ章のツリー）。全隊共通';
create unique index curriculum_items_code_uq
  on public.curriculum_items (book_type, code)
  where code is not null and deleted_at is null;

create table public.completions (
  id                uuid primary key,              -- UUIDv5(scout_id, item_id)
  troop_id          uuid not null references public.troops(id),
  scout_id          uuid not null references public.scouts(id),
  item_id           uuid not null references public.curriculum_items(id),
  completed_on      date not null,
  note              text,
  client_updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  updated_by        uuid,                          -- 認定したリーダー
  deleted_at        timestamptz,                   -- 取り消し
  unique (scout_id, item_id)
);
comment on table public.completions is 'ブック履修（細目の完了記録）';

create table public.awards (
  id                uuid primary key,              -- UUIDv5(scout_id, item_id)
  troop_id          uuid not null references public.troops(id),
  scout_id          uuid not null references public.scouts(id),
  item_id           uuid not null references public.curriculum_items(id),  -- 章・課程などの上位ノード
  completed_on      date,                          -- 修了日
  awarded_on        date,                          -- 授与日
  note              text,
  client_updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  updated_by        uuid,
  deleted_at        timestamptz,
  unique (scout_id, item_id)
);
comment on table public.awards is '修了記録（章・課程の修了日／授与日）';

-- ---------------------------------------------------------------------
-- インデックス（差分取得用）
-- ---------------------------------------------------------------------

create index scouts_sync_idx      on public.scouts      (troop_id, server_updated_at);
create index dens_sync_idx        on public.dens        (troop_id, server_updated_at);
create index enrollments_sync_idx on public.enrollments (troop_id, server_updated_at);
create index activities_sync_idx  on public.activities  (troop_id, server_updated_at);
create index attendances_sync_idx on public.attendances (troop_id, server_updated_at);
create index completions_sync_idx on public.completions (troop_id, server_updated_at);
create index awards_sync_idx      on public.awards      (troop_id, server_updated_at);
create index members_sync_idx     on public.members     (troop_id, server_updated_at);
create index curriculum_items_sync_idx on public.curriculum_items (server_updated_at);
create index members_user_idx     on public.members     (user_id);

-- ---------------------------------------------------------------------
-- トリガー
-- ---------------------------------------------------------------------

create trigger trg_sync before insert or update on public.scouts
  for each row execute function public.tg_sync_row();
create trigger trg_sync before insert or update on public.dens
  for each row execute function public.tg_sync_row();
create trigger trg_sync before insert or update on public.enrollments
  for each row execute function public.tg_sync_row();
create trigger trg_sync before insert or update on public.activities
  for each row execute function public.tg_sync_row();
create trigger trg_sync before insert or update on public.attendances
  for each row execute function public.tg_sync_row();
create trigger trg_sync before insert or update on public.completions
  for each row execute function public.tg_sync_row();
create trigger trg_sync before insert or update on public.awards
  for each row execute function public.tg_sync_row();

create trigger trg_touch before insert or update on public.troops
  for each row execute function public.tg_touch_row();
create trigger trg_touch before insert or update on public.members
  for each row execute function public.tg_touch_row();
create trigger trg_touch before insert or update on public.scout_private
  for each row execute function public.tg_touch_row();
create trigger trg_touch before insert or update on public.curriculum_items
  for each row execute function public.tg_touch_row();

-- ---------------------------------------------------------------------
-- RLS
--   ・物理削除ポリシーは作らない（論理削除のみ）
--   ・scouts / dens / enrollments は admin のみ書込
--   ・activities / attendances / completions / awards は全リーダー書込可
-- ---------------------------------------------------------------------

alter table public.troops           enable row level security;
alter table public.members          enable row level security;
alter table public.scouts           enable row level security;
alter table public.scout_private    enable row level security;
alter table public.dens             enable row level security;
alter table public.enrollments      enable row level security;
alter table public.activities       enable row level security;
alter table public.attendances      enable row level security;
alter table public.curriculum_items enable row level security;
alter table public.completions      enable row level security;
alter table public.awards           enable row level security;

-- troops
create policy troops_select on public.troops for select to authenticated
  using (public.is_troop_member(id));
create policy troops_update on public.troops for update to authenticated
  using (public.is_troop_admin(id)) with check (public.is_troop_admin(id));

-- members（追加・権限変更は admin のみ）
create policy members_select on public.members for select to authenticated
  using (public.is_troop_member(troop_id));
create policy members_insert on public.members for insert to authenticated
  with check (public.is_troop_admin(troop_id));
create policy members_update on public.members for update to authenticated
  using (public.is_troop_admin(troop_id)) with check (public.is_troop_admin(troop_id));

-- scout_private（admin のみ）
create policy scout_private_all on public.scout_private for all to authenticated
  using (public.is_troop_admin(troop_id)) with check (public.is_troop_admin(troop_id));

-- admin 書込テーブル
create policy scouts_select on public.scouts for select to authenticated
  using (public.is_troop_member(troop_id));
create policy scouts_insert on public.scouts for insert to authenticated
  with check (public.is_troop_admin(troop_id));
create policy scouts_update on public.scouts for update to authenticated
  using (public.is_troop_admin(troop_id)) with check (public.is_troop_admin(troop_id));

create policy dens_select on public.dens for select to authenticated
  using (public.is_troop_member(troop_id));
create policy dens_insert on public.dens for insert to authenticated
  with check (public.is_troop_admin(troop_id));
create policy dens_update on public.dens for update to authenticated
  using (public.is_troop_admin(troop_id)) with check (public.is_troop_admin(troop_id));

create policy enrollments_select on public.enrollments for select to authenticated
  using (public.is_troop_member(troop_id));
create policy enrollments_insert on public.enrollments for insert to authenticated
  with check (public.is_troop_admin(troop_id));
create policy enrollments_update on public.enrollments for update to authenticated
  using (public.is_troop_admin(troop_id)) with check (public.is_troop_admin(troop_id));

-- 全リーダー書込テーブル
create policy activities_select on public.activities for select to authenticated
  using (public.is_troop_member(troop_id));
create policy activities_insert on public.activities for insert to authenticated
  with check (public.is_troop_member(troop_id));
create policy activities_update on public.activities for update to authenticated
  using (public.is_troop_member(troop_id)) with check (public.is_troop_member(troop_id));

create policy attendances_select on public.attendances for select to authenticated
  using (public.is_troop_member(troop_id));
create policy attendances_insert on public.attendances for insert to authenticated
  with check (public.is_troop_member(troop_id));
create policy attendances_update on public.attendances for update to authenticated
  using (public.is_troop_member(troop_id)) with check (public.is_troop_member(troop_id));

create policy completions_select on public.completions for select to authenticated
  using (public.is_troop_member(troop_id));
create policy completions_insert on public.completions for insert to authenticated
  with check (public.is_troop_member(troop_id));
create policy completions_update on public.completions for update to authenticated
  using (public.is_troop_member(troop_id)) with check (public.is_troop_member(troop_id));

create policy awards_select on public.awards for select to authenticated
  using (public.is_troop_member(troop_id));
create policy awards_insert on public.awards for insert to authenticated
  with check (public.is_troop_member(troop_id));
create policy awards_update on public.awards for update to authenticated
  using (public.is_troop_member(troop_id)) with check (public.is_troop_member(troop_id));

-- curriculum_items（全隊共通。読取は全員、書込はいずれかの隊の admin）
create policy curriculum_select on public.curriculum_items for select to authenticated
  using (true);
create policy curriculum_insert on public.curriculum_items for insert to authenticated
  with check (public.is_any_admin());
create policy curriculum_update on public.curriculum_items for update to authenticated
  using (public.is_any_admin()) with check (public.is_any_admin());

-- 物理削除は誰にも許可しない（念のため権限も剥奪）
revoke delete on all tables in schema public from anon, authenticated;
revoke all on all tables in schema public from anon;
