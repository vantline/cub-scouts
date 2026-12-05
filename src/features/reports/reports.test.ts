import { describe, expect, it } from 'vitest';
import type { Activity, Attendance, Award, Commendation, CurriculumItem, Completion, Den, Enrollment, Member, Scout } from '../../db/db';
import { buildAttendanceReport, formatRate } from './attendanceReport';
import { buildCurriculumReport } from './curriculumReport';
import { buildCommendationReport } from './commendationReport';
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
const enr = (scoutId: string, denId: string | null, fiscal_year = 2026, rank: Enrollment['rank'] = null): Enrollment => ({
  ...base, id: `e-${scoutId}-${fiscal_year}`, fiscal_year, scout_id: scoutId, den_id: denId, grade: null, rank,
  role_term1: null, role_term2: null, role_term3: null,
});
const act = (id: string, held_on: string, extra: Partial<Activity> = {}): Activity => ({
  ...base, id, held_on, kind: 'troop_meeting', title: `活動${id}`, place: null, target_den_id: null, note: null, ...extra,
});
const att = (activityId: string, scoutId: string, status: Attendance['status'], extra: Partial<Attendance> = {}): Attendance => ({
  ...base, id: `${activityId}-${scoutId}`, activity_id: activityId, scout_id: scoutId, status, note: null, ...extra,
});

const dens = [den('d1', 1), den('d2', 2)];
// 2026年度：2017-04-02〜2018-04-01 生まれ = 小3（うさぎ）、2015年度生まれ = 小5（くま）
const scouts = [
  scout('s1', 'あ', { birth_date: '2017-06-01' }),
  scout('s2', 'い', { birth_date: '2015-10-10' }),
  scout('s3', 'う', { birth_date: '2018-04-01', status: 'left', left_on: '2026-07-01' }), // 年度途中で退団
  scout('s4', 'え', { birth_date: '2014-05-05' }), // 2026年度は小6 → 出さない
  scout('s5', 'お', { status: 'left', left_on: '2026-03-31', birth_date: '2017-05-05' }), // 前年度に退団 → 出さない
];
const enrollments = [
  enr('s1', 'd1', 2026, 'usagi'),
  enr('s2', 'd2', 2026, 'kuma'),
  enr('s3', 'd1', 2026, 'usagi'),
  enr('s4', 'd1', 2025, 'usagi'),
];
const yearRange = { fiscalYear: 2026, yearStart: '2026-04-01', yearEnd: '2027-03-31' };
const noFilter = { from: null, to: null, denId: null };

