-- スカウトのテストデータ（2026年度・横浜第79団 カブ隊）
-- 生成元: scripts/gen-test-scouts.ts。何度流しても重複しない（on conflict do nothing）
-- 片付けるときは、note = 'テストデータ' の行に deleted_at を立てる（物理削除はしない）
begin;
insert into public.dens (id, troop_id, fiscal_year, name, sort_order, client_updated_at) values
  ('e66630ac-9455-50ed-9c84-b8b50a6d4bd2', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, '1組', 1, now()),
  ('2ba93897-c49a-50e3-a893-6cc643667f5b', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, '2組', 2, now()),
  ('2248f93f-c441-5334-b6ce-3d8ea7b5b971', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, '3組', 3, now())
on conflict (id) do nothing;
insert into public.scouts (id, troop_id, name, name_kana, gender, status, note, client_updated_at) values
  ('5b3f1891-8762-5910-8175-ac15bee1eb46', '312004d5-d6e5-45e0-ac07-ce28282804dd', '青木 陽太', 'あおき ようた', 'male', 'active', 'テストデータ', now()),
  ('b3cda9f0-8f3e-5605-b6d6-6174761d4af3', '312004d5-d6e5-45e0-ac07-ce28282804dd', '石川 ひなた', 'いしかわ ひなた', 'female', 'active', 'テストデータ', now()),
  ('7ae45bfa-535c-5560-952f-c628c4a791f1', '312004d5-d6e5-45e0-ac07-ce28282804dd', '上野 蓮', 'うえの れん', 'male', 'active', 'テストデータ', now()),
  ('69bac394-8af3-5f98-9043-e371057ea286', '312004d5-d6e5-45e0-ac07-ce28282804dd', '江口 結衣', 'えぐち ゆい', 'female', 'active', 'テストデータ', now()),
  ('4fea64c1-088d-59b9-a6fc-4c96a694d6da', '312004d5-d6e5-45e0-ac07-ce28282804dd', '小川 大翔', 'おがわ ひろと', 'male', 'active', 'テストデータ', now()),
  ('1a91ca11-ca0e-58fa-9a18-135d21e937a1', '312004d5-d6e5-45e0-ac07-ce28282804dd', '加藤 芽依', 'かとう めい', 'female', 'active', 'テストデータ', now()),
  ('fd755929-980a-5894-9c97-98fe844ba84a', '312004d5-d6e5-45e0-ac07-ce28282804dd', '木村 湊', 'きむら みなと', 'male', 'active', 'テストデータ', now()),
  ('b06f1ef2-6fe9-522c-a89d-b4bbf46d9d5b', '312004d5-d6e5-45e0-ac07-ce28282804dd', '工藤 颯太', 'くどう そうた', 'male', 'active', 'テストデータ', now()),
  ('4f022611-e6ed-50c7-8545-d30cb66484a1', '312004d5-d6e5-45e0-ac07-ce28282804dd', '小林 さくら', 'こばやし さくら', 'female', 'active', 'テストデータ', now()),
  ('32497918-9a20-594d-b10f-a6b3f312ee3a', '312004d5-d6e5-45e0-ac07-ce28282804dd', '斉藤 悠真', 'さいとう ゆうま', 'male', 'active', 'テストデータ', now()),
  ('8326495a-d46e-5841-a0ec-b3bf99e11440', '312004d5-d6e5-45e0-ac07-ce28282804dd', '清水 陽菜', 'しみず ひな', 'female', 'active', 'テストデータ', now()),
  ('c713b8ac-55d7-5967-9d6f-2d4cec45d993', '312004d5-d6e5-45e0-ac07-ce28282804dd', '杉山 樹', 'すぎやま いつき', 'male', 'active', 'テストデータ', now())
on conflict (id) do nothing;
insert into public.enrollments (id, troop_id, fiscal_year, scout_id, den_id, grade, rank, client_updated_at) values
  ('7247cce8-a913-582a-9008-339c85fce0bb', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, '5b3f1891-8762-5910-8175-ac15bee1eb46', 'e66630ac-9455-50ed-9c84-b8b50a6d4bd2', 3, 'usagi', now()),
  ('19cc03c3-2e0f-5b79-9409-156a2d23f3cd', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, 'b3cda9f0-8f3e-5605-b6d6-6174761d4af3', 'e66630ac-9455-50ed-9c84-b8b50a6d4bd2', 3, 'usagi', now()),
  ('fbd94ffa-167c-5043-9111-9c78225f5663', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, '7ae45bfa-535c-5560-952f-c628c4a791f1', 'e66630ac-9455-50ed-9c84-b8b50a6d4bd2', 4, 'shika', now()),
  ('c0f090ae-2522-5107-ada6-787a4e747151', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, '69bac394-8af3-5f98-9043-e371057ea286', 'e66630ac-9455-50ed-9c84-b8b50a6d4bd2', 5, 'kuma', now()),
  ('7612c9ee-c1ff-5bc3-8412-194c4a309dfa', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, '4fea64c1-088d-59b9-a6fc-4c96a694d6da', '2ba93897-c49a-50e3-a893-6cc643667f5b', 3, 'usagi', now()),
  ('1248ce84-b78d-5bee-92b4-cf92500871bf', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, '1a91ca11-ca0e-58fa-9a18-135d21e937a1', '2ba93897-c49a-50e3-a893-6cc643667f5b', 4, 'shika', now()),
  ('d93b646a-3066-5000-8564-c23ab1bcb65d', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, 'fd755929-980a-5894-9c97-98fe844ba84a', '2ba93897-c49a-50e3-a893-6cc643667f5b', 4, 'shika', now()),
  ('9e20b50a-4e67-5508-b1e6-2befb973b8af', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, 'b06f1ef2-6fe9-522c-a89d-b4bbf46d9d5b', '2ba93897-c49a-50e3-a893-6cc643667f5b', 5, 'kuma', now()),
  ('c81a5e15-c34f-59d9-af1f-13e672427e6c', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, '4f022611-e6ed-50c7-8545-d30cb66484a1', '2248f93f-c441-5334-b6ce-3d8ea7b5b971', 3, 'usagi', now()),
  ('c3d3c5ad-9f32-5b16-8441-7d78916864fe', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, '32497918-9a20-594d-b10f-a6b3f312ee3a', '2248f93f-c441-5334-b6ce-3d8ea7b5b971', 4, 'shika', now()),
  ('0a40ed81-d1e7-5aab-ac03-69ba9971b844', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, '8326495a-d46e-5841-a0ec-b3bf99e11440', '2248f93f-c441-5334-b6ce-3d8ea7b5b971', 5, 'kuma', now()),
  ('896c8ada-11f5-5591-b9f8-1f9565f3d776', '312004d5-d6e5-45e0-ac07-ce28282804dd', 2026, 'c713b8ac-55d7-5967-9d6f-2d4cec45d993', '2248f93f-c441-5334-b6ce-3d8ea7b5b971', 5, 'kuma', now())
on conflict (id) do nothing;
commit;
