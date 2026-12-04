/**
 * 履修マスタの元表（Excel）を履修マスタ CSV に変換する（docs/data-model.md「履修マスタCSV」）。
 * シート「カブブック」「チャレンジ章」を読む。列の並びは src/features/curriculum/masterSheet.ts を参照。
 *
 *   npx vite-node scripts/xlsx-to-curriculum-csv.ts <Excelファイル> > supabase/master/curriculum.csv
 *   npx vite-node scripts/gen-curriculum.ts supabase/master/curriculum.csv > supabase/master/curriculum.sql
 *
 * 誤りがあれば CSV は出さず、エラーを表示して終了コード 1 で終わる。
 */
import ExcelJS from 'exceljs';
import { parseCurriculumCsv, toCurriculumCsv } from '../src/features/curriculum/csv';
import { curriculumRowsFromSheets, type SheetTable } from '../src/features/curriculum/masterSheet';

const path = process.argv[2];
if (!path) {
  console.error('使い方: npx vite-node scripts/xlsx-to-curriculum-csv.ts <Excelファイル>');
  process.exit(1);
}

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(path);

const cellValue = (v: ExcelJS.CellValue): string | number | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'number') return v;
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((t) => t.text).join('');
  if (typeof v === 'object' && 'result' in v) return (v.result as string | number | null) ?? null;
  return String(v);
};
const table = (name: string): SheetTable => {
  const ws = wb.getWorksheet(name);
  if (!ws) {
    console.error(`シート「${name}」がありません`);
    process.exit(1);
  }
  const rows: SheetTable = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    rows.push((row.values as ExcelJS.CellValue[]).slice(1).map(cellValue));
  });
  return rows;
};

const { rows, errors } = curriculumRowsFromSheets({ cubbook: table('カブブック'), challenge: table('チャレンジ章') });
const csv = toCurriculumCsv(rows);
// CSV としての検証（親子・段・重複）も通しておく
const check = parseCurriculumCsv(csv);
const all = [...errors, ...check.errors];
if (all.length > 0) {
  console.error(`${path} に誤りがあります:\n` + all.map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}
process.stdout.write(csv);
