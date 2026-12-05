/**
 * 本物の名簿（CSV）を本番DBに一括登録する SQL を作る（1回きりの移行用）。
 *   npx vite-node scripts/gen-import-scouts.ts private/scouts.csv > private/import_scouts.sql
 *
 * 生成する SQL（1トランザクション）：
 * 1. 今あるデータ（スカウト・保護者情報・組・所属・活動・出欠・履修・章・表彰）を片付ける
 *    - 同期するテーブルは論理削除（deleted_at）。端末からは次の同期で消える
 *    - scout_private は端末に同期しないので物理削除
 * 2. CSV のスカウトを登録する（状態は在籍。組の割り当ては画面で行う）
 * 3. 件数を表示する
 * 同じ SQL を2回流すと、登録したスカウトまで消さないように例外で止まる。
 *
 * CSV（UTF-8。Excel なら「CSV UTF-8（コンマ区切り）」で保存）の列：
 *   氏名*, ふりがな*, 生年月日*, 入隊日, 登録番号, 性別（男/女/その他）, 小学校, 備考, 保護者氏名, 住所
 *   日付は 2017/05/10 または 2017-05-10。* は必須。
 */
import { readFileSync } from 'node:fs';
import { v4 } from 'uuid';
import { gradeLabel, schoolGrade } from '../src/features/scouts/eligibility';
import { fiscalYearOf, todayLocal } from '../src/lib/dates';

const TROOP_ID = '312004d5-d6e5-45e0-ac07-ce28282804dd';
const SYNC_TABLES = ['commendations', 'awards', 'completions', 'attendances', 'activities', 'enrollments', 'dens', 'scouts'];
const COLUMNS = ['氏名', 'ふりがな', '生年月日', '入隊日', '登録番号', '性別', '小学校', '備考', '保護者氏名', '住所'] as const;
const GENDER: Record<string, string> = { 男: 'male', 女: 'female', その他: 'other' };

/** ダブルクォート・改行入りのセルにも対応した最小限の CSV パーサ */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') row.push(cell), (cell = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell), rows.push(row), (row = []), (cell = '');
    } else cell += c;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

