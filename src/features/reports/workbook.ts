/**
 * Excel 出力の中身（シートごとの表）を組み立てる（純粋関数。ExcelJS には依存しない）。
 * 集計は画面と同じ attendanceReport / curriculumReport を使う（CLAUDE.md 方針7）。
 * 書式を付けてファイルにするのは excel.ts（ExcelJS を動的に読み込む）。
 */
import type { Award, Completion, Member } from '../../db/db';
import { ACTIVITY_KIND_LABELS } from '../activities/labels';
import { ATTENDANCE_LABELS } from '../attendance/roster';
import { BOOK_TYPE_LABELS, itemLabel, pathOf } from '../curriculum/tree';
import { ATTENDANCE_MARKS, formatRate, type AttendanceReport } from './attendanceReport';
import type { CurriculumReport } from './curriculumReport';

/** 日付は { date: 'YYYY-MM-DD' } で渡し、Excel の日付型にする */
export type Cell = string | number | null | { date: string };

export type Sheet = {
  name: string;
  /** 見出しの行数（太字・枠固定にする） */
  headerRows: number;
  /** 左側の固定列の数 */
  frozenCols: number;
  rows: Cell[][];
  widths: number[];
};

export type WorkbookInput = {
  troopName: string;
  fiscalYear: number;
  from: string;
  to: string;
  denName: string | null;
  exportedAt: Date;
  lastSyncedAt: string | null;
  pending: number;
  attendance: AttendanceReport;
  cubbook: CurriculumReport;
  challenge: CurriculumReport;
  members: Member[];
};

const d = (date: string | null | undefined): Cell => (date ? { date } : null);
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const dateTime = (iso: string | Date) =>
  new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'medium', timeStyle: 'short' });

export function buildWorkbook(input: WorkbookInput): Sheet[] {
  return [
    conditionsSheet(input),
    attendanceSheet(input.attendance),
    cubbookSheet(input.cubbook),
    challengeSheet(input.challenge),
    detailSheet(input),
  ];
}

function conditionsSheet(input: WorkbookInput): Sheet {
  const rows: Cell[][] = [
    ['項目', '内容'],
    ['隊', input.troopName],
    ['年度', `${input.fiscalYear}年度`],
    ['期間', `${input.from} 〜 ${input.to}`],
    ['組', input.denName ?? '全員'],
    ['出力日時', dateTime(input.exportedAt)],
    ['最終同期', input.lastSyncedAt ? dateTime(input.lastSyncedAt) : '未同期'],
  ];
  if (input.pending > 0) {
    rows.push(['注意', `この端末に未送信の変更が ${input.pending} 件あります（この出力には含まれています）`]);
  }
  rows.push(['注意', 'この端末に同期済みのデータから作成しています。最終同期より後に他の端末で入力された内容は含まれません']);
  if (input.attendance.usedFallback) {
    rows.push(['注意', `${input.fiscalYear}年度の組・所属が登録されていないため、在籍中の全員を出力しています`]);
  }
  return { name: '条件', headerRows: 1, frozenCols: 0, rows, widths: [12, 80] };
}

function attendanceSheet(r: AttendanceReport): Sheet {
  const fixed = ['組', '氏名', 'ふりがな'];
  const totals = ['出席', '欠席（連絡あり）', '欠席（連絡なし）', '未入力', '出席率'];
  const header1: Cell[] = [...fixed, ...r.activities.map((a) => md(a.held_on)), ...totals];
  const header2: Cell[] = [
    '',
    '',
    '',
    ...r.activities.map((a) => `${ACTIVITY_KIND_LABELS[a.kind]}：${a.title}`),
    ...totals.map(() => ''),
  ];
  const body: Cell[][] = r.rows.map((row) => [
    row.den?.name ?? '組未設定',
    row.scout.name,
    row.scout.name_kana,
    ...r.activities.map((a) => {
      const s = row.cells.get(a.id);
      if (s) return ATTENDANCE_MARKS[s];
      return row.targetIds.has(a.id) ? '' : '－';
    }),
    row.present,
    row.absentNotified,
    row.absent,
    row.unrecorded,
    formatRate(row.rate),
  ]);
  const footer: Cell[] = ['', '出席人数', '', ...r.activities.map((a) => r.presentByActivity.get(a.id) ?? 0), ...totals.map(() => '')];
  const legend: Cell[] = [
    '',
    `${ATTENDANCE_MARKS.present}=${ATTENDANCE_LABELS.present}　${ATTENDANCE_MARKS.absent_notified}=${ATTENDANCE_LABELS.absent_notified}　${ATTENDANCE_MARKS.absent}=${ATTENDANCE_LABELS.absent}　空欄=未入力　－=対象外（他の組の活動）`,
  ];
  return {
    name: '出欠表',
    headerRows: 2,
    frozenCols: 3,
    rows: [header1, header2, ...body, footer, [], legend],
    widths: [8, 14, 16, ...r.activities.map(() => 6), 6, 8, 8, 7, 7],
  };
}

