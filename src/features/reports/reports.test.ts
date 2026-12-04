import { describe, expect, it } from 'vitest';
import type { Activity, Attendance, Award, Completion, CurriculumItem, Den, Enrollment, Member, Scout } from '../../db/db';
import { buildAttendanceReport, formatRate } from './attendanceReport';
import { buildCurriculumReport } from './curriculumReport';
import { createXlsx } from './excel';
import { buildWorkbook, workbookFileName } from './workbook';

const T = 'troop';
const base = { troop_id: T, client_updated_at: '2026-01-01T00:00:00Z', deleted_at: null, _dirty: 0 as const };
const scout = (id: string, kana: string, extra: Partial<Scout> = {}): Scout => ({
  ...base, id, name: `氏名${id}`, name_kana: kana, gender: null, birth_date: null, joined_on: null,
  registration_no: null, school: null, status: 'active', left_on: null, note: null, ...extra,
});
const den = (id: string, sort_order: number): Den => ({
  ...base, id, fiscal_year: 2026, name: `${sort_order}組`, leader_member_id: null, sort_order,
});
const enr = (scoutId: string, denId: string | null, fiscal_year = 2026): Enrollment => ({
  ...base, id: `e-${scoutId}-${fiscal_year}`, fiscal_year, scout_id: scoutId, den_id: denId, grade: null, rank: null,
  role_term1: null, role_term2: null, role_term3: null,
});
const act = (id: string, held_on: string, target_den_id: string | null = null, extra: Partial<Activity> = {}): Activity => ({
  ...base, id, held_on, kind: 'troop_meeting', title: `活動${id}`, place: null, target_den_id, note: null, ...extra,
});
const att = (activityId: string, scoutId: string, status: Attendance['status'], extra: Partial<Attendance> = {}): Attendance => ({
  ...base, id: `${activityId}-${scoutId}`, activity_id: activityId, scout_id: scoutId, status, note: null, ...extra,
});

const dens = [den('d1', 1), den('d2', 2)];
const scouts = [
  scout('s1', 'あ'),
  scout('s2', 'い'),
  scout('s3', 'う', { status: 'left' }), // 年度途中で退団
  scout('s4', 'え'), // この年度の所属なし
];
const enrollments = [enr('s1', 'd1'), enr('s2', 'd2'), enr('s3', 'd1'), enr('s4', 'd1', 2025)];
const yearRange = { fiscalYear: 2026, yearStart: '2026-04-01', yearEnd: '2027-03-31' };
const noFilter = { from: null, to: null, denId: null };

describe('buildAttendanceReport', () => {
  const activities = [
    act('a2', '2026-05-10'),
    act('a1', '2026-04-12'),
    act('a3', '2026-06-01', 'd2'), // 2組だけの活動
    act('old', '2026-03-29'), // 前年度
    act('del', '2026-05-20', null, { deleted_at: '2026-05-21T00:00:00Z' }),
  ];
  const attendances = [
    att('a1', 's1', 'present'),
    att('a2', 's1', 'absent_notified'),
    att('a1', 's2', 'present'),
    att('a3', 's2', 'present'),
    att('a1', 's3', 'absent'),
    att('a2', 's2', 'present', { deleted_at: '2026-05-11T00:00:00Z' }),
  ];
  const input = { ...yearRange, ...noFilter, scouts, enrollments, dens, activities, attendances };

  it('年度内の活動を日付順に並べ、退団者も含めた所属者を組の順に出す', () => {
    const r = buildAttendanceReport(input);
    expect(r.activities.map((a) => a.id)).toEqual(['a1', 'a2', 'a3']);
    expect(r.rows.map((x) => x.scout.id)).toEqual(['s1', 's3', 's2']);
    expect([...r.presentByActivity]).toEqual([['a1', 2], ['a2', 0], ['a3', 1]]);
  });

  it('出席率の分母は対象の活動の数（他の組だけの活動は数えない）。未入力は対象の活動だけ数える', () => {
    const r = buildAttendanceReport(input);
    const s1 = r.rows.find((x) => x.scout.id === 's1')!;
    expect(s1).toMatchObject({ present: 1, absentNotified: 1, absent: 0, unrecorded: 0, rate: 0.5 });
    expect(s1.targetIds.has('a3')).toBe(false);
    const s2 = r.rows.find((x) => x.scout.id === 's2')!;
    expect(s2).toMatchObject({ present: 2, unrecorded: 1 }); // a2 は論理削除されたので未入力
    expect(s2.rate).toBeCloseTo(2 / 3);
  });

  it('期間と組で絞り込む（組で絞ると、その組の活動と隊全体の活動だけ）', () => {
    const r = buildAttendanceReport({ ...input, from: '2026-05-01', to: null, denId: 'd2' });
    expect(r.activities.map((a) => a.id)).toEqual(['a2', 'a3']);
    expect(r.rows.map((x) => x.scout.id)).toEqual(['s2']);
    const r2 = buildAttendanceReport({ ...input, from: null, to: null, denId: 'd1' });
    expect(r2.activities.map((a) => a.id)).toEqual(['a1', 'a2']);
  });

  it('formatRate', () => {
    expect(formatRate(2 / 3)).toBe('67%');
    expect(formatRate(null)).toBe('―');
  });
});

