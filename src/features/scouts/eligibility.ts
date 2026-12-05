/**
 * 名簿に入るスカウトの判定（純粋関数。docs/screens.md「名簿に入るスカウト」）。
 * 出欠・ブックの記録・照会・Excel・管理画面で共有する。
 *
 * - 学年は生年月日から計算する（入力しない・保存しない）。4/2〜翌年4/1 生まれが同じ学年
 * - 年次は 小3=うさぎ・小4=しか・小5=くま。その年度に小3〜小5 の人だけが名簿に入る
 * - 休隊・退団の人はいないものとして扱う。ただし休隊日・退団日より前の記録には出す
 */
import type { Scout } from '../../db/db';
import type { Rank } from '../curriculum/tree';

export type ScoutStatus = Scout['status'];
export const SCOUT_STATUSES: readonly ScoutStatus[] = ['active', 'suspended', 'left'];
export const SCOUT_STATUS_LABELS: Record<ScoutStatus, string> = { active: '在籍', suspended: '休隊', left: '退団' };

const RANK_BY_GRADE: Record<number, Rank> = { 3: 'usagi', 4: 'shika', 5: 'kuma' };

/**
 * 古い版の値も扱えるようにする。advanced（上進）は「年齢で外れる在籍」と同じなので active、
 * 知らない値は退団とみなす（migration 20261207000000 と同じ扱い）
 */
export function normalizeScoutStatus(status: string): ScoutStatus {
  if (status === 'advanced') return 'active';
  return (SCOUT_STATUSES as readonly string[]).includes(status) ? (status as ScoutStatus) : 'left';
}

/**
 * その年度の学年（小学校。1 = 小1）。生年月日がなければ null。
 * 学年は4月始まりで決まるので、隊の年度開始月には関係なく fiscalYear をそのまま学年の年度として使う。
 */
export function schoolGrade(birthDate: string | null | undefined, fiscalYear: number): number | null {
  const m = birthDate ? /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDate) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // 1/1〜4/1 生まれは前の年の4/2〜生まれと同じ学年
  const cohort = mo < 4 || (mo === 4 && d === 1) ? y - 1 : y;
  return fiscalYear - cohort - 6;
}

export function rankForGrade(grade: number | null): Rank | null {
  return grade === null ? null : (RANK_BY_GRADE[grade] ?? null);
}

/** その年度の年次（課程）。小3〜小5 でなければ null */
export function scoutRank(scout: Pick<Scout, 'birth_date'>, fiscalYear: number): Rank | null {
  return rankForGrade(schoolGrade(scout.birth_date, fiscalYear));
}

/** '小3' のような表示。0 以下は未就学 */
export function gradeLabel(grade: number | null): string {
  if (grade === null) return '—';
  if (grade <= 0) return '未就学';
  if (grade <= 6) return `小${grade}`;
  if (grade <= 9) return `中${grade - 6}`;
  return '中学卒業以上';
}

/**
 * 年次の順（くま → しか → うさぎ）、同じ年次はふりがな順に並べる比較関数。
 * 年次のない人（小3〜小5 でない・生年月日がない）は最後にふりがな順。出欠・組と役割・スカウト一覧で使う
 */
export function compareByGradeKana(fiscalYear: number) {
  const order = (s: Pick<Scout, 'birth_date'>) => {
    const grade = schoolGrade(s.birth_date, fiscalYear);
    return rankForGrade(grade) ? -grade! : 0;
  };
  return (a: Pick<Scout, 'id' | 'birth_date' | 'name_kana'>, b: Pick<Scout, 'id' | 'birth_date' | 'name_kana'>) =>
    order(a) - order(b) || a.name_kana.localeCompare(b.name_kana, 'ja') || a.id.localeCompare(b.id);
}

type RosterScout = Pick<Scout, 'birth_date' | 'joined_on' | 'status' | 'left_on' | 'deleted_at'>;

/**
 * 期間 [from, to]（'YYYY-MM-DD'、両端を含む）にそのスカウトが名簿に入るか。
 * - 出欠：from = to = 活動日
 * - 照会・Excel：年度の初日〜末日
 * 条件：論理削除されていない・その年度に小3〜小5・入隊日が期間の末日以前・
 *      在籍中か、休隊日・退団日が期間の初日より後
 */
export function isOnRoster(scout: RosterScout, fiscalYear: number, from: string, to: string): boolean {
  if (scout.deleted_at !== null) return false;
  if (!scoutRank(scout, fiscalYear)) return false;
  if (scout.joined_on && scout.joined_on > to) return false;
  if (normalizeScoutStatus(scout.status) === 'active') return true;
  return !!scout.left_on && scout.left_on > from;
}

/** 今の名簿（ブックの記録の入口・管理画面）：在籍中で、その年度に小3〜小5 */
export function isCurrentlyOnRoster(scout: RosterScout, fiscalYear: number): boolean {
  return scout.deleted_at === null && normalizeScoutStatus(scout.status) === 'active' && !!scoutRank(scout, fiscalYear);
}

/** 在籍中なのに生年月日が未入力の人（名簿に出ないので画面で知らせる） */
export function countMissingBirthDate(scouts: RosterScout[]): number {
  return scouts.filter((s) => s.deleted_at === null && normalizeScoutStatus(s.status) === 'active' && !s.birth_date).length;
}
