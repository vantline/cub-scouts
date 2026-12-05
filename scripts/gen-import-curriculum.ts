/**
 * ブックの履修表（Excel）から、ブックの記録（completions / awards）を本番DBに一括登録する SQL を作る（1回きりの移行用）。
 *   npx vite-node scripts/gen-import-curriculum.ts <履修表.xlsx> private/scout_ids.json > private/import_curriculum.sql
 *
 * シート
 * - 「うさぎ」「しか」「くま」：1行＝1人。4行目＝課目番号、5行目＝細目（①②…。空なら細目は1つ）、7行目から記録。
 *   「プロフィール」列は履修マスタにないので読まない。「完修日」列に日付があれば年次の修了（awards）にする
 * - 「チャレンジn組」：3行目＝氏名、A列＝「1-1 国際」のような課目。日付は取得日、「済」は前年度までの取得で仮に 2026-03-31
 *
 * 履修マスタ（supabase/master/curriculum.csv）より Excel の細目の列が多い課目（なわ結びの①②）は、
 * 全部の列に日付があるときだけ、いちばん遅い日付で完了にする（一部だけのときは登録せず、標準エラーに出す）。
 * Excel のセルのコメントで ExcelJS が落ちるときは、コメントを外したコピーを渡す。
 */
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { parseCurriculumCsv } from '../src/features/curriculum/csv';
import { awardId, completionId, curriculumItemId } from '../src/lib/uuid';

const TROOP_ID = '312004d5-d6e5-45e0-ac07-ce28282804dd';
const PRIOR_DATE = '2026-03-31'; // チャレンジ章の「済」
const RANK_SHEETS: Record<string, string> = { うさぎ: 'U', しか: 'S', くま: 'K' };
const CIRCLED = '①②③④⑤⑥⑦⑧⑨';

const [xlsxPath, idsPath] = process.argv.slice(2);
if (!xlsxPath || !idsPath) throw new Error('Excel と scout_ids.json のパスを指定してください');
const scouts: { id: string; name: string }[] = JSON.parse(readFileSync(idsPath, 'utf8'));
const master = parseCurriculumCsv(readFileSync('supabase/master/curriculum.csv', 'utf8'));
if (master.errors.length) throw new Error(master.errors.join('\n'));
const live = master.rows.filter((r) => !r.valid_to);
const codes = new Set(live.map((r) => `${r.book_type}:${r.code}`));

const norm = (s: string) => s.replace(/[\s　・]/g, '');
const scoutByName = new Map(scouts.map((s) => [norm(s.name), s]));
const text = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('').trim();
    if ('formula' in v) return '';
    if ('text' in v) return String(v.text).trim();
  }
  return String(v).trim();
};
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

const errors: string[] = [];
const notes: string[] = [];
type Rec = { scout: { id: string; name: string }; book: 'cubbook' | 'challenge'; code: string; date: string };
const completions: Rec[] = [];
const awards: Rec[] = [];

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(xlsxPath);

function findScout(name: string, where: string) {
  const s = scoutByName.get(norm(name));
  if (!s) errors.push(`${where}: 「${name}」がスカウトにいません`);
  return s;
}

// カブブック
for (const [sheetName, rank] of Object.entries(RANK_SHEETS)) {
  const ws = wb.getWorksheet(sheetName);
  if (!ws) {
    errors.push(`シート「${sheetName}」がありません`);
    continue;
  }
  // 課目番号 → 課目の code（U-3-6 など）
  const subjectCode = new Map(
    live.filter((r) => r.book_type === 'cubbook' && r.level === 3 && r.code.startsWith(`${rank}-`)).map((r) => [r.code.split('-')[2], r.code]),
  );
  // 列 → 課目と細目番号
  const groups = new Map<string, { col: number; sub: number }[]>();
  let completedCol = 0;
  for (let col = 3; col <= ws.columnCount; col++) {
    const h3 = text(ws.getCell(3, col).value);
    if (h3 === 'プロフィール') continue;
    if (h3 === '完修日') {
      completedCol = col;
      break;
    }
    const n = text(ws.getCell(4, col).value);
    const code = subjectCode.get(n);
    if (!code) {
      errors.push(`${sheetName} ${ws.getCell(4, col).address}: 課目番号「${n}」が履修マスタにありません`);
      continue;
    }
    const mark = text(ws.getCell(5, col).value);
    const sub = mark ? CIRCLED.indexOf(mark) + 1 : 1;
    groups.set(code, [...(groups.get(code) ?? []), { col, sub }]);
  }
  const detailCount = (code: string) => live.filter((r) => r.book_type === 'cubbook' && r.parent_code === code).length;

  ws.eachRow((row, n) => {
    if (n < 7) return;
    const name = text(row.getCell(2).value);
    if (!name) return;
    const scout = findScout(name, `${sheetName} ${n}行目`);
    if (!scout) return;
    for (const [code, cols] of groups) {
      const dates = cols.map((c) => text(row.getCell(c.col).value));
      for (const [i, d] of dates.entries()) {
        if (d && !isDate(d)) errors.push(`${sheetName} ${row.getCell(cols[i].col).address}: 「${d}」が日付として読めません`);
      }
      const details = detailCount(code);
      if (cols.length === details) {
        cols.forEach((c, i) => {
          if (dates[i]) completions.push({ scout, book: 'cubbook', code: `${code}-${c.sub}`, date: dates[i] });
        });
      } else if (details === 1) {
        // Excel の列が多い（なわ結びの①②）：全部そろったら、いちばん遅い日付で完了
        const filled = dates.filter(Boolean);
        if (filled.length === cols.length) completions.push({ scout, book: 'cubbook', code: `${code}-1`, date: filled.sort().at(-1)! });
        else if (filled.length) notes.push(`${sheetName} ${scout.name} ${code}: ${cols.length}列のうち${filled.length}列だけ日付があるので登録しない（${filled.join('、')}）`);
      } else {
        errors.push(`${sheetName} ${code}: Excel は${cols.length}列、履修マスタの細目は${details}個で対応が決まりません`);
      }
    }
    const done = completedCol ? text(row.getCell(completedCol).value) : '';
    if (done) {
      if (isDate(done)) awards.push({ scout, book: 'cubbook', code: rank, date: done });
      else errors.push(`${sheetName} ${n}行目: 完修日「${done}」が日付として読めません`);
    }
  });
}

