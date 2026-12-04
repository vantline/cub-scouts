-- =====================================================================
-- 仕様の見直し（2026-12）
--   ・活動の種別を 隊集会／組集会／団行事／地区行事 の4種にする。「対象（の組）」は使わない
--   ・出欠を 出席／欠席／公休／遅刻／早退 の5種にする
--   ・履修マスタを 分類→課目→細目 にする。カブブックは最上位に年次（うさぎ・しか・くま）を置くので4段
--       cubbook   : 1=年次 2=分類 3=課目 4=細目（完了は細目＝level 4、修了記録は年次＝level 1）
--       challenge : 1=分類 2=課目 3=細目（完了は課目＝level 2。細目は表示だけ）
--
--   既存の行を書き換えるときは client_updated_at を進める（trg_sync の LWW で捨てられないように、
--   また server_updated_at が進んで各端末が差分取得で受け取れるように）
-- =====================================================================

-- ---------------------------------------------------------------------
-- 活動
-- ---------------------------------------------------------------------

alter table public.activities drop constraint activities_kind_check;

update public.activities
   set kind = case when kind in ('troop_meeting', 'den_meeting') then kind else 'group_event' end,
       target_den_id = null,
       client_updated_at = clock_timestamp()
 where kind not in ('troop_meeting', 'den_meeting') or target_den_id is not null;

alter table public.activities add constraint activities_kind_check
  check (kind in ('troop_meeting', 'den_meeting', 'group_event', 'district_event'));

comment on column public.activities.kind is
  '種別：troop_meeting=隊集会 / den_meeting=組集会 / group_event=団行事 / district_event=地区行事';
comment on column public.activities.target_den_id is
  '使わない（2026-12 の仕様見直しで「対象」を廃止。古い端末から送られても無視する）';

-- ---------------------------------------------------------------------
-- 出欠
-- ---------------------------------------------------------------------

alter table public.attendances drop constraint attendances_status_check;

update public.attendances
   set status = 'absent', client_updated_at = clock_timestamp()
 where status = 'absent_notified';

alter table public.attendances add constraint attendances_status_check
  check (status in ('present', 'absent', 'excused', 'late', 'early_leave'));

comment on table public.attendances is
  '出欠（present=出席 / absent=欠席 / excused=公休 / late=遅刻 / early_leave=早退）';

-- ---------------------------------------------------------------------
-- 履修マスタ
-- ---------------------------------------------------------------------

alter table public.curriculum_items drop constraint curriculum_items_level_check;
alter table public.curriculum_items add constraint curriculum_items_level_check
  check (level between 1 and 4 and (book_type = 'cubbook' or level <= 3));

comment on column public.curriculum_items.level is
  'cubbook: 1=年次 2=分類 3=課目 4=細目 / challenge: 1=分類 2=課目 3=細目';
comment on column public.curriculum_items.required_count is '使わない（修了は手動で記録する）';
comment on table public.completions is
  '履修の完了記録（カブブックは細目、チャレンジ章は課目に付ける）';
comment on table public.awards is
  'カブブックの課程（年次）の修了日／授与日';
