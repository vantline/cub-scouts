/**
 * 組と年度所属（役割）の計算（純粋関数。docs/screens.md「② 組と年度所属」）。
 */
import type { Den, Enrollment, Scout } from '../../db/db';
import type { Rank } from '../curriculum/tree';

export type Role = NonNullable<Enrollment['role_term1']>;
export const ROLES: readonly Role[] = ['leader', 'sub_leader'];
export const ROLE_LABELS: Record<Role, string> = { leader: '組長', sub_leader: '次長' };

export type TermKey = 'role_term1' | 'role_term2' | 'role_term3';
export const TERM_LABELS: Record<TermKey, string> = { role_term1: '前期', role_term2: '中期', role_term3: '後期' };

/** 中期を作るのに必要なくまの人数 */
export const MIDDLE_TERM_MIN_KUMA = 3;

/** 組の期：くまが3人以上なら 前期・中期・後期、2人以下なら 前期・後期 */
export function termsFor(kumaCount: number): TermKey[] {
  return kumaCount >= MIDDLE_TERM_MIN_KUMA ? ['role_term1', 'role_term2', 'role_term3'] : ['role_term1', 'role_term3'];
}

/** 古い版や手入力の値は「なし」として扱う */
export function normalizeRole(value: string | null | undefined): Role | null {
  return (ROLES as readonly string[]).includes(value ?? '') ? (value as Role) : null;
}

/** 同じ組・同じ期に同じ役割が2人以上いるところ（保存は止めず、注意だけ出す） */
export function roleConflicts(
  members: Pick<Enrollment, TermKey>[],
  terms: TermKey[],
): { term: TermKey; role: Role; count: number }[] {
  const result: { term: TermKey; role: Role; count: number }[] = [];
  for (const term of terms) {
    for (const role of ROLES) {
      const count = members.filter((e) => normalizeRole(e[term]) === role).length;
      if (count > 1) result.push({ term, role, count });
    }
  }
  return result;
}

const alive = <T extends { deleted_at: string | null }>(r: T) => r.deleted_at === null;

export type CopyPlan = {
  /** 作る組（今年度に同じ名前の組がないもの） */
  dens: { name: string; sort_order: number }[];
  /** 組を入れるスカウトと、入れる組の名前 */
  assignments: { scoutId: string; denName: string }[];
};

/**
 * 前年度からのコピー。
 * - 前年度の組を同じ名前・並び順で作る（今年度に同じ名前の組があれば作らない）
 * - 前年度にその組にいて今年度も名簿に入る人を、同じ名前の組に入れる。
 *   ただし今年度すでに組が決まっている人は変えない（上書きしない）。役割は引き継がない
 */
export function planCopyFromPreviousYear(input: {
  fiscalYear: number;
  /** 今年度の名簿に入るスカウト */
  rosterScouts: Pick<Scout, 'id'>[];
  dens: Den[];
  enrollments: Enrollment[];
}): CopyPlan {
  const prevYear = input.fiscalYear - 1;
  const dens = input.dens.filter(alive);
  const prevDens = dens.filter((d) => d.fiscal_year === prevYear).sort((a, b) => a.sort_order - b.sort_order);
  const prevDenById = new Map(prevDens.map((d) => [d.id, d]));
  const currentDens = dens.filter((d) => d.fiscal_year === input.fiscalYear);
  const currentDenIds = new Set(currentDens.map((d) => d.id));
  const currentNames = new Set(currentDens.map((d) => d.name));

  const enrollments = input.enrollments.filter(alive);
  const assigned = new Set(
    enrollments
      .filter((e) => e.fiscal_year === input.fiscalYear && e.den_id && currentDenIds.has(e.den_id))
      .map((e) => e.scout_id),
  );
  const prevDenNameByScout = new Map<string, string>();
  for (const e of enrollments) {
    const d = e.fiscal_year === prevYear && e.den_id ? prevDenById.get(e.den_id) : undefined;
    if (d) prevDenNameByScout.set(e.scout_id, d.name);
  }

  const newDens = prevDens.filter((d) => !currentNames.has(d.name)).map((d) => ({ name: d.name, sort_order: d.sort_order }));
  const assignments = input.rosterScouts
    .filter((s) => !assigned.has(s.id) && prevDenNameByScout.has(s.id))
    .map((s) => ({ scoutId: s.id, denName: prevDenNameByScout.get(s.id)! }));
  return { dens: newDens, assignments };
}

/** 新しい組の名前の候補（'1組' '2組' … のうち、まだ使っていないもの） */
export function nextDenName(existing: string[]): string {
  for (let n = 1; ; n++) if (!existing.includes(`${n}組`)) return `${n}組`;
}

/** くまの人数（組ごと） */
export function countKuma(scoutIds: string[], rankByScout: Map<string, Rank>): number {
  return scoutIds.filter((id) => rankByScout.get(id) === 'kuma').length;
}
