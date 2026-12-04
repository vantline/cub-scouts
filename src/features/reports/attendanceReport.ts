/**
 * 出欠照会の集計（純粋関数）。画面のマトリクスと Excel の「出欠表」で共有する（CLAUDE.md 方針7）。
 */
import type { Activity, Attendance, Den, Enrollment, Scout } from '../../db/db';
import type { AttendanceStatus } from '../attendance/roster';
import { clampPeriod, reportScouts, type ReportFilter } from './scope';

export type AttendanceReportRow = {
  scout: Scout;
  den: Den | null;
  /** 活動 id → 出欠（未入力は null） */
  cells: Map<string, AttendanceStatus | null>;
  /** そのスカウトが対象の活動の id（隊全体の活動と、自分の組の活動） */
  targetIds: Set<string>;
  present: number;
  absentNotified: number;
  absent: number;
  /** 対象の活動のうち未入力の数 */
  unrecorded: number;
  /** 出席率 = 出席 ÷ 対象の活動の数。対象が0なら null */
  rate: number | null;
};

export type AttendanceReport = {
  activities: Activity[];
  rows: AttendanceReportRow[];
  /** 活動 id → 出席人数（表示している行のうち） */
  presentByActivity: Map<string, number>;
  usedFallback: boolean;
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
 * - 行：reportScouts（その年度の所属者。組で絞り込める）
 * - 列：年度内（さらに期間内）の活動を日付順。組で絞り込んだときは、隊全体の活動とその組の活動
 * - 出席率の分母は「そのスカウトが対象の活動の数」（他の組だけの活動は数えない）。未入力は出席に数えない
 */
export function buildAttendanceReport(input: AttendanceReportInput): AttendanceReport {
  const [from, to] = clampPeriod(input.yearStart, input.yearEnd, input.from, input.to);
  const activities = input.activities
    .filter((a) => a.deleted_at === null && a.held_on >= from && a.held_on <= to)
    .filter((a) => !input.denId || !a.target_den_id || a.target_den_id === input.denId)
    .sort((a, b) => a.held_on.localeCompare(b.held_on) || a.title.localeCompare(b.title, 'ja') || a.id.localeCompare(b.id));
  const activityIds = new Set(activities.map((a) => a.id));

  const statusOf = new Map<string, AttendanceStatus>();
  for (const at of input.attendances) {
    if (at.deleted_at === null && activityIds.has(at.activity_id)) statusOf.set(`${at.activity_id}:${at.scout_id}`, at.status);
  }

  const { rows: scouts, usedFallback } = reportScouts(input, input);
  const presentByActivity = new Map(activities.map((a) => [a.id, 0]));
  const rows = scouts.map(({ scout, den }): AttendanceReportRow => {
    const cells = new Map<string, AttendanceStatus | null>();
    const targetIds = new Set<string>();
    let present = 0;
    let absentNotified = 0;
    let absent = 0;
    let unrecorded = 0;
    for (const a of activities) {
      const status = statusOf.get(`${a.id}:${scout.id}`) ?? null;
      cells.set(a.id, status);
      const target = !a.target_den_id || a.target_den_id === den?.id;
      if (target) targetIds.add(a.id);
      if (status === 'present') {
        present++;
        presentByActivity.set(a.id, (presentByActivity.get(a.id) ?? 0) + 1);
      } else if (status === 'absent_notified') absentNotified++;
      else if (status === 'absent') absent++;
      else if (target) unrecorded++;
    }
    return {
      scout,
      den,
      cells,
      targetIds,
      present,
      absentNotified,
      absent,
      unrecorded,
      rate: targetIds.size === 0 ? null : present / targetIds.size,
    };
  });
  return { activities, rows, presentByActivity, usedFallback };
}

/** 割合の表示（'83%'、分母が0なら '―'） */
export function formatRate(rate: number | null): string {
  return rate === null ? '―' : `${Math.round(rate * 100)}%`;
}

/** マトリクスのセルに出す短い記号 */
export const ATTENDANCE_MARKS: Record<AttendanceStatus, string> = {
  present: '○',
  absent_notified: '△',
  absent: '×',
};
