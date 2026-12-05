/**
 * 表彰（個人賞・組賞）の受賞者と集計（純粋関数。docs/screens.md「表彰の仕様」）。
 * 出欠画面・スカウト一覧・組と役割・照会・Excel で共有する。
 *
 * - 個人賞：受賞者は scout_id
 * - 組賞：受賞者は保存せず、活動の年度にその組に所属していて、その活動に出席した人（出席・遅刻・早退）を毎回計算する
 * - 論理削除された表彰と、論理削除された活動の表彰は数えない
 */
import type { Activity, Attendance, Commendation, Den, Enrollment } from '../../db/db';
import { fiscalYearOf } from '../../lib/dates';
import { ATTENDED_STATUSES, normalizeStatus } from '../attendance/roster';

export type CommendationKind = Commendation['kind'];
export const COMMENDATION_KINDS: readonly CommendationKind[] = ['individual', 'den'];
export const COMMENDATION_KIND_LABELS: Record<CommendationKind, string> = { individual: '個人賞', den: '組賞' };

const alive = <T extends { deleted_at: string | null }>(r: T) => r.deleted_at === null;

/** 活動に出席した（出席・遅刻・早退）スカウト */
export function attendeesOf(activityId: string, attendances: Attendance[]): Set<string> {
  const ids = new Set<string>();
  for (const a of attendances) {
    const status = normalizeStatus(a.status);
    if (alive(a) && a.activity_id === activityId && status && ATTENDED_STATUSES.has(status)) ids.add(a.scout_id);
  }
  return ids;
}

export type CommendationEntry = {
  commendation: Commendation;
  activity: Activity;
  /** 組賞の組（削除された組なら null） */
  den: Den | null;
  /** 受賞したスカウト。個人賞は1人、組賞はその組でこの活動に出席した人 */
  recipients: string[];
};

export type CommendationInput = {
  activities: Activity[];
  commendations: Commendation[];
  attendances: Attendance[];
  enrollments: Enrollment[];
  dens: Den[];
  /** troops.fiscal_year_start_month（組賞の組の年度を活動日から決める） */
  startMonth: number;
};

/** 表彰ごとの受賞者。期間 [from, to]（活動日。両端を含む）を渡すとその期間の活動だけ。活動日・作成順に並べる */
export function commendationEntries(input: CommendationInput, period?: [string, string]): CommendationEntry[] {
  const activities = new Map(
    input.activities
      .filter((a) => alive(a) && (!period || (a.held_on >= period[0] && a.held_on <= period[1])))
      .map((a) => [a.id, a]),
  );
  const densById = new Map(input.dens.filter(alive).map((d) => [d.id, d]));
  const attendeesByActivity = new Map<string, Set<string>>();
  const attendees = (activityId: string) => {
    let s = attendeesByActivity.get(activityId);
    if (!s) attendeesByActivity.set(activityId, (s = attendeesOf(activityId, input.attendances)));
    return s;
  };
  /** 年度 → 組 → 所属スカウト */
  const membersByYearDen = new Map<string, string[]>();
  for (const e of input.enrollments) {
    if (!alive(e) || !e.den_id) continue;
    const key = `${e.fiscal_year}:${e.den_id}`;
    membersByYearDen.set(key, [...(membersByYearDen.get(key) ?? []), e.scout_id]);
  }

  const entries: CommendationEntry[] = [];
  for (const c of input.commendations) {
    const activity = alive(c) ? activities.get(c.activity_id) : undefined;
    if (!activity) continue;
    if (c.kind === 'individual') {
      entries.push({ commendation: c, activity, den: null, recipients: c.scout_id ? [c.scout_id] : [] });
      continue;
    }
    const den = (c.den_id && densById.get(c.den_id)) || null;
    const fiscalYear = fiscalYearOf(activity.held_on, input.startMonth);
    const came = attendees(activity.id);
    const recipients = den ? (membersByYearDen.get(`${fiscalYear}:${den.id}`) ?? []).filter((id) => came.has(id)) : [];
    entries.push({ commendation: c, activity, den, recipients });
  }
  return entries.sort(
    (a, b) =>
      a.activity.held_on.localeCompare(b.activity.held_on) ||
      a.commendation.client_updated_at.localeCompare(b.commendation.client_updated_at) ||
      a.commendation.id.localeCompare(b.commendation.id),
  );
}

export type ScoutCommendationCount = { individual: number; den: number; total: number; titles: string[] };
export type DenCommendationCount = { count: number; titles: string[] };

/** スカウトごと・組ごとの受賞数（組は組賞の数だけ。メンバーの個人賞は合算しない） */
export function countCommendations(entries: CommendationEntry[]): {
  byScout: Map<string, ScoutCommendationCount>;
  byDen: Map<string, DenCommendationCount>;
} {
  const byScout = new Map<string, ScoutCommendationCount>();
  const byDen = new Map<string, DenCommendationCount>();
  for (const { commendation: c, den, recipients } of entries) {
    for (const id of recipients) {
      let s = byScout.get(id);
      if (!s) byScout.set(id, (s = { individual: 0, den: 0, total: 0, titles: [] }));
      s[c.kind]++;
      s.total++;
      s.titles.push(c.title);
    }
    if (c.kind === 'den' && den) {
      let d = byDen.get(den.id);
      if (!d) byDen.set(den.id, (d = { count: 0, titles: [] }));
      d.count++;
      d.titles.push(c.title);
    }
  }
  return { byScout, byDen };
}

export const EMPTY_SCOUT_COUNT: ScoutCommendationCount = { individual: 0, den: 0, total: 0, titles: [] };

/** 賞の名前の候補（隊で使ったことのある名前を、使った回数の多い順に） */
export function titleSuggestions(commendations: Commendation[]): string[] {
  const counts = new Map<string, number>();
  for (const c of commendations) if (alive(c)) counts.set(c.title, (counts.get(c.title) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja')).map(([t]) => t);
}

/** 同じ賞の名前をまとめた表示（'がんばった賞×2・元気賞'） */
export function summarizeTitles(titles: string[]): string {
  const counts = new Map<string, number>();
  for (const t of titles) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([t, n]) => (n > 1 ? `${t}×${n}` : t)).join('・');
}