const item = (id: string, parent: string | null, extra: Partial<CurriculumItem> = {}): CurriculumItem => ({
  id, book_type: 'cubbook', parent_id: parent, level: parent ? 2 : 1, code: id, name: `名${id}`, sort_order: 0,
  required_count: null, valid_from: null, valid_to: null, server_updated_at: '', updated_by: null, deleted_at: null, ...extra,
});
const items = [
  item('U', null),
  item('U1', 'U'),
  item('U2', 'U'),
  item('U3', 'U', { valid_to: '2026-03-31' }), // 年度前に廃止
  item('U4', 'U', { valid_to: '2026-09-30' }), // 年度途中に廃止 → 出す
  item('C', null, { book_type: 'challenge', required_count: 1 }),
  item('C1', 'C', { book_type: 'challenge' }),
];
const comp = (scoutId: string, itemId: string, completed_on: string, extra: Partial<Completion> = {}): Completion => ({
  ...base, id: `${scoutId}-${itemId}`, scout_id: scoutId, item_id: itemId, completed_on, note: null, ...extra,
});
const award = (scoutId: string, itemId: string, extra: Partial<Award> = {}): Award => ({
  ...base, id: `aw-${scoutId}-${itemId}`, scout_id: scoutId, item_id: itemId, completed_on: null, awarded_on: null, note: null, ...extra,
});
const completions = [
  comp('s1', 'U1', '2025-12-01'), // 前年度の完了も達成状況に含める
  comp('s1', 'U2', '2026-05-01', { updated_by: 'u1' }),
  comp('s1', 'U4', '2027-01-01'), // 期間の末日より後
  comp('s2', 'U1', '2026-06-01', { deleted_at: '2026-06-02T00:00:00Z' }),
  comp('s2', 'C1', '2026-07-01'),
];
const awards = [award('s1', 'U', { completed_on: '2026-05-01', awarded_on: '2026-06-01', updated_by: 'u1' }), award('s2', 'C', { awarded_on: '2026-08-01' })];
const curriculumInput = { ...yearRange, ...noFilter, items, scouts, enrollments, dens, completions, awards };

describe('buildCurriculumReport', () => {
  it('期間と重なる細目を列にし、期間の末日までの完了を数える', () => {
    const r = buildCurriculumReport({ ...curriculumInput, bookType: 'cubbook', to: '2026-12-31' });
    expect(r.columns.map((c) => c.leaf.item.id)).toEqual(['U1', 'U2', 'U4']);
    const s1 = r.rows.find((x) => x.scout.id === 's1')!;
    expect([...s1.completions.keys()]).toEqual(['U1', 'U2']);
    expect(s1).toMatchObject({ done: 2, total: 3 });
    expect(s1.rate).toBeCloseTo(2 / 3);
    expect(s1.roots.get('U')).toMatchObject({ done: 2, total: 3, award: { awarded_on: '2026-06-01' } });
    expect(r.rows.find((x) => x.scout.id === 's2')!.done).toBe(0); // 取り消し済み
    expect([...r.doneByLeaf]).toEqual([['U1', 1], ['U2', 1], ['U4', 0]]);
  });

  it('チャレンジ章：章ごとの進捗と修了記録', () => {
    const r = buildCurriculumReport({ ...curriculumInput, bookType: 'challenge' });
    const s2 = r.rows.find((x) => x.scout.id === 's2')!;
    expect(s2.roots.get('C')).toMatchObject({ done: 1, total: 1, award: { awarded_on: '2026-08-01' } });
  });
});