function cubbookSheet(r: CurriculumReport): Sheet {
  const fixed = ['組', '氏名', 'ふりがな'];
  const header1: Cell[] = [...fixed];
  const header2: Cell[] = ['', '', ''];
  for (const root of r.roots) {
    header1.push(root.item.name, '', '');
    header2.push('進捗', '修了日', '授与日');
  }
  header1.push('合計', '');
  header2.push('進捗', '達成率');
  for (const c of r.columns) {
    header1.push(c.root.item.name);
    header2.push(pathOf(c.leaf).slice(1).map(itemLabel).join(' › '));
  }
  const body: Cell[][] = r.rows.map((row) => {
    const cells: Cell[] = [row.den?.name ?? '組未設定', row.scout.name, row.scout.name_kana];
    for (const root of r.roots) {
      const p = row.roots.get(root.item.id)!;
      cells.push(`${p.done}/${p.total}`, d(p.award?.completed_on), d(p.award?.awarded_on));
    }
    cells.push(`${row.done}/${row.total}`, formatRate(row.rate));
    for (const c of r.columns) cells.push(d(row.completions.get(c.leaf.item.id)?.completed_on));
    return cells;
  });
  return {
    name: `${BOOK_TYPE_LABELS.cubbook}進捗`,
    headerRows: 2,
    frozenCols: 3,
    rows: [header1, header2, ...body],
    widths: [8, 14, 16, ...r.roots.flatMap(() => [7, 11, 11]), 8, 7, ...r.columns.map(() => 11)],
  };
}

function challengeSheet(r: CurriculumReport): Sheet {
  const header1: Cell[] = ['組', '氏名', 'ふりがな'];
  const header2: Cell[] = ['', '', ''];
  for (const root of r.roots) {
    const required = root.item.required_count !== null ? `（必要${root.item.required_count}）` : '';
    header1.push(`${itemLabel(root.item)}${required}`, '', '');
    header2.push('進捗', '修了日', '授与日');
  }
  header1.push('修了した章');
  header2.push('');
  const body: Cell[][] = r.rows.map((row) => {
    const cells: Cell[] = [row.den?.name ?? '組未設定', row.scout.name, row.scout.name_kana];
    let awarded = 0;
    for (const root of r.roots) {
      const p = row.roots.get(root.item.id)!;
      if (p.award?.completed_on || p.award?.awarded_on) awarded++;
      cells.push(`${p.done}/${p.total}`, d(p.award?.completed_on), d(p.award?.awarded_on));
    }
    cells.push(awarded);
    return cells;
  });
  return {
    name: BOOK_TYPE_LABELS.challenge,
    headerRows: 2,
    frozenCols: 3,
    rows: [header1, header2, ...body],
    widths: [8, 14, 16, ...r.roots.flatMap(() => [7, 11, 11]), 10],
  };
}

/** 明細：期間内の細目の完了と、修了・授与の記録を日付順に1行ずつ */
function detailSheet(input: WorkbookInput): Sheet {
  const leaderName = new Map(input.members.map((m) => [m.user_id, m.display_name]));
  type Line = { sortDate: string; cells: Cell[] };
  const lines: Line[] = [];
  for (const report of [input.cubbook, input.challenge]) {
    const book = BOOK_TYPE_LABELS[report.bookType];
    const leafById = new Map(report.columns.map((c) => [c.leaf.item.id, c.leaf]));
    const rootById = new Map(report.roots.map((r) => [r.item.id, r]));
    for (const row of report.rows) {
      const who = (c: Completion | Award) => (c.updated_by ? (leaderName.get(c.updated_by) ?? '') : '（未送信）');
      for (const c of row.completions.values()) {
        if (c.completed_on < input.from || c.completed_on > input.to) continue;
        const path = pathOf(leafById.get(c.item_id)!);
        lines.push({
          sortDate: c.completed_on,
          cells: [
            d(c.completed_on),
            '細目の完了',
            row.den?.name ?? '組未設定',
            row.scout.name,
            book,
            path[0].name,
            path.slice(1).map(itemLabel).join(' › '),
            c.note,
            who(c),
          ],
        });
      }
      for (const [rootId, p] of row.roots) {
        const a = p.award;
        if (!a) continue;
        const root = rootById.get(rootId)!;
        for (const [date, kind] of [
          [a.completed_on, '修了'],
          [a.awarded_on, '授与'],
        ] as const) {
          if (!date || date < input.from || date > input.to) continue;
          lines.push({
            sortDate: date,
            cells: [d(date), kind, row.den?.name ?? '組未設定', row.scout.name, book, root.item.name, '', a.note, who(a)],
          });
        }
      }
    }
  }
  lines.sort((a, b) => a.sortDate.localeCompare(b.sortDate));
  return {
    name: '履修明細',
    headerRows: 1,
    frozenCols: 0,
    rows: [['日付', '種別', '組', '氏名', 'ブック', '課程・章', '細目', 'メモ', '記録者'], ...lines.map((l) => l.cells)],
    widths: [11, 10, 8, 14, 12, 16, 36, 24, 12],
  };
}

/** ファイル名：カブ隊_2026年度_1組_20261205.xlsx */
export function workbookFileName(input: Pick<WorkbookInput, 'fiscalYear' | 'denName' | 'exportedAt'>): string {
  const t = input.exportedAt;
  const stamp = `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`;
  return `カブ隊_${input.fiscalYear}年度${input.denName ? `_${input.denName}` : ''}_${stamp}.xlsx`;
}
