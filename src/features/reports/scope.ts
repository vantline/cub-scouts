import type { Den, Enrollment, Scout } from '../../db/db';
import type { Rank } from '../curriculum/tree';
import { buildScoutGroups } from '../attendance/roster';

export type ReportFilter = {
  fiscalYear: number;
  /** 期間（両端を含む 'YYYY-MM-DD'）。null なら年度全体 */
  from: string | null;
  to: string | null;
  /** 組で絞り込む。null なら全員 */
  denId: string | null;
};

export type ReportScout = { scout: Scout; den: Den | null; rank: Rank | null };

/**
 * 照会・出力の対象スカウト：年度（period＝年度の初日〜末日）に名簿に入る人
 * （年度の途中で休隊・退団した人も含む）を組の順・かな順で。組で絞り込める。rank はその年度の年次（生年月日から計算）。
 */
export function reportScouts(
  input: { scouts: Scout[]; enrollments: Enrollment[]; dens: Den[] },
  filter: Pick<ReportFilter, 'fiscalYear' | 'denId'> & { yearRange: [string, string] },
): { rows: ReportScout[]; missingBirthDate: number } {
  const { groups, missingBirthDate, rankByScout } = buildScoutGroups({
    fiscalYear: filter.fiscalYear,
    ...input,
    period: filter.yearRange,
  });
  const rows = groups
    .filter((g) => !filter.denId || g.den?.id === filter.denId)
    .flatMap((g) => g.scouts.map((scout) => ({ scout, den: g.den, rank: rankByScout.get(scout.id) ?? null })));
  return { rows, missingBirthDate };
}

/** 年度の範囲と期間指定の重なり（両端を含む） */
export function clampPeriod(yearStart: string, yearEnd: string, from: string | null, to: string | null): [string, string] {
  return [from && from > yearStart ? from : yearStart, to && to < yearEnd ? to : yearEnd];
}
