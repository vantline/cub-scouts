-- =====================================================================
-- 管理画面（スカウト・組と年度所属）の仕様（2026-12）
--   ・スカウトの状態を 在籍／休隊／退団 にする。上進は記録しない
--     （学年は生年月日から計算し、小6 になれば自動で名簿から外れる）。
--     これまでの advanced（上進）は「年齢で外れる在籍」と同じ意味なので active に戻す
--   ・left_on は休隊日・退団日
--   ・年度所属は組と役割だけを使う。grade / rank は使わない（生年月日から計算する）
--   ・役割は leader=組長 / sub_leader=次長 / null に限る
--
--   既存の行を書き換えるときは client_updated_at を進める（20261206000000 と同じ理由）
-- =====================================================================

-- ---------------------------------------------------------------------
-- スカウトの状態
-- ---------------------------------------------------------------------

alter table public.scouts drop constraint scouts_status_check;

update public.scouts
   set status = 'active', left_on = null, client_updated_at = clock_timestamp()
 where status = 'advanced';

alter table public.scouts add constraint scouts_status_check
  check (status in ('active', 'suspended', 'left'));

comment on column public.scouts.status is '状態：active=在籍 / suspended=休隊 / left=退団（上進は記録しない）';
comment on column public.scouts.left_on is '休隊日・退団日（在籍なら null）';
comment on column public.scouts.birth_date is '生年月日。学年・年次（課程）の計算に使う（アプリでは必須）';

-- ---------------------------------------------------------------------
-- 年度所属の役割
-- ---------------------------------------------------------------------

update public.enrollments
   set role_term1 = case when role_term1 in ('leader', 'sub_leader') then role_term1 end,
       role_term2 = case when role_term2 in ('leader', 'sub_leader') then role_term2 end,
       role_term3 = case when role_term3 in ('leader', 'sub_leader') then role_term3 end,
       client_updated_at = clock_timestamp()
 where coalesce(role_term1, 'leader') not in ('leader', 'sub_leader')
    or coalesce(role_term2, 'leader') not in ('leader', 'sub_leader')
    or coalesce(role_term3, 'leader') not in ('leader', 'sub_leader');

alter table public.enrollments add constraint enrollments_role_term1_check
  check (role_term1 in ('leader', 'sub_leader'));
alter table public.enrollments add constraint enrollments_role_term2_check
  check (role_term2 in ('leader', 'sub_leader'));
alter table public.enrollments add constraint enrollments_role_term3_check
  check (role_term3 in ('leader', 'sub_leader'));

comment on table public.enrollments is '年度所属（組と役割。学年・課程は生年月日から計算する）';
comment on column public.enrollments.grade is '使わない（生年月日から計算する）';
comment on column public.enrollments.rank is '使わない（生年月日から計算する）';
comment on column public.enrollments.role_term1 is '前期の役割：leader=組長 / sub_leader=次長';
comment on column public.enrollments.role_term2 is '中期の役割（くまが3人以上の組だけ使う）';
comment on column public.enrollments.role_term3 is '後期の役割';
