/**
 * 履修マスタ CSV から取り込み用の SQL を作る（docs/data-model.md「履修マスタCSV」）。
 * id は (book_type, code) から UUIDv5 で決まるので、同じ CSV を何度流しても重複しない。
 *
 *   npx vite-node scripts/gen-curriculum.ts supabase/dev/curriculum_test.csv > supabase/dev/curriculum_test.sql
 *   npx supabase db query --remote --yes -f supabase/dev/curriculum_test.sql
 *
 * CSV に誤りがあれば SQL は出さず、エラーを表示して終了コード 1 で終わる。
 */
import { readFileSync } from 'node:fs';
import { parseCurriculumCsv, toCurriculumSql } from '../src/features/curriculum/csv';

const path = process.argv[2];
if (!path) {
  console.error('使い方: npx vite-node scripts/gen-curriculum.ts <CSVファイル>');
  process.exit(1);
}
const { rows, errors } = parseCurriculumCsv(readFileSync(path, 'utf8'));
if (errors.length > 0) {
  console.error(`${path} に誤りがあります:\n` + errors.map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}
console.log(`-- 履修マスタ（生成元: ${path.replace(/\\/g, '/')}、${rows.length}件）`);
console.log('-- 生成: scripts/gen-curriculum.ts。CSV から消えた項目は削除されない（valid_to か deleted_at を手で設定する）');
console.log(toCurriculumSql(rows));
