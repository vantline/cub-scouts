import type { Den, Enrollment, Scout } from '../../db/db';
import { buildScoutGroups } from '../attendance/roster';

export type ReportFilter = {
  fiscalYear: number;
  /** 期間（両端を含む 'YYYY-MM-DD'）。null なら年度全体 */
  from: string | null;
  to: string | null;
  /** 組で絞り込む。null なら全員 */
  denId: string | null;
};

export type ReportScout = { scout: Scout; den: Den | null; rank: Enrollment['rank'] };

/**
 * 照会・出力の対象スカウト：その年度の所属者（退団・上進済みも含む）を組の順・かな順で。
 * 組で絞り込める。その年度の所属が1件もなければ在籍中の全員（usedFallback）。rank はその年度の年次。
 */
export function reportScouts(
  input: { scouts: Scout[]; enrollments: Enrollment[]; dens: Den[] },
  filter: Pick<ReportFilter, 'fiscalYear' | 'denId'>,
): { rows: ReportScout[]; usedFallback: boolean } {
  const { groups, usedFallback, rankByScout } = buildScoutGroups({ fiscalYear: filter.fiscalYear, ...input, includeLeft: true });
  const rows = groups
    .filter((g) => !filter.denId || g.den?.id === filter.denId)
    .flatMap((g) => g.scouts.map((scout) => ({ scout, den: g.den, rank: rankByScout.get(scout.id) ?? null })));
  return { rows, usedFallback };
}

/** 年度の範囲と期間指定の重なり（両端を含む） */
export function clampPeriod(yearStart: string, yearEnd: string, from: string | null, to: string | null): [string, string] {
  return [from && from > yearStart ? from : yearStart, to && to < yearEnd ? to : yearEnd];
}
