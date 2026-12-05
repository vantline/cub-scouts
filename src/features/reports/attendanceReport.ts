/**
 * 出欠照会の集計（純粋関数）。画面のマトリクスと Excel の「出欠表」で共有する（CLAUDE.md 方針7）。
 */
import type { Activity, Attendance, Den, Enrollment, Scout } from '../../db/db';
import { ATTENDANCE_STATUSES, ATTENDED_STATUSES, normalizeStatus, type AttendanceStatus } from '../attendance/roster';
import { clampPeriod, reportScouts, type ReportFilter } from './scope';

export type AttendanceReportRow = {
  scout: Scout;
  den: Den | null;
  /** 活動 id → 出欠（未入力は null） */
  cells: Map<string, AttendanceStatus | null>;
  /** 状態ごとの数 */
  counts: Record<AttendanceStatus, number>;
  /** 出席に数える数（出席・遅刻・早退） */
  attended: number;
  /** 未入力の数 */
  unrecorded: number;
  /** 出席率の分母（活動の数 − 公休） */
  denominator: number;
  /** 出席率 = (出席・遅刻・早退) ÷ (活動の数 − 公休)。分母が0なら null */
  rate: number | null;
};

export type AttendanceReport = {
  activities: Activity[];
  rows: AttendanceReportRow[];
  /** 活動 id → 出席人数（出席・遅刻・早退。表示している行のうち） */
  attendedByActivity: Map<string, number>;
  /** 在籍中なのに生年月日が未入力で、表に出せない人数 */
  missingBirthDate: number;
};

export type AttendanceReportInput = ReportFilter & {
  /** 年度の初日・末日（fiscalYearRange で求める） */
  yearStart: string;
  yearEnd: string;
  scouts: Scout[];
  enrollments: Enrollment[];
  dens: Den[];
  activities: Activity[];
  attendances: Attendance[];
};

/**
 * スカウト × 活動日 のマトリクス。
 * - 行：reportScouts（その年度に名簿に入る人。組で絞り込める）
 * - 列：年度内（さらに期間内）の活動を日付順。活動はすべて隊の全員が対象
 * - 出席率：遅刻・早退も出席に数える。公休はその活動を分母から除く。未入力は出席に数えない（分母には入る）
 */
export function buildAttendanceReport(input: AttendanceReportInput): AttendanceReport {
  const [from, to] = clampPeriod(input.yearStart, input.yearEnd, input.from, input.to);
  const activities = input.activities
    .filter((a) => a.deleted_at === null && a.held_on >= from && a.held_on <= to)
    .sort((a, b) => a.held_on.localeCompare(b.held_on) || a.title.localeCompare(b.title, 'ja') || a.id.localeCompare(b.id));
  const activityIds = new Set(activities.map((a) => a.id));

  const statusOf = new Map<string, AttendanceStatus>();
  for (const at of input.attendances) {
    const status = normalizeStatus(at.status);
    if (at.deleted_at === null && activityIds.has(at.activity_id) && status) statusOf.set(`${at.activity_id}:${at.scout_id}`, status);
  }

  const { rows: scouts, missingBirthDate } = reportScouts(input, { ...input, yearRange: [input.yearStart, input.yearEnd] });
  const attendedByActivity = new Map(activities.map((a) => [a.id, 0]));
  const rows = scouts.map(({ scout, den }): AttendanceReportRow => {
    const cells = new Map<string, AttendanceStatus | null>();
    const counts = Object.fromEntries(ATTENDANCE_STATUSES.map((s) => [s, 0])) as Record<AttendanceStatus, number>;
    let unrecorded = 0;
    for (const a of activities) {
      const status = statusOf.get(`${a.id}:${scout.id}`) ?? null;
      cells.set(a.id, status);
      if (status === null) {
        unrecorded++;
        continue;
      }
      counts[status]++;
      if (ATTENDED_STATUSES.has(status)) attendedByActivity.set(a.id, (attendedByActivity.get(a.id) ?? 0) + 1);
    }
    const attended = counts.present + counts.late + counts.early_leave;
    const denominator = activities.length - counts.excused;
    return { scout, den, cells, counts, attended, unrecorded, denominator, rate: denominator === 0 ? null : attended / denominator };
  });
  return { activities, rows, attendedByActivity, missingBirthDate };
}

/** 割合の表示（'83%'、分母が0なら '―'） */
export function formatRate(rate: number | null): string {
  return rate === null ? '―' : `${Math.round(rate * 100)}%`;
}

/** マトリクスのセルに出す短い記号 */
export const ATTENDANCE_MARKS: Record<AttendanceStatus, string> = {
  present: '○',
  absent: '×',
  excused: '公',
  late: '遅',
  early_leave: '早',
};