// チャレンジ章
for (const ws of wb.worksheets.filter((w) => w.name.startsWith('チャレンジ'))) {
  const cols: { col: number; scout: { id: string; name: string } }[] = [];
  for (let col = 2; col <= ws.columnCount; col++) {
    const name = text(ws.getCell(3, col).value);
    if (!name) continue;
    const scout = findScout(name, `${ws.name} ${ws.getCell(3, col).address}`);
    if (scout) cols.push({ col, scout });
  }
  ws.eachRow((row, n) => {
    const label = text(row.getCell(1).value);
    const m = /^(\d+-\d+)\s/.exec(label);
    if (!m) return;
    const code = m[1];
    if (!codes.has(`challenge:${code}`)) {
      errors.push(`${ws.name} ${n}行目: 課目「${label}」が履修マスタにありません`);
      return;
    }
    for (const c of cols) {
      const v = text(row.getCell(c.col).value);
      if (!v) continue;
      if (v === '済') completions.push({ scout: c.scout, book: 'challenge', code, date: PRIOR_DATE });
      else if (isDate(v)) completions.push({ scout: c.scout, book: 'challenge', code, date: v });
      else errors.push(`${ws.name} ${row.getCell(c.col).address}: 「${v}」は日付か「済」にしてください`);
    }
  });
}

for (const r of [...completions, ...awards]) {
  if (!codes.has(`${r.book}:${r.code}`)) errors.push(`${r.scout.name}: ${r.code} が履修マスタにありません`);
}
const seen = new Set<string>();
for (const r of completions) {
  const k = `${r.scout.id}:${r.book}:${r.code}`;
  if (seen.has(k)) errors.push(`${r.scout.name} の ${r.code} が2回出てきます`);
  seen.add(k);
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

const q = (v: string | null) => (v === null ? 'null' : `'${v.replace(/'/g, "''")}'`);
const rows = completions.map((r) => {
  const item = curriculumItemId(r.book, r.code);
  return `  (${q(completionId(r.scout.id, item))}, ${q(TROOP_ID)}, ${q(r.scout.id)}, ${q(item)}, ${q(r.date)}, clock_timestamp())`;
});
const out: string[] = [];
out.push('-- ブックの記録の一括登録（生成元: scripts/gen-import-curriculum.ts）');
out.push(`-- 細目・課目の完了 ${completions.length}件、年次の修了 ${awards.length}件。個人情報を含むのでコミットしない`);
out.push('begin;');
out.push('');
out.push('-- 2回流したときは止める');
out.push(`do $$ begin
  if exists (select 1 from public.completions where scout_id in (${[...new Set(completions.map((r) => q(r.scout.id)))].join(', ')}) and deleted_at is null) then
    raise exception 'この SQL はもう流してある（このスカウトたちの記録がすでにある）';
  end if;
end $$;`);
out.push('');
out.push('insert into public.completions (id, troop_id, scout_id, item_id, completed_on, client_updated_at) values');
// アプリで記録して取り消した行（論理削除）は id が同じなので、Excel の値で戻す
const revive =
  '\n  on conflict (id) do update set completed_on = excluded.completed_on, deleted_at = null, client_updated_at = excluded.client_updated_at;';
out.push(rows.join(',\n') + revive);
if (awards.length) {
  out.push('insert into public.awards (id, troop_id, scout_id, item_id, completed_on, client_updated_at) values');
  out.push(
    awards
      .map((r) => {
        const item = curriculumItemId(r.book, r.code);
        return `  (${q(awardId(r.scout.id, item))}, ${q(TROOP_ID)}, ${q(r.scout.id)}, ${q(item)}, ${q(r.date)}, clock_timestamp())`;
      })
      .join(',\n') + revive,
  );
}
out.push('');
out.push('-- 確認');
out.push(`select (select count(*) from public.completions where troop_id = ${q(TROOP_ID)} and deleted_at is null) as completions,
       (select count(*) from public.awards where troop_id = ${q(TROOP_ID)} and deleted_at is null) as awards;`);
out.push('commit;');
console.log(out.join('\n'));

// 確認用の集計（標準エラー）
const summary = new Map<string, { cub: number; ch: number; prior: number }>();
for (const r of completions) {
  const s = summary.get(r.scout.name) ?? { cub: 0, ch: 0, prior: 0 };
  if (r.book === 'cubbook') s.cub++;
  else if (r.date === PRIOR_DATE) s.prior++;
  else s.ch++;
  summary.set(r.scout.name, s);
}
console.error(`完了 ${completions.length}件（カブブック ${completions.filter((r) => r.book === 'cubbook').length}、チャレンジ章 ${completions.filter((r) => r.book === 'challenge').length}）、年次の修了 ${awards.length}件`);
for (const s of scouts) {
  const v = summary.get(s.name);
  console.error(`  ${s.name}: ${v ? `カブブック細目 ${v.cub}／チャレンジ章 今年度 ${v.ch}・済 ${v.prior}` : '記録なし'}`);
}
if (notes.length) console.error(`登録しないもの:\n${notes.join('\n')}`);
