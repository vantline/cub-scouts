import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';

/** 照会・Excel出力に使う隊のデータ（端末の IndexedDB にあるものを全部読む。隊1つ分なので小さい） */
export function useReportData(troopId: string | null) {
  return useLiveQuery(async () => {
    if (!troopId) return null;
    const byTroop = <T extends { troop_id: string }>(rows: T[]) => rows.filter((r) => r.troop_id === troopId);
    const [scouts, enrollments, dens, activities, attendances, completions, awards, items, members, commendations] = await Promise.all([
      db.scouts.where('troop_id').equals(troopId).toArray(),
      db.enrollments.where('troop_id').equals(troopId).toArray(),
      db.dens.where('troop_id').equals(troopId).toArray(),
      db.activities.where('troop_id').equals(troopId).toArray(),
      db.attendances.where('troop_id').equals(troopId).toArray(),
      db.completions.where('troop_id').equals(troopId).toArray(),
      db.awards.where('troop_id').equals(troopId).toArray(),
      db.curriculum_items.toArray(),
      db.members.toArray(),
      db.commendations.where('troop_id').equals(troopId).toArray(),
    ]);
    return {
      scouts,
      enrollments,
      dens,
      activities,
      attendances,
      completions,
      awards,
      items,
      members: byTroop(members),
      commendations,
    };
  }, [troopId]);
}

export type ReportData = NonNullable<ReturnType<typeof useReportData>>;
