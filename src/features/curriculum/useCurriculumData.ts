import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type CurriculumItem } from '../../db/db';
import { fiscalYearOf, todayLocal } from '../../lib/dates';
import { buildScoutGroups } from '../attendance/roster';
import { useMyMember } from '../members/useMyMember';

/** 履修マスタ（全件。論理削除・有効期間の絞り込みは buildForest で行う） */
export function useCurriculumItems(): CurriculumItem[] | undefined {
  return useLiveQuery(() => db.curriculum_items.toArray(), []);
}

/** 今年度の組ごとのスカウト（在籍中） */
export function useCurrentScoutGroups() {
  const me = useMyMember();
  const troopId = me.state === 'ok' ? me.member.troop_id : null;
  const startMonth = me.state === 'ok' ? (me.troop?.fiscal_year_start_month ?? 4) : 4;
  const fiscalYear = fiscalYearOf(todayLocal(), startMonth);
  const data = useLiveQuery(async () => {
    if (!troopId) return null;
    const [scouts, enrollments, dens] = await Promise.all([
      db.scouts.where('troop_id').equals(troopId).toArray(),
      db.enrollments.where('fiscal_year').equals(fiscalYear).toArray(),
      db.dens.where('fiscal_year').equals(fiscalYear).toArray(),
    ]);
    return {
      scouts,
      enrollments: enrollments.filter((e) => e.troop_id === troopId),
      dens: dens.filter((d) => d.troop_id === troopId),
    };
  }, [troopId, fiscalYear]);
  const result = useMemo(() => (data ? buildScoutGroups({ fiscalYear, ...data }) : null), [data, fiscalYear]);
  return { troopId, fiscalYear, result, loading: me.state === 'loading' || (troopId !== null && !data) };
}
