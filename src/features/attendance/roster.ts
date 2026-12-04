/**
 * 出欠登録の名簿と集計（純粋関数）。
 * 画面表示と、出欠照会・Excel出力で共有する（CLAUDE.md 方針7）。
 */
import type { Activity, Attendance, Den, Enrollment, Scout } from '../../db/db';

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
  /** その年度の所属（enrollments）が1件もなく、在籍中の全員を表示している */
  usedFallback: boolean;
};

export type RosterInput = {
  activity: Pick<Activity, 'id'>;
  fiscalYear: number;
  scouts: Scout[];
  enrollments: Enrollment[];
  dens: Den[];
  attendances: Attendance[];
};

const alive = <T extends { deleted_at: string | null }>(r: T) => r.deleted_at === null;
const byKana = (a: RosterRow, b: RosterRow) =>
  a.scout.name_kana.localeCompare(b.scout.name_kana, 'ja') || a.scout.id.localeCompare(b.scout.id);

/**
 * 活動の名簿を作る。
 * - その年度の所属があれば、所属しているスカウト全員（活動の「対象」は廃止したので組では絞り込まない）
 *   ※ 過去の活動で後から退団したスカウトも表示するため、status では絞り込まない
 * - その年度の所属が1件もなければ、在籍中（status = active）の全員
 * - どちらの場合も、この活動に出欠が記録済みのスカウトは必ず含める（組の変更などで消えないように）
 */
export function buildRoster(input: RosterInput): Roster {
  const scoutsById = new Map(input.scouts.filter(alive).map((s) => [s.id, s]));
  const densById = new Map(input.dens.filter(alive).map((d) => [d.id, d]));
  const yearEnrollments = input.enrollments.filter((e) => alive(e) && e.fiscal_year === input.fiscalYear);
  const enrollmentByScout = new Map(yearEnrollments.map((e) => [e.scout_id, e]));
  const attendanceByScout = new Map(
    input.attendances.filter((a) => alive(a) && a.activity_id === input.activity.id).map((a) => [a.scout_id, a]),
  );

  const usedFallback = yearEnrollments.length === 0;
  const ids = new Set<string>();
  if (usedFallback) {
    for (const s of scoutsById.values()) if (s.status === 'active') ids.add(s.id);
  } else {
    for (const e of yearEnrollments) ids.add(e.scout_id);
  }
  for (const scoutId of attendanceByScout.keys()) ids.add(scoutId);

  const rows: RosterRow[] = [];
  for (const id of ids) {
    const scout = scoutsById.get(id);
    if (!scout) continue;
    const denId = enrollmentByScout.get(id)?.den_id ?? null;
    const attendance = attendanceByScout.get(id) ?? null;
    rows.push({ scout, den: (denId && densById.get(denId)) || null, attendance, status: normalizeStatus(attendance?.status) });
  }
  rows.sort(byKana);

  const groupMap = new Map<string, RosterGroup>();
  for (const row of rows) {
    const key = row.den?.id ?? '';
    let g = groupMap.get(key);
    if (!g) groupMap.set(key, (g = { den: row.den, rows: [] }));
    g.rows.push(row);
  }
  const groups = [...groupMap.values()].sort((a, b) => {
    if (!a.den) return 1;
    if (!b.den) return -1;
    return a.den.sort_order - b.den.sort_order || a.den.name.localeCompare(b.den.name, 'ja');
  });

  return { groups, rows, counts: countStatuses(rows), usedFallback };
}

export function countStatuses(rows: Pick<RosterRow, 'status'>[]): AttendanceCounts {
  const counts: AttendanceCounts = { present: 0, absent: 0, excused: 0, late: 0, early_leave: 0, none: 0, total: rows.length };
  for (const r of rows) counts[r.status ?? 'none']++;
  return counts;
}

export type ScoutGroup = { den: Den | null; scouts: Scout[] };

/**
 * 年度の組ごとのスカウト一覧（履修登録などで使う）。
 * - その年度の所属があれば、所属している在籍中のスカウトを組ごとに
 * - 所属が1件もなければ、在籍中の全員を「組未設定」として
 * 組は sort_order 順、組の中はふりがな順。組未設定は最後。rankByScout はその年度の年次（課程）。
 * includeLeft = true なら、所属があるスカウトは退団・上進済みでも含める（過去の年度の照会用）。
 */
export function buildScoutGroups(input: {
  fiscalYear: number;
  scouts: Scout[];
  enrollments: Enrollment[];
  dens: Den[];
  includeLeft?: boolean;
}): { groups: ScoutGroup[]; usedFallback: boolean; rankByScout: Map<string, Enrollment['rank']> } {
  const densById = new Map(input.dens.filter(alive).map((d) => [d.id, d]));
  const yearEnrollments = input.enrollments.filter((e) => alive(e) && e.fiscal_year === input.fiscalYear);
  const usedFallback = yearEnrollments.length === 0;
  const denByScout = new Map(yearEnrollments.map((e) => [e.scout_id, densById.get(e.den_id ?? '') ?? null]));
  const candidates = input.scouts.filter(
    (s) => alive(s) && (s.status === 'active' || (input.includeLeft && !usedFallback && denByScout.has(s.id))),
  );

  const groupMap = new Map<string, ScoutGroup>();
  for (const scout of candidates) {
    if (!usedFallback && !denByScout.has(scout.id)) continue;
    const den = denByScout.get(scout.id) ?? null;
    const key = den?.id ?? '';
    let g = groupMap.get(key);
    if (!g) groupMap.set(key, (g = { den, scouts: [] }));
    g.scouts.push(scout);
  }
  const groups = [...groupMap.values()].sort((a, b) => {
    if (!a.den) return 1;
    if (!b.den) return -1;
    return a.den.sort_order - b.den.sort_order || a.den.name.localeCompare(b.den.name, 'ja');
  });
  for (const g of groups) {
    g.scouts.sort((a, b) => a.name_kana.localeCompare(b.name_kana, 'ja') || a.id.localeCompare(b.id));
  }
  const rankByScout = new Map(yearEnrollments.map((e) => [e.scout_id, e.rank]));
  return { groups, usedFallback, rankByScout };
}
