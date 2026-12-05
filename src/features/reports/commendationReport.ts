/**
 * 表彰の照会（純粋関数。画面と Excel で共有する）。
 * - スカウト別：その年度の名簿に入る人（組で絞り込める）の個人賞・組賞・合計（0回の人も出す）
 * - 組別：その年度の組の組賞の数（メンバーの個人賞は合算しない）
 * - 明細：期間内の表彰
 */
import type { Activity, Attendance, Commendation, Den, Enrollment, Scout } from '../../db/db';
import {
  commendationEntries,
  countCommendations,
  EMPTY_SCOUT_COUNT,
  type CommendationEntry,
  type ScoutCommendationCount,
} from '../commendations/commendations';
import { clampPeriod, reportScouts, type ReportFilter } from './scope';

export type CommendationScoutRow = { scout: Scout; den: Den | null; counts: ScoutCommendationCount };
export type CommendationDenRow = { den: Den; count: number; titles: string[] };

export type CommendationReport = {
  scoutRows: CommendationScoutRow[];
  denRows: CommendationDenRow[];
  /** 期間内の表彰（組で絞り込んだときは、その組の組賞と、その組のスカウトが受けた賞） */
  entries: CommendationEntry[];
  missingBirthDate: number;
};

export type CommendationReportInput = ReportFilter & {
  yearStart: string;
  yearEnd: string;
  startMonth: number;
  scouts: Scout[];
  enrollments: Enrollment[];
  dens: Den[];
  activities: Activity[];
  attendances: Attendance[];
  commendations: Commendation[];
};

export function buildCommendationReport(input: CommendationReportInput): CommendationReport {
  const period = clampPeriod(input.yearStart, input.yearEnd, input.from, input.to);
  const all = commendationEntries(input, period);
  const { byScout, byDen } = countCommendations(all);
  const { rows, missingBirthDate } = reportScouts(input, { ...input, yearRange: [input.yearStart, input.yearEnd] });

  const scoutRows = rows.map(({ scout, den }) => ({ scout, den, counts: byScout.get(scout.id) ?? EMPTY_SCOUT_COUNT }));
  const denRows = input.dens
    .filter((d) => d.deleted_at === null && d.fiscal_year === input.fiscalYear && (!input.denId || d.id === input.denId))
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'ja'))
    .map((den) => ({ den, count: byDen.get(den.id)?.count ?? 0, titles: byDen.get(den.id)?.titles ?? [] }));

  const shown = new Set(scoutRows.map((r) => r.scout.id));
  const entries = input.denId
    ? all.filter((e) => e.den?.id === input.denId || e.recipients.some((id) => shown.has(id) && e.commendation.kind === 'individual'))
    : all;
  return { scoutRows, denRows, entries, missingBirthDate };
}
