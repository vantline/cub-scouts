-- 履修マスタ（生成元: supabase/dev/curriculum_test.csv、47件）
-- 生成: scripts/gen-curriculum.ts。CSV から消えた項目は削除されない（valid_to か deleted_at を手で設定する）
begin;
insert into public.curriculum_items
  (id, book_type, parent_id, level, code, name, sort_order, required_count, valid_from, valid_to)
values
  ('d12332e4-de56-59fd-a61c-61955ad2d924', 'cubbook', null, 1, 'TU', '【仮】うさぎ', 1, null, null::date, null::date),
  ('85289851-cf0b-5479-8cc0-c4d7ad615435', 'cubbook', null, 1, 'TS', '【仮】しか', 2, null, null::date, null::date),
  ('7979cc4b-9261-5b09-989b-1cb161dcc193', 'cubbook', null, 1, 'TK', '【仮】くま', 3, null, null::date, null::date),
  ('8c4f374b-c463-548a-83d7-b691d2033364', 'challenge', null, 1, 'TC01', '【仮】自然観察', 1, 2, null::date, null::date),
  ('0a6fc289-ef81-57ca-a4c2-d3509f90b93f', 'challenge', null, 1, 'TC02', '【仮】工作', 2, 2, null::date, null::date),
  ('ddd11e8a-c3d1-5720-99b1-782a6e245e43', 'challenge', null, 1, 'TC03', '【仮】料理', 3, null, null::date, null::date),
  ('4786affb-04f4-53af-8ea1-dbca7ddc2f0e', 'challenge', null, 1, 'TC04', '【仮】水泳', 4, 1, null::date, null::date),
  ('62af42e2-29d3-5f7d-bfce-6ba2f85b3a24', 'cubbook', 'd12332e4-de56-59fd-a61c-61955ad2d924', 2, 'TU-1', '【仮】生活', 1, null, null::date, null::date),
  ('e72aff13-c525-5d40-9ef3-c85b791e50fc', 'cubbook', 'd12332e4-de56-59fd-a61c-61955ad2d924', 2, 'TU-2', '【仮】健康', 2, null, null::date, null::date),
  ('a113a54c-111d-54cd-8fb1-36c1d3cf2947', 'cubbook', 'd12332e4-de56-59fd-a61c-61955ad2d924', 2, 'TU-3', '【仮】野外', 3, null, null::date, null::date),
  ('98d40058-828f-5038-bf6c-096b1de37da5', 'cubbook', '85289851-cf0b-5479-8cc0-c4d7ad615435', 2, 'TS-1', '【仮】生活', 1, null, null::date, null::date),
  ('1693358c-0dc0-5c03-877a-0900d2752441', 'cubbook', '85289851-cf0b-5479-8cc0-c4d7ad615435', 2, 'TS-2', '【仮】健康', 2, null, null::date, null::date),
  ('4cd990e2-a2c8-53ac-aa1f-cfff3270c187', 'cubbook', '85289851-cf0b-5479-8cc0-c4d7ad615435', 2, 'TS-3', '【仮】野外', 3, null, null::date, null::date),
  ('a6e78829-12e9-5a4d-87ab-85a5cd71dc0d', 'cubbook', '7979cc4b-9261-5b09-989b-1cb161dcc193', 2, 'TK-1', '【仮】生活', 1, null, null::date, null::date),
  ('09205ee2-a1d8-5c9e-952a-5040557bd18f', 'cubbook', '7979cc4b-9261-5b09-989b-1cb161dcc193', 2, 'TK-2', '【仮】健康', 2, null, null::date, null::date),
  ('f3c8b5d2-9f78-5b8b-b6ba-4d682ca031b5', 'cubbook', '7979cc4b-9261-5b09-989b-1cb161dcc193', 2, 'TK-3', '【仮】野外', 3, null, null::date, null::date),
  ('86d3e70e-7279-5144-86e9-455d7ca923c8', 'challenge', '8c4f374b-c463-548a-83d7-b691d2033364', 2, 'TC01-1', '【仮】虫を調べる', 1, null, null::date, null::date),
  ('c06b8faf-220d-5728-b51f-fd76116d8013', 'challenge', '8c4f374b-c463-548a-83d7-b691d2033364', 2, 'TC01-2', '【仮】草花を調べる', 2, null, null::date, null::date),
  ('cd5f0496-05ad-5309-97a0-f83d036918f5', 'challenge', '8c4f374b-c463-548a-83d7-b691d2033364', 2, 'TC01-3', '【仮】星を調べる', 3, null, null::date, null::date),
  ('d8fc6866-f13f-5823-b779-203c0c4b356a', 'challenge', '0a6fc289-ef81-57ca-a4c2-d3509f90b93f', 2, 'TC02-1', '【仮】木工作品をつくる', 1, null, null::date, null::date),
  ('e2815688-cc01-5981-87af-60c6641af1ad', 'challenge', '0a6fc289-ef81-57ca-a4c2-d3509f90b93f', 2, 'TC02-2', '【仮】紙工作をつくる', 2, null, null::date, null::date),
  ('31f91390-41fa-572b-a1dc-2eee02fbfc45', 'challenge', '0a6fc289-ef81-57ca-a4c2-d3509f90b93f', 2, 'TC02-3', '【仮】道具の手入れ', 3, null, null::date, null::date),
  ('fde49509-61d3-514b-8408-d170e14586ea', 'challenge', 'ddd11e8a-c3d1-5720-99b1-782a6e245e43', 2, 'TC03-1', '【仮】ごはんを炊く', 1, null, null::date, null::date),
  ('c4469f6d-6e37-5b6a-8e6b-cee9f7869979', 'challenge', 'ddd11e8a-c3d1-5720-99b1-782a6e245e43', 2, 'TC03-2', '【仮】汁物をつくる', 2, null, null::date, null::date),
  ('c9c2118a-e99b-5ca6-a24a-cdca5452c12b', 'challenge', '4786affb-04f4-53af-8ea1-dbca7ddc2f0e', 2, 'TC04-1', '【仮】25m泳ぐ', 1, null, null::date, null::date),
  ('e3443f36-b798-5d8d-bdbc-9a8aa3f3a640', 'challenge', '4786affb-04f4-53af-8ea1-dbca7ddc2f0e', 2, 'TC04-2', '【仮】浮き身', 2, null, null::date, null::date),
  ('1eab8548-3865-5001-8f3d-22ac0578e7de', 'cubbook', '62af42e2-29d3-5f7d-bfce-6ba2f85b3a24', 3, 'TU-1-1', '【仮】あいさつをする', 1, null, null::date, null::date),
  ('af80c062-a843-5d48-b3f0-f01be0680005', 'cubbook', '62af42e2-29d3-5f7d-bfce-6ba2f85b3a24', 3, 'TU-1-2', '【仮】身の回りの整理', 2, null, null::date, null::date),
  ('92ba3240-0b55-565e-82f4-164c93fd813a', 'cubbook', '62af42e2-29d3-5f7d-bfce-6ba2f85b3a24', 3, 'TU-1-3', '【仮】家の手伝い', 3, null, null::date, null::date),
  ('fb356976-3218-5336-9533-c710788c33dd', 'cubbook', 'e72aff13-c525-5d40-9ef3-c85b791e50fc', 3, 'TU-2-1', '【仮】手洗い・うがい', 1, null, null::date, null::date),
  ('1f24d980-3c4d-5482-8530-fb7b004e5ebd', 'cubbook', 'e72aff13-c525-5d40-9ef3-c85b791e50fc', 3, 'TU-2-2', '【仮】なわとび', 2, null, null::date, null::date),
  ('013ae4d7-ed95-5584-88b5-520a2f63c4e4', 'cubbook', 'a113a54c-111d-54cd-8fb1-36c1d3cf2947', 3, 'TU-3-1', '【仮】ひとつ結び', 1, null, null::date, null::date),
  ('49274f3d-baf5-530b-be19-8066478d139d', 'cubbook', 'a113a54c-111d-54cd-8fb1-36c1d3cf2947', 3, 'TU-3-2', '【仮】雨の日の準備', 2, null, null::date, null::date),
  ('ece41a3b-d7a3-5087-997c-71055eea473a', 'cubbook', '98d40058-828f-5038-bf6c-096b1de37da5', 3, 'TS-1-1', '【仮】電話のかけ方', 1, null, null::date, null::date),
  ('afa500dd-3b33-5018-a8fc-336306cba3f1', 'cubbook', '98d40058-828f-5038-bf6c-096b1de37da5', 3, 'TS-1-2', '【仮】料理の手伝い', 2, null, null::date, null::date),
  ('f4a50ec3-24ec-5cfd-b290-4a410d5489de', 'cubbook', '1693358c-0dc0-5c03-877a-0900d2752441', 3, 'TS-2-1', '【仮】けがの手当て', 1, null, null::date, null::date),
  ('8efcac8f-7423-53fe-b970-66dc0036e1b3', 'cubbook', '1693358c-0dc0-5c03-877a-0900d2752441', 3, 'TS-2-2', '【仮】体力測定', 2, null, null::date, null::date),
  ('a85528d4-b947-5a90-940f-96bd54608adb', 'cubbook', '4cd990e2-a2c8-53ac-aa1f-cfff3270c187', 3, 'TS-3-1', '【仮】本結び', 1, null, null::date, null::date),
  ('fc4f96c6-4626-545c-8656-1b8e699b1007', 'cubbook', '4cd990e2-a2c8-53ac-aa1f-cfff3270c187', 3, 'TS-3-2', '【仮】地図記号', 2, null, null::date, null::date),
  ('c68ef68b-d2a2-5540-946b-166196d3e306', 'cubbook', '4cd990e2-a2c8-53ac-aa1f-cfff3270c187', 3, 'TS-3-3', '【仮】方位を知る', 3, null, null::date, null::date),
  ('91f0f2ac-fb01-5a97-b2d3-074192421bf1', 'cubbook', 'a6e78829-12e9-5a4d-87ab-85a5cd71dc0d', 3, 'TK-1-1', '【仮】お金の使い方', 1, null, null::date, null::date),
  ('34822290-c08f-5605-8bec-faa990d77388', 'cubbook', 'a6e78829-12e9-5a4d-87ab-85a5cd71dc0d', 3, 'TK-1-2', '【仮】公共のマナー', 2, null, null::date, null::date),
  ('cd132008-ddaa-5d90-b090-4f4fb31f4db1', 'cubbook', '09205ee2-a1d8-5c9e-952a-5040557bd18f', 3, 'TK-2-1', '【仮】救急法', 1, null, null::date, null::date),
  ('05222105-b516-596c-9ef4-8dc7ae3dd8a4', 'cubbook', '09205ee2-a1d8-5c9e-952a-5040557bd18f', 3, 'TK-2-2', '【仮】水泳', 2, null, null::date, null::date),
  ('081a78d4-f4a9-5010-ac1b-ff3a339b93d0', 'cubbook', 'f3c8b5d2-9f78-5b8b-b6ba-4d682ca031b5', 3, 'TK-3-1', '【仮】もやい結び', 1, null, null::date, null::date),
  ('da7fea91-d6d5-5608-b3bf-3bff5a2552b3', 'cubbook', 'f3c8b5d2-9f78-5b8b-b6ba-4d682ca031b5', 3, 'TK-3-2', '【仮】コンパスの使い方', 2, null, null::date, null::date),
  ('9a94d7c3-f107-5e30-8ac5-8c84ab4884c9', 'cubbook', 'f3c8b5d2-9f78-5b8b-b6ba-4d682ca031b5', 3, 'TK-3-3', '【仮】野外料理', 3, null, null::date, null::date)
on conflict (id) do update set
  parent_id = excluded.parent_id, level = excluded.level, code = excluded.code, name = excluded.name,
  sort_order = excluded.sort_order, required_count = excluded.required_count,
  valid_from = excluded.valid_from, valid_to = excluded.valid_to, deleted_at = null
where (curriculum_items.parent_id, curriculum_items.level, curriculum_items.code, curriculum_items.name,
       curriculum_items.sort_order, curriculum_items.required_count, curriculum_items.valid_from,
       curriculum_items.valid_to, curriculum_items.deleted_at)
  is distinct from (excluded.parent_id, excluded.level, excluded.code, excluded.name, excluded.sort_order,
       excluded.required_count, excluded.valid_from, excluded.valid_to, null::timestamptz);
commit;