describe('buildAttendanceReport', () => {
  const activities = [
    act('a2', '2026-05-10'),
    act('a1', '2026-04-12'),
    act('a3', '2026-06-01', { kind: 'den_meeting', target_den_id: 'd2' }), // 古い版の「対象」は無視して全員を対象にする
    act('old', '2026-03-29'), // 前年度
    act('del', '2026-05-20', { deleted_at: '2026-05-21T00:00:00Z' }),
  ];
  const attendances = [
    att('a1', 's1', 'present'),
    att('a2', 's1', 'excused'),
    att('a3', 's1', 'late'),
    att('a1', 's2', 'early_leave'),
    att('a3', 's2', 'absent'),
    att('a1', 's3', 'absent'),
    att('a2', 's2', 'present', { deleted_at: '2026-05-11T00:00:00Z' }),
  ];
  const input = { ...yearRange, ...noFilter, scouts, enrollments, dens, activities, attendances };

  it('年度内の活動を日付順に並べ、退団者も含めた所属者を組の順に出す', () => {
    const r = buildAttendanceReport(input);
    expect(r.activities.map((a) => a.id)).toEqual(['a1', 'a2', 'a3']);
    expect(r.rows.map((x) => x.scout.id)).toEqual(['s1', 's3', 's2']);
    // 遅刻・早退・公休も出席人数に数える
    expect([...r.attendedByActivity]).toEqual([['a1', 2], ['a2', 1], ['a3', 1]]);
    // 活動ごとの出席率 = 出席人数 ÷ 対象の人数（未入力も分母に入る）
    expect([...r.rateByActivity].map(([id, v]) => [id, v === null ? null : Math.round(v * 100)])).toEqual([['a1', 67], ['a2', 33], ['a3', 33]]);
  });

  it('出席率 =（出席・遅刻・早退・公休）÷（対象だった活動の数）。未入力は分母に入る', () => {
    const r = buildAttendanceReport(input);
    const s1 = r.rows.find((x) => x.scout.id === 's1')!;
    expect(s1).toMatchObject({ attended: 3, unrecorded: 0, denominator: 3, rate: 1 });
    expect(s1.counts).toEqual({ present: 1, absent: 0, excused: 1, late: 1, early_leave: 0 });
    const s2 = r.rows.find((x) => x.scout.id === 's2')!;
    expect(s2).toMatchObject({ attended: 1, unrecorded: 1, denominator: 3 }); // a2 は論理削除されたので未入力
    expect(s2.rate).toBeCloseTo(1 / 3);
  });

  it('入隊前・退団後の活動は、出欠がなければ対象外にして分母から除く', () => {
    const r = buildAttendanceReport({
      ...input,
      scouts: [
        scout('j', 'か', { birth_date: '2017-06-01', joined_on: '2026-05-10' }), // a1 の後に入隊
        scout('l', 'き', { birth_date: '2017-06-01', status: 'left', left_on: '2026-05-10' }), // a3 の前に退団
      ],
      attendances: [att('a2', 'j', 'present'), att('a1', 'l', 'present'), att('a3', 'l', 'absent')],
    });
    const j = r.rows.find((x) => x.scout.id === 'j')!;
    expect([...j.cells]).toEqual([['a1', 'outside'], ['a2', 'present'], ['a3', null]]);
    expect(j).toMatchObject({ attended: 1, unrecorded: 1, denominator: 2 });
    // 退団後でも出欠が入っていれば、その記録を数える
    const l = r.rows.find((x) => x.scout.id === 'l')!;
    expect([...l.cells]).toEqual([['a1', 'present'], ['a2', 'outside'], ['a3', 'absent']]);
    expect(l).toMatchObject({ attended: 1, unrecorded: 0, denominator: 2 });
  });

  it('公休は出席に数える', () => {
    const r = buildAttendanceReport({ ...input, activities: [act('a1', '2026-04-12')], attendances: [att('a1', 's1', 'excused')] });
    expect(r.rows.find((x) => x.scout.id === 's1')!).toMatchObject({ attended: 1, denominator: 1, rate: 1 });
  });

  it('対象の活動がなければ出席率は出さない', () => {
    const r = buildAttendanceReport({ ...input, activities: [], attendances: [] });
    expect(r.rows.find((x) => x.scout.id === 's1')!.rate).toBeNull();
  });

  it('古い版の出欠（absent_notified）は欠席として数える', () => {
    const r = buildAttendanceReport({
      ...input,
      activities: [act('a1', '2026-04-12')],
      attendances: [att('a1', 's1', 'absent_notified' as Attendance['status'])],
    });
    expect(r.rows.find((x) => x.scout.id === 's1')!.counts.absent).toBe(1);
  });

  it('期間と組で絞り込む（活動は組で絞り込まない）', () => {
    const r = buildAttendanceReport({ ...input, from: '2026-05-01', to: null, denId: 'd2' });
    expect(r.activities.map((a) => a.id)).toEqual(['a2', 'a3']);
    expect(r.rows.map((x) => x.scout.id)).toEqual(['s2']);
  });

  it('formatRate', () => {
    expect(formatRate(2 / 3)).toBe('67%');
    expect(formatRate(null)).toBe('―');
  });
});

