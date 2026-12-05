/**
 * 出欠登録の名簿と集計（純粋関数）。
 * 画面表示と、出欠照会・Excel出力で共有する（CLAUDE.md 方針7）。
 */
import type { Activity, Attendance, Den, Enrollment, Scout } from '../../db/db';
import type { Rank } from '../curriculum/tree';
import { compareByGradeKana, countMissingBirthDate, isCurrentlyOnRoster, isOnRoster, scoutRank } from '../scouts/eligibility';

export type AttendanceStatus = Attendance['status'];

export const ATTENDANCE_STATUSES: readonly AttendanceStatus[] = ['present', 'absent', 'excused', 'late', 'early_leave'];

export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  present: '出席',
  absent: '欠席',
  excused: '公休',
  late: '遅刻',
  early_leave: '早退',
};

/** 出席に数える状態（遅刻・早退も出席） */
export const ATTENDED_STATUSES: ReadonlySet<AttendanceStatus> = new Set(['present', 'late', 'early_leave']);

/** 古い版の値（absent_notified など）が端末に残っていても扱えるようにする。知らない値は欠席とみなす */
export function normalizeStatus(status: string | null | undefined): AttendanceStatus | null {
  if (status == null) return null;
  return (ATTENDANCE_STATUSES as readonly string[]).includes(status) ? (status as AttendanceStatus) : 'absent';
}

export type RosterRow = {
  scout: Scout;
  den: Den | null;
  /** 有効な出欠（論理削除されたものは含めない） */
  attendance: Attendance | null;
  status: AttendanceStatus | null;
};

export type RosterGroup = { den: Den | null; rows: RosterRow[] };

export type AttendanceCounts = Record<AttendanceStatus | 'none', number> & { total: number };

export type Roster = {
  groups: RosterGroup[];
  rows: RosterRow[];
  counts: AttendanceCounts;
  /** 在籍中なのに生年月日が未入力で、名簿に出せない人数 */
  missingBirthDate: number;
};

export type RosterInput = {
  activity: Pick<Activity, 'id' | 'held_on'>;
  /** 活動日の年度（学年の計算に使う） */
  fiscalYear: number;
  scouts: Scout[];
  enrollments: Enrollment[];
  dens: Den[];
  attendances: Attendance[];
};

const alive = <T extends { deleted_at: string | null }>(r: T) => r.deleted_at === null;
const byKana = (a: Scout, b: Scout) => a.name_kana.localeCompare(b.name_kana, 'ja') || a.id.localeCompare(b.id);

const byDenOrder = (a: { den: Den | null }, b: { den: Den | null }) => {
  if (!a.den) return 1;
  if (!b.den) return -1;
  return a.den.sort_order - b.den.sort_order || a.den.name.localeCompare(b.den.name, 'ja');
};

/** その年度の、スカウトごとの組（年度所属の den_id。論理削除された組は未設定扱い） */
function densByScout(fiscalYear: number, enrollments: Enrollment[], dens: Den[]): Map<string, Den | null> {
  const densById = new Map(dens.filter((d) => alive(d) && d.fiscal_year === fiscalYear).map((d) => [d.id, d]));
  return new Map(
    enrollments
      .filter((e) => alive(e) && e.fiscal_year === fiscalYear)
      .map((e) => [e.scout_id, (e.den_id && densById.get(e.den_id)) || null]),
  );
}

/**
 * 活動の名簿を作る（docs/screens.md「名簿に入るスカウト」）。
 * - 活動日に名簿に入る人（その年度に小3〜小5、活動日に在籍。活動日より後に休隊・退団した人も出す）
 * - この活動に出欠が記録済みのスカウトは必ず含める（年齢や状態が変わっても記録が消えないように）
 * - 組ごとに、くま → しか → うさぎ、同じ年次はふりがな順
 */