describe('Excel 出力', () => {
  const members = [{ id: 'm1', troop_id: T, user_id: 'u1', display_name: '隊長', role: 'admin', active: true } as Member];
  const wbInput = {
    troopName: 'テスト隊',
    fiscalYear: 2026,
    from: '2026-04-01',
    to: '2027-03-31',
    denName: null,
    exportedAt: new Date('2026-12-05T03:00:00Z'),
    lastSyncedAt: '2026-12-05T02:00:00Z',
    pending: 2,
    attendance: buildAttendanceReport({
      ...yearRange, ...noFilter, scouts, enrollments, dens,
      activities: [act('a1', '2026-04-12'), act('a3', '2026-06-01', 'd2')],
      attendances: [att('a1', 's1', 'present')],
    }),
    cubbook: buildCurriculumReport({ ...curriculumInput, bookType: 'cubbook' }),
    challenge: buildCurriculumReport({ ...curriculumInput, bookType: 'challenge' }),
    members,
  };

  it('シートの中身（記号・対象外・合計・明細）', () => {
    const sheets = buildWorkbook(wbInput);
    expect(sheets.map((s) => s.name)).toEqual(['条件', '出欠表', 'カブブック進捗', 'チャレンジ章', '履修明細']);
    expect(sheets[0].rows.flat()).toEqual(expect.arrayContaining([expect.stringContaining('未送信の変更が 2 件')]));

    const att = sheets[1].rows;
    expect(att[0]).toEqual(['組', '氏名', 'ふりがな', '4/12', '6/1', '出席', '欠席（連絡あり）', '欠席（連絡なし）', '未入力', '出席率']);
    expect(att[2]).toEqual(['1組', '氏名s1', 'あ', '○', '－', 1, 0, 0, 0, '100%']);
    expect(att[3].slice(3, 5)).toEqual(['', '－']); // s3：未入力と対象外

    const cub = sheets[2].rows;
    expect(cub[1].slice(3, 6)).toEqual(['進捗', '修了日', '授与日']);
    expect(cub[2].slice(3, 8)).toEqual(['3/3', { date: '2026-05-01' }, { date: '2026-06-01' }, '3/3', '100%']);

    const detail = sheets[4].rows;
    expect(detail.slice(1).map((r) => [r[0], r[1], r[3], r[8]])).toEqual([
      [{ date: '2026-05-01' }, '細目の完了', '氏名s1', '隊長'],
      [{ date: '2026-05-01' }, '修了', '氏名s1', '隊長'],
      [{ date: '2026-06-01' }, '授与', '氏名s1', '隊長'],
      [{ date: '2026-07-01' }, '細目の完了', '氏名s2', '（未送信）'],
      [{ date: '2026-08-01' }, '授与', '氏名s2', '（未送信）'],
      [{ date: '2027-01-01' }, '細目の完了', '氏名s1', '（未送信）'],
    ]);
  });

  // 初回は exceljs の変換に時間がかかることがある
  it('ExcelJS で xlsx にでき、読み戻すと日付が日付型で入っている', { timeout: 120_000 }, async () => {
    const sheets = buildWorkbook(wbInput);
    const buf = await createXlsx(sheets);
    const { default: ExcelJS } = await import('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['条件', '出欠表', 'カブブック進捗', 'チャレンジ章', '履修明細']);
    const cell = wb.getWorksheet('カブブック進捗')!.getRow(3).getCell(5);
    expect(cell.value).toEqual(new Date('2026-05-01T00:00:00Z'));
    expect(wb.getWorksheet('出欠表')!.views[0]).toMatchObject({ state: 'frozen', xSplit: 3, ySplit: 2 });
  });

  it('ファイル名', () => {
    expect(workbookFileName({ fiscalYear: 2026, denName: '1組', exportedAt: new Date(2026, 11, 5) })).toBe('カブ隊_2026年度_1組_20261205.xlsx');
  });
});
