/**
 * 出欠の Excel（1行＝1活動、列＝スカウト）から、活動と出欠を本番DBに一括登録する SQL を作る（1回きりの移行用）。
 *   npx vite-node scripts/gen-import-attendance.ts <出欠.xlsx> private/scout_ids.json > private/import_attendance.sql
 *
 * - scout_ids.json は本番の在籍スカウト [{ id, name, joined_on }]（列見出しの名字と突き合わせる）
 * - 列見出しは「（1組）小崎」の形。名字（氏名の空白より前）の前方一致で1人に決まらなければエラー
 * - 種別：隊集会 / 組集会 / 団行事 / 地区行事
 * - 出欠：出席 / 欠席 / 遅刻 / 早退 / 公休。空欄は登録しない（入隊前の活動は空欄にしておく）
 * - 入隊日より前の活動に出欠が書いてあればエラー（アプリでは入隊前の活動に出欠を付けられないため）
 * - 出欠の id はアプリと同じ UUIDv5（活動 × スカウト）
 */
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { v4 } from 'uuid';
import { attendanceId } from '../src/lib/uuid';

const TROOP_ID = '312004d5-d6e5-45e0-ac07-ce28282804dd';
const KIND: Record<string, string> = { 隊集会: 'troop_meeting', 組集会: 'den_meeting', 団行事: 'group_event', 地区行事: 'district_event' };
const STATUS: Record<string, string> = { 出席: 'present', 欠席: 'absent', 遅刻: 'late', 早退: 'early_leave', 公休: 'excused' };

const [xlsxPath, idsPath] = process.argv.slice(2);
if (!xlsxPath || !idsPath) throw new Error('Excel と scout_ids.json のパスを指定してください');
const scouts: { id: string; name: string; joined_on: string | null }[] = JSON.parse(readFileSync(idsPath, 'utf8'));

const text = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('').trim();
    if ('result' in v) return text(v.result as ExcelJS.CellValue);
    if ('text' in v) return String(v.text).trim();
  }
  return String(v).trim();
};

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(xlsxPath);
const ws = wb.getWorksheet('出欠') ?? wb.worksheets[0];
const errors: string[] = [];

// 見出し：A=活動日 B=活動名 C=活動場所 D=種別 E〜=スカウト
const header = ws.getRow(1);
const columns: { col: number; label: string; scout: (typeof scouts)[number] }[] = [];
for (let col = 5; col <= ws.columnCount; col++) {
  const label = text(header.getCell(col).value);
  const m = /^（.+?）(.+)$/.exec(label);
  if (!m) continue; // スカウト数・出席数などの集計列
  const hits = scouts.filter((s) => s.name.split(/[ 　]/)[0].startsWith(m[1]));
  if (hits.length !== 1) {
    errors.push(`列「${label}」: スカウトが${hits.length === 0 ? '見つかりません' : `${hits.length}人います（${hits.map((h) => h.name).join('・')}）`}`);
    continue;
  }
  if (columns.some((c) => c.scout.id === hits[0].id)) errors.push(`列「${label}」: ${hits[0].name} の列が2つあります`);
  columns.push({ col, label, scout: hits[0] });
}
const missing = scouts.filter((s) => !columns.some((c) => c.scout.id === s.id));
if (missing.length) errors.push(`Excel に列がないスカウト: ${missing.map((s) => s.name).join('・')}`);

