-- テストデータのスカウト（note = 'テストデータ'。supabase/dev/test_scouts.sql で入れたもの）に、
-- 生年月日と登録日（入隊日）を入れる。2026-12 から名簿は生年月日で決まるため（docs/screens.md「名簿に入るスカウト」）。
--
-- - 組の順・かな順に並べ、2026年度の 小5（くま）→ 小4（しか）→ 小3（うさぎ）を順に割り振る（12人なら各4人）
-- - 生年月日：その学年の範囲（4/2〜翌年4/1）の中の日。id から決めるので、何度流しても同じ日付になる
-- - 登録日：小3 になった年の 4/1〜6/29 の中の日（同じく id から決める）
-- - client_updated_at を進める（trg_sync の LWW で捨てられないように、また各端末が差分取得で受け取れるように）
--
-- 実行：npx supabase db query --remote --yes -f supabase/dev/test_scout_dates.sql
begin;

with ordered as (
  select s.id,
         (row_number() over (order by d.sort_order nulls last, s.name_kana, s.id) - 1) % 3 as k
    from public.scouts s
    left join public.enrollments e
           on e.scout_id = s.id and e.fiscal_year = 2026 and e.deleted_at is null
    left join public.dens d
           on d.id = e.den_id and d.deleted_at is null
   where s.note = 'テストデータ' and s.deleted_at is null
),
dated as (
  select id,
         (2015 + k)::int as cohort,                                -- 2015年度生まれ = 2026年度に小5
         abs(hashtext(id::text)) % 365 as birth_offset,
         abs(hashtext(id::text || ':joined')) % 90 as joined_offset
    from ordered
)
update public.scouts s
   set birth_date = make_date(d.cohort, 4, 2) + d.birth_offset,
       joined_on  = make_date(d.cohort + 9, 4, 1) + d.joined_offset,  -- cohort + 9 年度 = 小3 の年度
       client_updated_at = clock_timestamp()
  from dated d
 where s.id = d.id;

-- 確認：学年ごとの人数と日付の範囲
select extract(year from birth_date - interval '3 months 1 day')::int as cohort,
       2026 - extract(year from birth_date - interval '3 months 1 day')::int - 6 as grade_2026,
       count(*) as n,
       min(birth_date) as birth_min, max(birth_date) as birth_max,
       min(joined_on) as joined_min, max(joined_on) as joined_max
  from public.scouts
 where note = 'テストデータ' and deleted_at is null
 group by 1, 2
 order by 1;

commit;
