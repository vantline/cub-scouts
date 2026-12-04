/**
 * 本番DBに入れる「スカウトのテストデータ」の SQL を生成する（supabase/dev/test_scouts.sql）。
 * 年度所属の id はアプリと同じ UUIDv5 にする必要があるので、src/lib/uuid.ts を使って作る。
 *   npx vite-node scripts/gen-test-scouts.ts > supabase/dev/test_scouts.sql
 */
import { v5 } from 'uuid';
import { APP_UUID_NAMESPACE, enrollmentId } from '../src/lib/uuid';

const TROOP_ID = '312004d5-d6e5-45e0-ac07-ce28282804dd';
const FISCAL_YEAR = 2026;
const NOTE = 'テストデータ';
const testId = (name: string) => v5(`test-data:${name}`, APP_UUID_NAMESPACE);

const dens = [
  { key: 'den1', name: '1組', sort: 1 },
  { key: 'den2', name: '2組', sort: 2 },
  { key: 'den3', name: '3組', sort: 3 },
];
// [氏名, ふりがな, 性別, 学年, 組]
const scouts: [string, string, 'male' | 'female', number, string][] = [
  ['青木 陽太', 'あおき ようた', 'male', 3, 'den1'],
  ['石川 ひなた', 'いしかわ ひなた', 'female', 3, 'den1'],
  ['上野 蓮', 'うえの れん', 'male', 4, 'den1'],
  ['江口 結衣', 'えぐち ゆい', 'female', 5, 'den1'],
  ['小川 大翔', 'おがわ ひろと', 'male', 3, 'den2'],
  ['加藤 芽依', 'かとう めい', 'female', 4, 'den2'],
  ['木村 湊', 'きむら みなと', 'male', 4, 'den2'],
  ['工藤 颯太', 'くどう そうた', 'male', 5, 'den2'],
  ['小林 さくら', 'こばやし さくら', 'female', 3, 'den3'],
  ['斉藤 悠真', 'さいとう ゆうま', 'male', 4, 'den3'],
  ['清水 陽菜', 'しみず ひな', 'female', 5, 'den3'],
  ['杉山 樹', 'すぎやま いつき', 'male', 5, 'den3'],
];
const RANK: Record<number, string> = { 3: 'usagi', 4: 'shika', 5: 'kuma' };

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const out: string[] = [];
out.push(`-- スカウトのテストデータ（${FISCAL_YEAR}年度・横浜第79団 カブ隊）`);
out.push(`-- 生成元: scripts/gen-test-scouts.ts。何度流しても重複しない（on conflict do nothing）`);
out.push(`-- 片付けるときは、note = ${q(NOTE)} の行に deleted_at を立てる（物理削除はしない）`);
out.push('begin;');
out.push('insert into public.dens (id, troop_id, fiscal_year, name, sort_order, client_updated_at) values');
out.push(
  dens.map((d) => `  (${q(testId(d.key))}, ${q(TROOP_ID)}, ${FISCAL_YEAR}, ${q(d.name)}, ${d.sort}, now())`).join(',\n') +
    '\non conflict (id) do nothing;',
);
out.push('insert into public.scouts (id, troop_id, name, name_kana, gender, status, note, client_updated_at) values');
out.push(
  scouts
    .map(([name, kana, gender], i) =>
      `  (${q(testId(`scout${i + 1}`))}, ${q(TROOP_ID)}, ${q(name)}, ${q(kana)}, ${q(gender)}, 'active', ${q(NOTE)}, now())`,
    )
    .join(',\n') + '\non conflict (id) do nothing;',
);
out.push('insert into public.enrollments (id, troop_id, fiscal_year, scout_id, den_id, grade, rank, client_updated_at) values');
out.push(
  scouts
    .map(([, , , grade, den], i) => {
      const sid = testId(`scout${i + 1}`);
      return `  (${q(enrollmentId(sid, FISCAL_YEAR))}, ${q(TROOP_ID)}, ${FISCAL_YEAR}, ${q(sid)}, ${q(testId(den))}, ${grade}, ${q(RANK[grade])}, now())`;
    })
    .join(',\n') + '\non conflict (id) do nothing;',
);
out.push('commit;');
console.log(out.join('\n'));