export function buildRoster(input: RosterInput): Roster {
  const scouts = input.scouts.filter(alive);
  const scoutsById = new Map(scouts.map((s) => [s.id, s]));
  const denByScout = densByScout(input.fiscalYear, input.enrollments, input.dens);
  const attendanceByScout = new Map(
    input.attendances.filter((a) => alive(a) && a.activity_id === input.activity.id).map((a) => [a.scout_id, a]),
  );

  const heldOn = input.activity.held_on;
  const ids = new Set<string>();
  for (const s of scouts) if (isOnRoster(s, input.fiscalYear, heldOn, heldOn)) ids.add(s.id);
  for (const scoutId of attendanceByScout.keys()) ids.add(scoutId);

  const rows: RosterRow[] = [];
  for (const id of ids) {
    const scout = scoutsById.get(id);
    if (!scout) continue;
    const attendance = attendanceByScout.get(id) ?? null;
    rows.push({ scout, den: denByScout.get(id) ?? null, attendance, status: normalizeStatus(attendance?.status) });
  }
  const order = compareByGradeKana(input.fiscalYear);
  rows.sort((a, b) => order(a.scout, b.scout));

  const groupMap = new Map<string, RosterGroup>();
  for (const row of rows) {
    const key = row.den?.id ?? '';
    let g = groupMap.get(key);
    if (!g) groupMap.set(key, (g = { den: row.den, rows: [] }));
    g.rows.push(row);
  }
  const groups = [...groupMap.values()].sort(byDenOrder);

  return { groups, rows, counts: countStatuses(rows), missingBirthDate: countMissingBirthDate(scouts) };
}

export function countStatuses(rows: Pick<RosterRow, 'status'>[]): AttendanceCounts {
  const counts: AttendanceCounts = { present: 0, absent: 0, excused: 0, late: 0, early_leave: 0, none: 0, total: rows.length };
  for (const r of rows) counts[r.status ?? 'none']++;
  return counts;
}

export type ScoutGroup = { den: Den | null; scouts: Scout[] };

/**
 * 年度の組ごとのスカウト一覧（ブックの記録・照会・Excel で使う）。
 * - period を渡さなければ今の名簿（在籍中で、その年度に小3〜小5）
 * - period（年度の初日〜末日など）を渡せば、その期間に名簿に入る人（途中で休隊・退団した人も含む。照会用）
 * 組は sort_order 順、組の中はふりがな順（order = 'gradeKana' なら、くま → しか → うさぎ、同じ年次はふりがな順）。
 * 組未設定は最後。rankByScout はその年度の年次（生年月日から計算）。
 */
export function buildScoutGroups(input: {
  fiscalYear: number;
  scouts: Scout[];
  enrollments: Enrollment[];
  dens: Den[];
  period?: [string, string];
  order?: 'kana' | 'gradeKana';
}): { groups: ScoutGroup[]; rankByScout: Map<string, Rank>; missingBirthDate: number } {
  const denByScout = densByScout(input.fiscalYear, input.enrollments, input.dens);
  const { period } = input;
  const candidates = input.scouts.filter((s) =>
    period ? isOnRoster(s, input.fiscalYear, period[0], period[1]) : isCurrentlyOnRoster(s, input.fiscalYear),
  );

  const groupMap = new Map<string, ScoutGroup>();
  const rankByScout = new Map<string, Rank>();
  for (const scout of candidates) {
    const den = denByScout.get(scout.id) ?? null;
    const key = den?.id ?? '';
    let g = groupMap.get(key);
    if (!g) groupMap.set(key, (g = { den, scouts: [] }));
    g.scouts.push(scout);
    const rank = scoutRank(scout, input.fiscalYear);
    if (rank) rankByScout.set(scout.id, rank);
  }
  const groups = [...groupMap.values()].sort(byDenOrder);
  for (const g of groups) {
    g.scouts.sort(input.order === 'gradeKana' ? compareByGradeKana(input.fiscalYear) : byKana);
  }
  return { groups, rankByScout, missingBirthDate: countMissingBirthDate(input.scouts) };
}
