/**
 * Excel 出力の中身（シートごとの表）を組み立てる（純粋関数。ExcelJS には依存しない）。
 * 集計は画面と同じ attendanceReport / curriculumReport を使う（CLAUDE.md 方針7）。
 * 書式を付けてファイルにするのは excel.ts（ExcelJS を動的に読み込む）。
 */
import type { Award, Commendation, Completion, Member, Scout } from '../../db/db';
import { activityKindLabel } from '../activities/labels';
import { ATTENDANCE_LABELS } from '../attendance/roster';
import { BOOK_TYPE_LABELS, itemLabel, pathOf } from '../curriculum/tree';
import { ATTENDANCE_MARKS, formatRate, OUTSIDE, type AttendanceReport } from './attendanceReport';
import type { CurriculumReport, CurriculumSection } from './curriculumReport';
import type { CommendationReport } from './commendationReport';
import { COMMENDATION_KIND_LABELS, summarizeTitles } from '../commendations/commendations';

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
  commendation: CommendationReport;
  members: Member[];
  /** 表彰の明細で受賞者の名前を出すため */
  scouts: Scout[];
};

const d = (date: string | null | undefined): Cell => (date ? { date } : null);
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const dateTime = (iso: string | Date) =>
  new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'medium', timeStyle: 'short' });

