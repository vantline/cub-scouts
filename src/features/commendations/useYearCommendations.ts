import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { fiscalYearRange } from '../../lib/dates';
import { commendationEntries, countCommendations } from './commendations';

/** 年度の表彰（受賞者つき）と、スカウトごと・組ごとの受賞数 */
export function useYearCommendations(troopId: string | null, fiscalYear: number, startMonth: number) {
  const data = useLiveQuery(async () => {
    if (!troopId) return null;
    const [yearStart, yearEnd] = fiscalYearRange(fiscalYear, startMonth);
    const [commendations, activities, dens, enrollments] = await Promise.all([
      db.commendations.where('troop_id').equals(troopId).toArray(),
      db.activities.where('held_on').between(yearStart, yearEnd, true, true).toArray(),
      db.dens.where('fiscal_year').equals(fiscalYear).toArray(),
      db.enrollments.where('fiscal_year').equals(fiscalYear).toArray(),
    ]);
    const yearActivities = activities.filter((a) => a.troop_id === troopId);
    const ids = new Set(yearActivities.map((a) => a.id));
    // 組賞の受賞者の計算に、組賞のある活動の出欠だけを読む
    const denActivityIds = [...new Set(commendations.filter((c) => c.kind === 'den' && ids.has(c.activity_id)).map((c) => c.activity_id))];
    const attendances = await db.attendances.where('activity_id').anyOf(denActivityIds).toArray();
    return {
      commendations: commendations.filter((c) => ids.has(c.activity_id)),
      activities: yearActivities,
      dens: dens.filter((d) => d.troop_id === troopId),
      enrollments: enrollments.filter((e) => e.troop_id === troopId),
      attendances,
    };
  }, [troopId, fiscalYear, startMonth]);

  return useMemo(() => {
    if (!data) return null;
    const entries = commendationEntries({ ...data, startMonth });
    return { entries, ...countCommendations(entries) };
  }, [data, startMonth]);
}
