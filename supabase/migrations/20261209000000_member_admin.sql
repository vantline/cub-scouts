-- =====================================================================
-- リーダー管理（案A。docs/screens.md「③ リーダー管理」、docs/auth-ops.md）
--   アカウント（メール・仮パスワード）は Supabase ダッシュボードで作る。
--   それ以外（隊への登録・表示名・権限・停止／再開・仮パスワードの再設定）は、
--   admin がアプリから呼ぶ次の関数で行う（auth.users を読み書きするので security definer）。
--   どの関数も最初に「呼んだ人がその隊の admin か」を確かめる。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 有効な admin が隊に最低1人残るようにする（アプリ・関数・SQL のどこから変えても止める）
-- ---------------------------------------------------------------------
create or replace function public.tg_keep_one_admin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role = 'admin' and old.active
     and not (new.role = 'admin' and new.active)
     and not exists (
       select 1 from public.members m
       where m.troop_id = old.troop_id and m.id <> old.id and m.role = 'admin' and m.active
     ) then
    raise exception '有効な管理者が1人もいなくなるため、変更できません' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger trg_keep_one_admin before update on public.members
  for each row execute function public.tg_keep_one_admin();

-- ---------------------------------------------------------------------
-- 共通：admin でなければ止める
-- ---------------------------------------------------------------------
create or replace function public.assert_troop_admin(p_troop_id uuid)
returns void
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if p_troop_id is null or not public.is_troop_admin(p_troop_id) then
    raise exception '管理者だけが使えます' using errcode = '42501';
  end if;
end;
$$;

-- 対象のメンバー（隊と user_id）。見つからなければ止める
create or replace function public.member_target(p_member_id uuid)
returns public.members
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v public.members;
begin
  select * into v from public.members where id = p_member_id;
  if not found then
    raise exception 'リーダーが見つかりません' using errcode = 'P0002';
  end if;
  perform public.assert_troop_admin(v.troop_id);
  return v;
end;
$$;

-- ---------------------------------------------------------------------
-- 一覧：メールアドレス・最後のログイン・停止中かは auth.users から（端末には保存しない）
-- ---------------------------------------------------------------------
create or replace function public.admin_list_members(p_troop_id uuid)
returns table (
  member_id       uuid,
  user_id         uuid,
  display_name    text,
  role            text,
  active          boolean,
  email           text,
  last_sign_in_at timestamptz,
  banned          boolean
)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform public.assert_troop_admin(p_troop_id);
  return query
    select m.id, m.user_id, m.display_name, m.role, m.active, u.email::text, u.last_sign_in_at,
           coalesce(u.banned_until > now(), false)
    from public.members m
    join auth.users u on u.id = m.user_id
    where m.troop_id = p_troop_id
    order by m.active desc, m.role, m.display_name;
end;
$$;

-- ---------------------------------------------------------------------
-- 追加：ダッシュボードで作ったアカウントを隊に登録し、初回ログインでパスワード変更を求める
-- ---------------------------------------------------------------------
create or replace function public.admin_add_member(p_troop_id uuid, p_email text, p_display_name text, p_role text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_name text := btrim(coalesce(p_display_name, ''));
  v_id uuid;
begin
  perform public.assert_troop_admin(p_troop_id);
  if v_name = '' or length(v_name) > 50 then
    raise exception '表示名を1〜50文字で入力してください' using errcode = '22023';
  end if;
  if p_role not in ('admin', 'leader') then
    raise exception '権限が正しくありません' using errcode = '22023';
  end if;
  select id into v_user from auth.users where lower(email) = lower(btrim(coalesce(p_email, '')));
  if v_user is null then
    raise exception 'このメールアドレスのアカウントがありません。先に Supabase のダッシュボードで作成してください'
      using errcode = 'P0002';
  end if;
  if exists (select 1 from public.members where troop_id = p_troop_id and user_id = v_user) then
    raise exception 'このアカウントはすでにリーダーとして登録されています' using errcode = '23505';
  end if;

  update auth.users
     set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"must_change_password": true}'::jsonb
   where id = v_user;
  insert into public.members (troop_id, user_id, display_name, role)
  values (p_troop_id, v_user, v_name, p_role)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 表示名・権限の変更（自分の権限は変えられない）