export function buildWorkbook(input: WorkbookInput): Sheet[] {
  return [
    conditionsSheet(input),
    attendanceSheet(input.attendance),
    ...input.cubbook.sections.map(cubbookSheet),
    challengeSheet(input.challenge),
    detailSheet(input),
    commendationSheet(input.commendation),
    commendationDetailSheet(input),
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
  if (input.attendance.missingBirthDate > 0) {
    rows.push(['注意', `生年月日が未入力のスカウトが ${input.attendance.missingBirthDate} 人います（学年が分からないため出力していません）`]);
  }
  return { name: '条件', headerRows: 1, frozenCols: 0, rows, widths: [12, 80] };
}

const ATTENDANCE_COLUMNS = ['present', 'absent', 'late', 'early_leave', 'excused'] as const;

function attendanceSheet(r: AttendanceReport): Sheet {
  const fixed = ['組', '氏名', 'ふりがな'];
  const totals = [...ATTENDANCE_COLUMNS.map((s) => ATTENDANCE_LABELS[s]), '未入力', '出席率'];
  const header1: Cell[] = [...fixed, ...r.activities.map((a) => md(a.held_on)), ...totals];
  const header2: Cell[] = [
    '',
    '',
    '',
    ...r.activities.map((a) => `${activityKindLabel(a.kind)}：${a.title}`),
    ...totals.map(() => ''),
  ];
  const body: Cell[][] = r.rows.map((row) => [
    row.den?.name ?? '組未設定',
    row.scout.name,
    row.scout.name_kana,
    ...r.activities.map((a) => {
      const s = row.cells.get(a.id);
      return s === OUTSIDE ? '―' : s ? ATTENDANCE_MARKS[s] : '';
    }),
    ...ATTENDANCE_COLUMNS.map((s) => row.counts[s]),
    row.unrecorded,
    formatRate(row.rate),
  ]);
  const footer: Cell[] = ['', '出席人数', '', ...r.activities.map((a) => r.attendedByActivity.get(a.id) ?? 0), ...totals.map(() => '')];
  const footerRate: Cell[] = ['', '出席率', '', ...r.activities.map((a) => formatRate(r.rateByActivity.get(a.id) ?? null)), ...totals.map(() => '')];
  const legend: Cell[] = [
    '',
    [...ATTENDANCE_COLUMNS.map((s) => `${ATTENDANCE_MARKS[s]}=${ATTENDANCE_LABELS[s]}`), '空欄=未入力', '―=対象外（入隊前・休隊／退団後）'].join('　') +
      '。出席率＝(出席・遅刻・早退・公休)÷(対象だった活動の数)。出席人数は遅刻・早退・公休を含む。活動ごとの出席率＝出席人数÷その活動が対象だった人数',
  ];
  return {
    name: '出欠表',
    headerRows: 2,
    frozenCols: 3,
    rows: [header1, header2, ...body, footer, footerRate, [], legend],
    widths: [8, 14, 16, ...r.activities.map(() => 6), ...ATTENDANCE_COLUMNS.map(() => 6), 7, 7],
  };
}

/** カブブックは年次ごとに1シート。列は課程の修了・授与、進捗、細目ごとの完了日 */
function cubbookSheet(section: CurriculumSection): Sheet {
  const header1: Cell[] = ['組', '氏名', 'ふりがな', '課程の修了日', '授与日', '進捗', '達成率'];
  const header2: Cell[] = ['', '', '', '', '', '', ''];
  for (const c of section.columns) {
    header1.push(itemLabel(c.group.item));
    header2.push(itemLabel(c.unit.item));
  }
  const body: Cell[][] = section.rows.map((row) => [
    row.den?.name ?? '組未設定',
    row.scout.name,
    row.scout.name_kana,
    d(row.award?.completed_on),
    d(row.award?.awarded_on),
    `${row.done}/${row.total}`,
    formatRate(row.rate),
    ...section.columns.map((c) => d(row.completions.get(c.unit.item.id)?.completed_on)),
  ]);
  const rows = [header1, header2, ...body];
  if (!section.rank) rows.push([], ['', `${section.title}：年度所属に年次が登録されていないため、細目を出せません`]);
  return {
    name: `${BOOK_TYPE_LABELS.cubbook}（${section.title}）`,
    headerRows: 2,
    frozenCols: 3,
    rows,
    widths: [8, 14, 16, 11, 11, 7, 7, ...section.columns.map(() => 12)],
  };
}

/** チャレンジ章：列は課目（＝章）ごとの取得日 */
function challengeSheet(r: CurriculumReport): Sheet {
  const section = r.sections[0];
  const columns = section?.columns ?? [];
  const header1: Cell[] = ['組', '氏名', 'ふりがな', '取得した章', ...columns.map((c) => itemLabel(c.group.item))];
  const header2: Cell[] = ['', '', '', '', ...columns.map((c) => itemLabel(c.unit.item))];
  const body: Cell[][] = (section?.rows ?? []).map((row) => [
    row.den?.name ?? '組未設定',
    row.scout.name,
    row.scout.name_kana,
    row.done,
    ...columns.map((c) => d(row.completions.get(c.unit.item.id)?.completed_on)),
  ]);
  return {
    name: BOOK_TYPE_LABELS.challenge,
    headerRows: 2,
    frozenCols: 3,
    rows: [header1, header2, ...body],
    widths: [8, 14, 16, 9, ...columns.map(() => 11)],
  };
}

/** 明細：期間内の細目の完了・章の取得と、課程の修了・授与を日付順に1行ずつ */
function detailSheet(input: WorkbookInput): Sheet {
  const leaderName = new Map(input.members.map((m) => [m.user_id, m.display_name]));
  const who = (c: Completion | Award) => (c.updated_by ? (leaderName.get(c.updated_by) ?? '') : '（未送信）');
  const inPeriod = (date: string | null): date is string => !!date && date >= input.from && date <= input.to;
  type Line = { sortDate: string; cells: Cell[] };
  const lines: Line[] = [];
  for (const report of [input.cubbook, input.challenge]) {
    const book = BOOK_TYPE_LABELS[report.bookType];
    const kind = report.bookType === 'cubbook' ? '細目の完了' : '章の取得';
    for (const section of report.sections) {
      const unitById = new Map(section.columns.map((c) => [c.unit.item.id, c.unit]));
      for (const row of section.rows) {
        const base = [row.den?.name ?? '組未設定', row.scout.name, book];
        for (const c of row.completions.values()) {
          if (!inPeriod(c.completed_on)) continue;
          const path = pathOf(unitById.get(c.item_id)!);
          lines.push({
            sortDate: c.completed_on,
            cells: [d(c.completed_on), kind, ...base, path[0].name, path.slice(1).map(itemLabel).join(' › '), c.note, who(c)],
          });
        }
        const a = row.award;
        if (!a) continue;
        for (const [date, label] of [
          [a.completed_on, '課程の修了'],
          [a.awarded_on, '課程の授与'],
        ] as const) {
          if (!inPeriod(date)) continue;
          lines.push({ sortDate: date, cells: [d(date), label, ...base, section.title, '', a.note, who(a)] });
        }
      }
    }
  }
  lines.sort((a, b) => a.sortDate.localeCompare(b.sortDate));
  return {
    name: '履修明細',
    headerRows: 1,
    frozenCols: 0,
    rows: [['日付', '種別', '組', '氏名', 'ブック', '年次・分類', '項目', 'メモ', '記録者'], ...lines.map((l) => l.cells)],
    widths: [11, 10, 8, 14, 12, 14, 48, 24, 12],
  };
}

/** 表彰：スカウト別（個人賞・組賞・合計）と、その下に組別（組賞の数） */
function commendationSheet(r: CommendationReport): Sheet {
  const rows: Cell[][] = [['組', '氏名', 'ふりがな', '個人賞', '組賞', '合計', '受けた賞']];
  for (const x of r.scoutRows) {
    rows.push([x.den?.name ?? '組未設定', x.scout.name, x.scout.name_kana, x.counts.individual, x.counts.den, x.counts.total, summarizeTitles(x.counts.titles)]);
  }
  rows.push([], ['組', '組賞', '受けた賞']);
  for (const x of r.denRows) rows.push([x.den.name, x.count, summarizeTitles(x.titles)]);
  return { name: '表彰', headerRows: 1, frozenCols: 0, rows, widths: [10, 14, 16, 8, 8, 8, 48] };
}

/** 表彰の明細：期間内の表彰を日付順に1行ずつ（組賞は受賞者をまとめて1行） */
function commendationDetailSheet(input: WorkbookInput): Sheet {
  const leaderName = new Map(input.members.map((m) => [m.user_id, m.display_name]));
  const scoutName = new Map(input.scouts.map((s) => [s.id, s.name]));
  const who = (c: Commendation) => (c.updated_by ? (leaderName.get(c.updated_by) ?? '') : '（未送信）');
  const rows: Cell[][] = [['日付', '活動', '種類', '賞の名前', '組', '受賞者', '人数', 'メモ', '記録者']];
  for (const e of input.commendation.entries) {
    const c = e.commendation;
    rows.push([
      d(e.activity.held_on),
      e.activity.title,
      COMMENDATION_KIND_LABELS[c.kind],
      c.title,
      c.kind === 'den' ? (e.den?.name ?? '（削除された組）') : '',
      e.recipients.map((id) => scoutName.get(id) ?? '（不明）').join('・'),
      e.recipients.length,
      c.note,
      who(c),
    ]);
  }
  return { name: '表彰明細', headerRows: 1, frozenCols: 0, rows, widths: [11, 20, 8, 20, 8, 40, 6, 24, 12] };
}

/** ファイル名：カブ隊_2026年度_1組_20261205.xlsx */
export function workbookFileName(input: Pick<WorkbookInput, 'fiscalYear' | 'denName' | 'exportedAt'>): string {
  const t = input.exportedAt;
  const stamp = `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`;
  return `カブ隊_${input.fiscalYear}年度${input.denName ? `_${input.denName}` : ''}_${stamp}.xlsx`;
}
