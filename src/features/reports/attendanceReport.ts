/**
 * 出欠照会の集計（純粋関数）。画面のマトリクスと Excel の「出欠表」で共有する（CLAUDE.md 方針7）。
 */
import type { Activity, Attendance, Den, Enrollment, Scout } from '../../db/db';
import { ATTENDANCE_STATUSES, normalizeStatus, type AttendanceStatus } from '../attendance/roster';
import { isOnRoster } from '../scouts/eligibility';
import { clampPeriod, reportScouts, type ReportFilter } from './scope';

/** 入隊前・休隊／退団後で、その活動の対象でなかった（出欠も入っていない）セル */
export const OUTSIDE = 'outside' as const;
export type AttendanceCell = AttendanceStatus | null | typeof OUTSIDE;

/**
 * 照会・Excel の出席率で出席に数える状態（出席・遅刻・早退・公休）。
 * 公休は出席扱いにする。表彰の「出席した人」（roster.ts の ATTENDED_STATUSES）には公休を含めないので別に持つ
 */
export const REPORT_ATTENDED_STATUSES: ReadonlySet<AttendanceStatus> = new Set(['present', 'late', 'early_leave', 'excused']);

export type AttendanceReportRow = {
  scout: Scout;
  den: Den | null;
  /** 活動 id → 出欠（未入力は null、対象外は OUTSIDE） */
  cells: Map<string, AttendanceCell>;
  /** 状態ごとの数 */
  counts: Record<AttendanceStatus, number>;
  /** 出席に数える数（出席・遅刻・早退・公休） */
  attended: number;
  /** 未入力の数 */
  unrecorded: number;
  /** 出席率の分母（対象だった活動の数） */
  denominator: number;
  /** 出席率 = (出席・遅刻・早退・公休) ÷ (対象だった活動の数)。分母が0なら null */
  rate: number | null;
};

export type AttendanceReport = {
  activities: Activity[];
  rows: AttendanceReportRow[];
  /** 活動 id → 出席人数（出席・遅刻・早退・公休。表示している行のうち） */
  attendedByActivity: Map<string, number>;
  /** 活動 id → 出席率（出席人数 ÷ その活動が対象だった人数。対象外の人は除き、未入力は分母に入る）。対象が0人なら null */
  rateByActivity: Map<string, number | null>;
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
 * - 出席率：遅刻・早退・公休も出席に数える（公休は分母・分子の両方に入る）。未入力は出席に数えない（分母には入る）
 * - 入隊前・休隊／退団後の活動は、出欠が入っていなければ対象外（OUTSIDE）にして分母から除く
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
  const targetsByActivity = new Map(activities.map((a) => [a.id, 0]));
  const rows = scouts.map(({ scout, den }): AttendanceReportRow => {
    const cells = new Map<string, AttendanceCell>();
    const counts = Object.fromEntries(ATTENDANCE_STATUSES.map((s) => [s, 0])) as Record<AttendanceStatus, number>;
    let unrecorded = 0;
    let outside = 0;
    for (const a of activities) {
      const status = statusOf.get(`${a.id}:${scout.id}`) ?? null;
      if (status === null && !isOnRoster(scout, input.fiscalYear, a.held_on, a.held_on)) {
        cells.set(a.id, OUTSIDE);
        outside++;
        continue;
      }
      cells.set(a.id, status);
      targetsByActivity.set(a.id, (targetsByActivity.get(a.id) ?? 0) + 1);
      if (status === null) {
        unrecorded++;
        continue;
      }
      counts[status]++;
      if (REPORT_ATTENDED_STATUSES.has(status)) attendedByActivity.set(a.id, (attendedByActivity.get(a.id) ?? 0) + 1);
    }
    const attended = counts.present + counts.late + counts.early_leave + counts.excused;
    const denominator = activities.length - outside;
    return { scout, den, cells, counts, attended, unrecorded, denominator, rate: denominator === 0 ? null : attended / denominator };
  });
  const rateByActivity = new Map(
    activities.map((a) => {
      const targets = targetsByActivity.get(a.id) ?? 0;
      return [a.id, targets === 0 ? null : (attendedByActivity.get(a.id) ?? 0) / targets];
    }),
  );
  return { activities, rows, attendedByActivity, rateByActivity, missingBirthDate };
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
