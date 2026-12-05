import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type CurriculumItem } from '../../db/db';
import { buildScoutGroups } from '../attendance/roster';
import { useFiscalYear } from '../fiscalYear/useFiscalYear';
import { useMyMember } from '../members/useMyMember';
import { todayLocal } from '../../lib/dates';
import { findStalledScouts, stallDaysOf } from './stall';

/** 履修マスタ（全件。論理削除・有効期間の絞り込みは buildForest で行う） */
export function useCurriculumItems(): CurriculumItem[] | undefined {
  return useLiveQuery(() => db.curriculum_items.toArray(), []);
}

/** 選択中の年度（トップ画面で選ぶ。既定は今年度）の組ごとのスカウト（在籍中） */
export function useCurrentScoutGroups() {
  const me = useMyMember();
  const troopId = me.state === 'ok' ? me.member.troop_id : null;
  const { fiscalYear } = useFiscalYear();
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

/**
 * カブブックが進んでいないスカウト（選択中の年度が今年度のときだけ。stall.ts）。
 * ブックの記録の入口とホームで使う。
 */
export function useStalledScouts() {
  const groups = useCurrentScoutGroups();
  const me = useMyMember();
  const days = stallDaysOf(me.state === 'ok' ? me.troop : null);
  const { startMonth } = useFiscalYear();
  const items = useCurriculumItems();
  const troopId = groups.troopId;
  const records = useLiveQuery(async () => {
    if (!troopId) return null;
    const [completions, awards] = await Promise.all([
      db.completions.where('troop_id').equals(troopId).toArray(),
      db.awards.where('troop_id').equals(troopId).toArray(),
    ]);
    return { completions, awards };
  }, [troopId]);
  const today = todayLocal();
  const stalled = useMemo(() => {
    if (!groups.result || !items || !records) return null;
    return findStalledScouts({
      scouts: groups.result.groups.flatMap((g) => g.scouts),
      rankByScout: groups.result.rankByScout,
      items,
      ...records,
      fiscalYear: groups.fiscalYear,
      startMonth,
      today,
      days,
    });
  }, [groups.result, groups.fiscalYear, items, records, startMonth, today, days]);
  return { ...groups, stalled, stallDays: days, loading: groups.loading || !stalled };
}
