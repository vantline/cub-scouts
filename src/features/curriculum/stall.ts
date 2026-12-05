/**
 * カブブックが進んでいないスカウトの検知（docs/screens.md「ブックの記録」）。チャレンジ章は対象外。
 *
 * 基準日 = 今の年次の細目の最新の完了日・年度の初日・入隊日のうち一番遅い日。
 * 今日が基準日から判定日数（隊の設定 troops.stall_days。既定 STALL_DAYS）以上たっていれば「進んでいない」。
 * 細目を全部終えた人・課程の修了を記録した人は対象外。
 */
import type { Award, Completion, CurriculumItem, Scout } from '../../db/db';
import { fiscalYearRange } from '../../lib/dates';
import { buildForest, rankRoot, unitsOf, type Rank } from './tree';

export const STALL_DAYS = 45;
export const STALL_DAYS_MIN = 7;
export const STALL_DAYS_MAX = 180;

/** 隊の判定日数（列を追加する前に取り込んだ端末の行には無いので、既定値にする） */
export function stallDaysOf(troop: { stall_days?: number | null } | null | undefined): number {
  return troop?.stall_days ?? STALL_DAYS;
}

export type Stall = {
  /** 基準日（最後に進んだ日。まだ完了がなければ年度の初日か入隊日） */
  since: string;
  /** 基準日から今日までの日数 */
  days: number;
  /** 今の年次で一度でも完了があるか（「最後の完了から」か「年度初めから」かの出し分け） */
  hasCompletion: boolean;
};

/** 'YYYY-MM-DD' 同士の日数の差（b − a） */
export function daysBetween(a: string, b: string): number {
  const utc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

/**
 * 名簿のスカウト（rankByScout にある人）のうち、カブブックが進んでいない人。
 * 今日が選択中の年度に入っていなければ（過去・未来の年度を表示中）、空を返す。
 */
export function findStalledScouts(input: {
  scouts: Pick<Scout, 'id' | 'joined_on'>[];
  rankByScout: ReadonlyMap<string, Rank>;
  items: CurriculumItem[];
  completions: Completion[];
  awards: Award[];
  fiscalYear: number;
  startMonth: number;
  today: string;
  days?: number;
}): Map<string, Stall> {
  const threshold = input.days ?? STALL_DAYS;
  const [yearStart, yearEnd] = fiscalYearRange(input.fiscalYear, input.startMonth);
  const stalled = new Map<string, Stall>();
  if (input.today < yearStart || input.today > yearEnd) return stalled;

  const forest = buildForest(input.items, { bookType: 'cubbook', date: input.today });
  const unitsByRank = new Map<Rank, { rootId: string; ids: Set<string> }>();
  const rankInfo = (rank: Rank) => {
    if (!unitsByRank.has(rank)) {
      const root = rankRoot(forest, rank);
      if (root) unitsByRank.set(rank, { rootId: root.item.id, ids: new Set(unitsOf(root).map((u) => u.item.id)) });
    }
    return unitsByRank.get(rank);
  };

  const doneByScout = new Map<string, Completion[]>();
  for (const c of input.completions) {
    if (c.deleted_at !== null) continue;
    doneByScout.set(c.scout_id, [...(doneByScout.get(c.scout_id) ?? []), c]);
  }
  const finished = new Set(
    input.awards.filter((a) => a.deleted_at === null && a.completed_on).map((a) => `${a.scout_id}:${a.item_id}`),
  );

  for (const scout of input.scouts) {
    const rank = input.rankByScout.get(scout.id);
    const info = rank && rankInfo(rank);
    if (!info || info.ids.size === 0) continue;
    if (finished.has(`${scout.id}:${info.rootId}`)) continue;
    const done = (doneByScout.get(scout.id) ?? []).filter((c) => info.ids.has(c.item_id) && c.completed_on <= input.today);
    if (done.length >= info.ids.size) continue;

    const last = done.reduce<string | null>((max, c) => (max === null || c.completed_on > max ? c.completed_on : max), null);
    const since = [last ?? '', yearStart, scout.joined_on ?? ''].reduce((a, b) => (b > a ? b : a));
    const days = daysBetween(since, input.today);
    if (days >= threshold) stalled.set(scout.id, { since, days, hasCompletion: last !== null });
  }
  return stalled;
}