-- ---------------------------------------------------------------------
create or replace function public.admin_update_member(p_member_id uuid, p_display_name text, p_role text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.members := public.member_target(p_member_id);
  v_name text := btrim(coalesce(p_display_name, ''));
begin
  if v_name = '' or length(v_name) > 50 then
    raise exception '表示名を1〜50文字で入力してください' using errcode = '22023';
  end if;
  if p_role not in ('admin', 'leader') then
    raise exception '権限が正しくありません' using errcode = '22023';
  end if;
  if v.user_id = auth.uid() and p_role <> v.role then
    raise exception '自分の権限は変えられません' using errcode = '42501';
  end if;
  update public.members set display_name = v_name, role = p_role where id = v.id;
end;
$$;

-- ---------------------------------------------------------------------
-- 停止・再開：members.active と、ログインの停止（auth.users.banned_until）を一緒に変える
-- ---------------------------------------------------------------------
create or replace function public.admin_set_member_active(p_member_id uuid, p_active boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.members := public.member_target(p_member_id);
begin
  if v.user_id = auth.uid() then
    raise exception '自分を停止・再開することはできません' using errcode = '42501';
  end if;
  update public.members set active = p_active where id = v.id;
  update auth.users
     set banned_until = case when p_active then null else 'infinity'::timestamptz end
   where id = v.user_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 仮パスワードの再設定（次のログインでパスワード変更を求める）
-- ---------------------------------------------------------------------
create or replace function public.admin_set_temp_password(p_member_id uuid, p_password text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.members := public.member_target(p_member_id);
begin
  if v.user_id = auth.uid() then
    raise exception '自分のパスワードは「同期」画面の「パスワードを変更」から変えてください' using errcode = '42501';
  end if;
  if length(coalesce(p_password, '')) < 10 then
    raise exception '仮パスワードは10文字以上にしてください' using errcode = '22023';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
         raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"must_change_password": true}'::jsonb,
         updated_at = now()
   where id = v.user_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 権限：anon からは呼べない。内部用の関数は authenticated からも直接呼ばせない
-- ---------------------------------------------------------------------
revoke execute on function public.tg_keep_one_admin()                          from public, anon, authenticated;
revoke execute on function public.assert_troop_admin(uuid)                    from public, anon, authenticated;
revoke execute on function public.member_target(uuid)                         from public, anon, authenticated;
revoke execute on function public.admin_list_members(uuid)                    from public, anon;
revoke execute on function public.admin_add_member(uuid, text, text, text)    from public, anon;
revoke execute on function public.admin_update_member(uuid, text, text)       from public, anon;
revoke execute on function public.admin_set_member_active(uuid, boolean)      from public, anon;
revoke execute on function public.admin_set_temp_password(uuid, text)         from public, anon;
grant  execute on function public.admin_list_members(uuid)                    to authenticated;
grant  execute on function public.admin_add_member(uuid, text, text, text)    to authenticated;
grant  execute on function public.admin_update_member(uuid, text, text)       to authenticated;
grant  execute on function public.admin_set_member_active(uuid, boolean)      to authenticated;
grant  execute on function public.admin_set_temp_password(uuid, text)         to authenticated;

comment on function public.admin_list_members(uuid)                 is 'リーダー一覧（admin のみ。メール・最後のログインを含む）';
comment on function public.admin_add_member(uuid, text, text, text) is 'ダッシュボードで作ったアカウントを隊のリーダーに登録する（admin のみ）';
comment on function public.admin_update_member(uuid, text, text)    is 'リーダーの表示名・権限を変える（admin のみ。自分の権限は不可）';
comment on function public.admin_set_member_active(uuid, boolean)   is 'リーダーの停止・再開（members.active と auth.users.banned_until。admin のみ。自分は不可）';
comment on function public.admin_set_temp_password(uuid, text)      is 'リーダーに仮パスワードを設定し、次のログインで変更を求める（admin のみ。自分は不可）';