type Act = { id: string; held_on: string; title: string; place: string | null; kind: string; marks: { scoutId: string; status: string }[] };
const activities: Act[] = [];
const blanks: string[] = [];
ws.eachRow((row, n) => {
  if (n === 1) return;
  const held_on = text(row.getCell(1).value);
  const title = text(row.getCell(2).value);
  if (!held_on && !title) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(held_on)) errors.push(`${n}行目: 活動日「${held_on}」が日付として読めません`);
  if (!title) errors.push(`${n}行目: 活動名がありません`);
  const kindLabel = text(row.getCell(4).value);
  const kind = KIND[kindLabel];
  if (!kind) errors.push(`${n}行目: 種別「${kindLabel}」は ${Object.keys(KIND).join('/')} のどれかにしてください`);
  const act: Act = { id: v4(), held_on, title, place: text(row.getCell(3).value) || null, kind, marks: [] };
  for (const c of columns) {
    const v = text(row.getCell(c.col).value);
    const beforeJoin = !!c.scout.joined_on && held_on < c.scout.joined_on;
    if (!v) {
      if (!beforeJoin) blanks.push(`${held_on} ${title}：${c.scout.name}`);
      continue;
    }
    const status = STATUS[v];
    if (!status) errors.push(`${n}行目 ${c.label}: 出欠「${v}」は ${Object.keys(STATUS).join('/')} のどれかにしてください`);
    else if (beforeJoin) errors.push(`${n}行目 ${c.label}: 入隊日（${c.scout.joined_on}）より前の活動に出欠「${v}」が入っています`);
    else act.marks.push({ scoutId: c.scout.id, status });
  }
  activities.push(act);
});
if (activities.length === 0) errors.push('活動が1件もありません');
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

const q = (v: string | null) => (v === null ? 'null' : `'${v.replace(/'/g, "''")}'`);
const marks = activities.flatMap((a) => a.marks.map((m) => ({ ...m, activityId: a.id })));
const out: string[] = [];
out.push(`-- 活動と出欠の一括登録（生成元: scripts/gen-import-attendance.ts）`);
out.push(`-- 活動 ${activities.length}件・出欠 ${marks.length}件。個人情報を含むのでコミットしない`);
out.push('begin;');
out.push('');
out.push('-- 2回流したときは止める');
out.push(`do $$ begin
  if exists (select 1 from public.activities where id in (${activities.map((a) => q(a.id)).join(', ')})) then
    raise exception 'この SQL はもう流してある';
  end if;
end $$;`);
out.push('');
out.push('insert into public.activities (id, troop_id, held_on, kind, title, place, client_updated_at) values');
out.push(
  activities
    .map((a) => `  (${q(a.id)}, ${q(TROOP_ID)}, ${q(a.held_on)}, ${q(a.kind)}, ${q(a.title)}, ${q(a.place)}, clock_timestamp())`)
    .join(',\n') + ';',
);
out.push('');
out.push('insert into public.attendances (id, troop_id, activity_id, scout_id, status, client_updated_at) values');
out.push(
  marks
    .map((m) => `  (${q(attendanceId(m.activityId, m.scoutId))}, ${q(TROOP_ID)}, ${q(m.activityId)}, ${q(m.scoutId)}, ${q(m.status)}, clock_timestamp())`)
    .join(',\n') + ';',
);
out.push('');
out.push('-- 確認');
out.push(`select (select count(*) from public.activities where troop_id = ${q(TROOP_ID)} and deleted_at is null) as activities,
       (select count(*) from public.attendances where troop_id = ${q(TROOP_ID)} and deleted_at is null) as attendances;`);
out.push('commit;');
console.log(out.join('\n'));

const byStatus = new Map<string, number>();
for (const m of marks) byStatus.set(m.status, (byStatus.get(m.status) ?? 0) + 1);
const label = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [v, k]));
console.error(`活動 ${activities.length}件（${activities[0].held_on}〜${activities.at(-1)!.held_on}）、出欠 ${marks.length}件（${[...byStatus].map(([s, n]) => `${label[s]} ${n}`).join('、')}）`);
for (const c of columns.filter((c) => activities.some((a) => c.scout.joined_on && a.held_on < c.scout.joined_on))) {
  const n = activities.filter((a) => c.scout.joined_on && a.held_on < c.scout.joined_on).length;
  console.error(`入隊前で対象外: ${c.scout.name}（入隊 ${c.scout.joined_on}）${n}件`);
}
if (blanks.length) console.error(`空欄（未入力のまま）:\n${blanks.join('\n')}`);