const item = (code: string, parent: string | null, level: number, extra: Partial<CurriculumItem> = {}): CurriculumItem => ({
  id: `${extra.book_type ?? 'cubbook'}:${code}`,
  book_type: 'cubbook',
  parent_id: parent && `${extra.book_type ?? 'cubbook'}:${parent}`,
  level,
  code,
  name: `名${code}`,
  sort_order: 0,
  required_count: null,
  valid_from: null,
  valid_to: null,
  server_updated_at: '',
  updated_by: null,
  deleted_at: null,
  ...extra,
});
const ch = { book_type: 'challenge' as const };
const items = [
  item('U', null, 1),
  item('U-1', 'U', 2),
  item('U-1-1', 'U-1', 3),
  item('U-1-1-1', 'U-1-1', 4),
  item('U-1-1-2', 'U-1-1', 4),
  item('U-1-1-3', 'U-1-1', 4, { valid_to: '2026-03-31' }), // 年度前に廃止
  item('U-1-2', 'U-1', 3),
  item('U-1-2-1', 'U-1-2', 4, { valid_to: '2026-09-30' }), // 年度途中に廃止 → 出す
  item('K', null, 1),
  item('K-1', 'K', 2),
  item('K-1-1', 'K-1', 3),
  item('K-1-1-1', 'K-1-1', 4),
  item('1', null, 1, ch),
  item('1-1', '1', 2, ch),
  item('1-1-1', '1-1', 3, ch),
  item('1-2', '1', 2, ch),
];
const id = (code: string, book = 'cubbook') => `${book}:${code}`;
const comp = (scoutId: string, itemId: string, completed_on: string, extra: Partial<Completion> = {}): Completion => ({
  ...base, id: `${scoutId}-${itemId}`, scout_id: scoutId, item_id: itemId, completed_on, note: null, ...extra,
});
const award = (scoutId: string, itemId: string, extra: Partial<Award> = {}): Award => ({
  ...base, id: `aw-${scoutId}-${itemId}`, scout_id: scoutId, item_id: itemId, completed_on: null, awarded_on: null, note: null, ...extra,
});
const completions = [
  comp('s1', id('U-1-1-1'), '2025-12-01'), // 前年度の完了も達成状況に含める
  comp('s1', id('U-1-1-2'), '2026-05-01', { updated_by: 'u1' }),
  comp('s1', id('U-1-2-1'), '2027-01-01'), // 期間の末日より後
  comp('s1', id('K-1-1-1'), '2026-05-01'), // 別の年次の細目は数えない
  comp('s2', id('K-1-1-1'), '2026-06-01', { deleted_at: '2026-06-02T00:00:00Z' }),
  comp('s2', id('1-2', 'challenge'), '2026-07-01'),
];
const awards = [award('s1', id('U'), { completed_on: '2026-05-01', awarded_on: '2026-06-01', updated_by: 'u1' })];
const curriculumInput = { ...yearRange, ...noFilter, items, scouts, enrollments, dens, completions, awards };

describe('buildCurriculumReport', () => {
  it('カブブック：年次ごとの表（くま→うさぎ）。列はその年次の細目、期間の末日までの完了を数える', () => {
    const r = buildCurriculumReport({ ...curriculumInput, bookType: 'cubbook', to: '2026-12-31' });
    expect(r.sections.map((s) => [s.title, s.rows.map((x) => x.scout.id)])).toEqual([
      ['くま', ['s2']],
      ['うさぎ', ['s1', 's3']],
    ]);
    const usagi = r.sections[1];
    expect(usagi.columns.map((c) => [c.group.item.code, c.unit.item.code])).toEqual([
      ['U-1-1', 'U-1-1-1'],
      ['U-1-1', 'U-1-1-2'],
      ['U-1-2', 'U-1-2-1'],
    ]);
    const s1 = usagi.rows[0];
    expect([...s1.completions.keys()]).toEqual([id('U-1-1-1'), id('U-1-1-2')]);
    expect(s1).toMatchObject({ done: 2, total: 3, award: { awarded_on: '2026-06-01' } });
    expect(r.sections[0].rows[0].done).toBe(0); // 取り消し済み
    expect([...usagi.doneByUnit.values()]).toEqual([1, 1, 0]);
  });

  it('年次は年度所属ではなく生年月日から決める。生年月日が未入力の在籍者は出さずに数える', () => {
    const r = buildCurriculumReport({
      ...curriculumInput,
      bookType: 'cubbook',
      scouts: [...scouts, scout('s6', 'か')],
      enrollments: [enr('s1', 'd1', 2026, 'kuma'), ...enrollments.slice(1)],
    });
    expect(r.sections.map((s) => [s.title, s.rank, s.columns.length, s.rows.map((x) => x.scout.id)])).toEqual([
      ['くま', 'kuma', 1, ['s2']],
      ['うさぎ', 'usagi', 3, ['s1', 's3']],
    ]);
    expect(r.missingBirthDate).toBe(1);
  });

  it('チャレンジ章：全員の表。列は課目（分類で見出しをまとめる）', () => {
    const r = buildCurriculumReport({ ...curriculumInput, bookType: 'challenge' });
    expect(r.sections).toHaveLength(1);
    const sec = r.sections[0];
    expect(sec.columns.map((c) => [c.group.item.code, c.unit.item.code])).toEqual([
      ['1', '1-1'],
      ['1', '1-2'],
    ]);
    const s2 = sec.rows.find((x) => x.scout.id === 's2')!;
    expect(s2).toMatchObject({ done: 1, total: 2, award: null });
  });
});