function parseDate(v: string): string | null {
  const m = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(v);
  if (!m) return null;
  const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

const path = process.argv[2];
if (!path) throw new Error('CSV のパスを指定してください');
const [header, ...body] = parseCsv(readFileSync(path, 'utf8').replace(/^﻿/, ''));
const idx = Object.fromEntries(COLUMNS.map((c) => [c, header.map((h) => h.trim()).indexOf(c)])) as Record<(typeof COLUMNS)[number], number>;
for (const c of ['氏名', 'ふりがな', '生年月日'] as const) if (idx[c] < 0) throw new Error(`列「${c}」がありません`);

const fy = fiscalYearOf(todayLocal());
const errors: string[] = [];
const warnings: string[] = [];
const regNos = new Map<string, number>();
const scouts = body.map((r, i) => {
  const line = i + 2;
  const get = (c: (typeof COLUMNS)[number]) => (idx[c] >= 0 ? (r[idx[c]] ?? '').trim() : '');
  const name = get('氏名');
  const kana = get('ふりがな');
  if (!name) errors.push(`${line}行目: 氏名がありません`);
  if (!kana) errors.push(`${line}行目: ふりがながありません`);
  const birth = parseDate(get('生年月日'));
  if (!birth) errors.push(`${line}行目（${name}）: 生年月日「${get('生年月日')}」が日付として読めません`);
  const joined = get('入隊日') ? parseDate(get('入隊日')) : null;
  if (get('入隊日') && !joined) errors.push(`${line}行目（${name}）: 入隊日「${get('入隊日')}」が日付として読めません`);
  const gender = get('性別') ? GENDER[get('性別')] : null;
  if (gender === undefined) errors.push(`${line}行目（${name}）: 性別は 男/女/その他 のどれかにしてください`);
  const regNo = get('登録番号') || null;
  if (regNo) {
    if (regNos.has(regNo)) errors.push(`${line}行目（${name}）: 登録番号 ${regNo} が ${regNos.get(regNo)}行目と重複しています`);
    regNos.set(regNo, line);
  }
  const grade = schoolGrade(birth, fy);
  if (birth && (grade === null || grade < 3 || grade > 5)) {
    warnings.push(`${line}行目（${name}）: ${fy}年度は${gradeLabel(grade)}のため名簿には出ません`);
  }
  return {
    id: v4(),
    name,
    kana,
    birth,
    joined,
    regNo,
    gender: gender ?? null,
    school: get('小学校') || null,
    note: get('備考') || null,
    guardian: get('保護者氏名') || null,
    address: get('住所') || null,
    grade,
  };
});
if (scouts.length === 0) errors.push('スカウトが1人もいません');
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

const q = (v: string | null) => (v === null ? 'null' : `'${v.replace(/'/g, "''")}'`);
const ids = scouts.map((s) => q(s.id)).join(', ');
const out: string[] = [];
out.push(`-- 本物の名簿の一括登録（生成元: scripts/gen-import-scouts.ts ${path.replace(/\\/g, '/')}）`);
out.push(`-- スカウト ${scouts.length}人。今あるデータは片付ける。個人情報を含むのでコミットしない`);
out.push('begin;');
out.push('');
out.push('-- 2回流したときは止める（登録したスカウトまで消さないため）');
out.push(`do $$ begin
  if exists (select 1 from public.scouts where id in (${ids})) then
    raise exception 'この SQL はもう流してある';
  end if;
end $$;`);
out.push('');
out.push('-- 1. 今あるデータを片付ける（同期するテーブルは論理削除。client_updated_at も上げないと同期トリガーで弾かれる）');
for (const t of SYNC_TABLES) {
  out.push(
    `update public.${t} set deleted_at = clock_timestamp(), client_updated_at = clock_timestamp() where troop_id = ${q(TROOP_ID)} and deleted_at is null;`,
  );
}
out.push(`delete from public.scout_private where troop_id = ${q(TROOP_ID)};`);
out.push('');
out.push('-- 2. スカウトを登録する');
out.push('insert into public.scouts (id, troop_id, name, name_kana, gender, birth_date, joined_on, registration_no, school, status, note, client_updated_at) values');
out.push(
  scouts
    .map(
      (s) =>
        `  (${q(s.id)}, ${q(TROOP_ID)}, ${q(s.name)}, ${q(s.kana)}, ${q(s.gender)}, ${q(s.birth)}, ${q(s.joined)}, ${q(s.regNo)}, ${q(s.school)}, 'active', ${q(s.note)}, clock_timestamp())`,
    )
    .join(',\n') + ';',
);
const priv = scouts.filter((s) => s.guardian || s.address);
if (priv.length) {
  out.push('insert into public.scout_private (scout_id, troop_id, guardian_name, address) values');
  out.push(priv.map((s) => `  (${q(s.id)}, ${q(TROOP_ID)}, ${q(s.guardian)}, ${q(s.address)})`).join(',\n') + ';');
}
out.push('');
out.push('-- 3. 確認（在籍しているスカウトの数）');
out.push(`select count(*) as active_scouts from public.scouts where troop_id = ${q(TROOP_ID)} and deleted_at is null;`);
out.push('commit;');
console.log(out.join('\n'));

const byGrade = new Map<string, number>();
for (const s of scouts) byGrade.set(gradeLabel(s.grade), (byGrade.get(gradeLabel(s.grade)) ?? 0) + 1);
console.error(`スカウト ${scouts.length}人（${fy}年度：${[...byGrade].map(([g, n]) => `${g} ${n}人`).join('、')}）、保護者・住所あり ${priv.length}人`);
if (warnings.length) console.error(`注意:\n${warnings.join('\n')}`);