const commendation = (id: string, activityId: string, kind: Commendation['kind'], title: string, target: string): Commendation => ({
  ...base, id, activity_id: activityId, kind, title, note: null,
  scout_id: kind === 'individual' ? target : null, den_id: kind === 'den' ? target : null,
});
const commendationInput = {
  ...yearRange, ...noFilter, startMonth: 4, scouts, enrollments, dens,
  activities: [act('a1', '2026-04-12'), act('a3', '2026-06-01'), act('old', '2026-03-29')],
  attendances: [att('a1', 's1', 'present'), att('a1', 's3', 'late'), att('a1', 's2', 'present'), att('a3', 's2', 'present')],
  commendations: [
    commendation('c1', 'a1', 'den', '元気賞', 'd1'),
    commendation('c2', 'a3', 'individual', 'がんばった賞', 's2'),
    commendation('c3', 'old', 'individual', '前年度の賞', 's1'),
  ],
};

describe('buildCommendationReport', () => {
  it('スカウト別（0回の人も出す）・組別（組賞の数だけ）・明細', () => {
    const r = buildCommendationReport(commendationInput);
    expect(r.scoutRows.map((x) => [x.scout.id, x.counts.individual, x.counts.den, x.counts.total])).toEqual([
      ['s1', 0, 1, 1],
      ['s3', 0, 1, 1],
      ['s2', 1, 0, 1],
    ]);
    expect(r.denRows.map((x) => [x.den.id, x.count])).toEqual([['d1', 1], ['d2', 0]]);
    expect(r.entries.map((e) => [e.commendation.id, e.recipients])).toEqual([['c1', ['s1', 's3']], ['c2', ['s2']]]);
  });

  it('組で絞り込むと、その組の組賞と組のスカウトの個人賞だけ', () => {
    const r = buildCommendationReport({ ...commendationInput, denId: 'd2' });
    expect(r.scoutRows.map((x) => x.scout.id)).toEqual(['s2']);
    expect(r.denRows.map((x) => x.den.id)).toEqual(['d2']);
    expect(r.entries.map((e) => e.commendation.id)).toEqual(['c2']);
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
      activities: [act('a1', '2026-04-12'), act('a3', '2026-06-01')],
      attendances: [att('a1', 's1', 'present'), att('a3', 's1', 'late')],
    }),
    cubbook: buildCurriculumReport({ ...curriculumInput, bookType: 'cubbook' }),
    challenge: buildCurriculumReport({ ...curriculumInput, bookType: 'challenge' }),
    commendation: buildCommendationReport(commendationInput),
    members,
    scouts,
  };
  const SHEETS = ['条件', '出欠表', 'カブブック（くま）', 'カブブック（うさぎ）', 'チャレンジ章', '履修明細', '表彰', '表彰明細'];

  it('シートの中身（記号・合計・明細）', () => {
    const sheets = buildWorkbook(wbInput);
    expect(sheets.map((s) => s.name)).toEqual(SHEETS);
    expect(sheets[0].rows.flat()).toEqual(expect.arrayContaining([expect.stringContaining('未送信の変更が 2 件')]));

    const att = sheets[1].rows;
    expect(att[0]).toEqual(['組', '氏名', 'ふりがな', '4/12', '6/1', '出席', '欠席', '遅刻', '早退', '公休', '未入力', '出席率']);
    expect(att[2]).toEqual(['1組', '氏名s1', 'あ', '○', '遅', 1, 0, 1, 0, 0, 0, '100%']);
    const footer = att.findIndex((row) => row[1] === '出席人数');
    expect(att[footer + 1].slice(0, 3)).toEqual(['', '出席率', '']);
    expect(att[3].slice(3, 5)).toEqual(['', '']); // s3：未入力

    const usagi = sheets[3].rows;
    expect(usagi[0].slice(3, 8)).toEqual(['課程の修了日', '授与日', '進捗', '達成率', '1 名U-1-1']);
    expect(usagi[1][7]).toBe('1 名U-1-1-1');
    expect(usagi[2].slice(3, 8)).toEqual([{ date: '2026-05-01' }, { date: '2026-06-01' }, '3/3', '100%', { date: '2025-12-01' }]);

    const challenge = sheets[4].rows;
    expect(challenge[0]).toEqual(['組', '氏名', 'ふりがな', '取得した章', '1 名1', '1 名1']);
    expect(challenge[1].slice(4)).toEqual(['1 名1-1', '2 名1-2']);

    const detail = sheets[5].rows;
    expect(detail.slice(1).map((r) => [r[0], r[1], r[3], r[5], r[8]])).toEqual([
      [{ date: '2026-05-01' }, '細目の完了', '氏名s1', '名U', '隊長'],
      [{ date: '2026-05-01' }, '課程の修了', '氏名s1', 'うさぎ', '隊長'],
      [{ date: '2026-06-01' }, '課程の授与', '氏名s1', 'うさぎ', '隊長'],
      [{ date: '2026-07-01' }, '章の取得', '氏名s2', '名1', '（未送信）'],
      [{ date: '2027-01-01' }, '細目の完了', '氏名s1', '名U', '（未送信）'],
    ]);

    const awards = sheets[6].rows;
    expect(awards[0]).toEqual(['組', '氏名', 'ふりがな', '個人賞', '組賞', '合計', '受けた賞']);
    expect(awards[1]).toEqual(['1組', '氏名s1', 'あ', 0, 1, 1, '元気賞']);
    expect(awards.slice(5)).toEqual([['組', '組賞', '受けた賞'], ['1組', 1, '元気賞'], ['2組', 0, '']]);
    expect(sheets[7].rows.slice(1).map((r) => [r[0], r[2], r[3], r[4], r[5], r[6]])).toEqual([
      [{ date: '2026-04-12' }, '組賞', '元気賞', '1組', '氏名s1・氏名s3', 2],
      [{ date: '2026-06-01' }, '個人賞', 'がんばった賞', '', '氏名s2', 1],
    ]);
  });

  // 初回は exceljs の変換に時間がかかることがある
  it('ExcelJS で xlsx にでき、読み戻すと日付が日付型で入っている', { timeout: 120_000 }, async () => {
    const sheets = buildWorkbook(wbInput);
    const buf = await createXlsx(sheets);
    const { default: ExcelJS } = await import('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    expect(wb.worksheets.map((w) => w.name)).toEqual(SHEETS);
    const cell = wb.getWorksheet('カブブック（うさぎ）')!.getRow(3).getCell(4);
    expect(cell.value).toEqual(new Date('2026-05-01T00:00:00Z'));
    expect(wb.getWorksheet('出欠表')!.views[0]).toMatchObject({ state: 'frozen', xSplit: 3, ySplit: 2 });
  });

  it('ファイル名', () => {
    expect(workbookFileName({ fiscalYear: 2026, denName: '1組', exportedAt: new Date(2026, 11, 5) })).toBe('カブ隊_2026年度_1組_20261205.xlsx');
  });
});
