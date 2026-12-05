/**
 * ブック履修状況照会の集計（純粋関数）。画面のマトリクスと Excel の「カブブック」「チャレンジ章」で共有する。
 *
 * - カブブック：年次（くま・しか・うさぎ）ごとの表。スカウトはその年度の年次の表に入り、列はその年次の細目
 * - チャレンジ章：全員の表。列は課目（＝章）
 */
import type { Award, Completion, CurriculumItem, Den, Enrollment, Scout } from '../../db/db';
import { buildForest, RANK_LABELS, RANKS, rankRoot, unitsOf, type BookType, type Rank, type TreeNode } from '../curriculum/tree';
import { clampPeriod, reportScouts, type ReportFilter } from './scope';

export type CurriculumColumn = {
  /** 完了を記録する項目（カブブックは細目、チャレンジ章は課目） */
  unit: TreeNode;
  /** 見出しでまとめる親（カブブックは課目、チャレンジ章は分類） */
  group: TreeNode;
};

export type CurriculumReportRow = {
  scout: Scout;
  den: Den | null;
  /** 項目 id → 完了記録（期間の末日までに完了したもの） */
  completions: Map<string, Completion>;
  done: number;
  total: number;
  /** 達成率 = 完了 ÷ 項目の数。項目が0なら null */
  rate: number | null;
  /** カブブックの課程（年次）の修了記録 */
  award: Award | null;
};

export type CurriculumSection = {
  key: string;
  /** 表の名前（「くま」など。チャレンジ章は「チャレンジ章」） */
  title: string;
  /** カブブックの年次。年次が未設定のスカウトの表は null */
  rank: Rank | null;
  groups: TreeNode[];
  columns: CurriculumColumn[];
  rows: CurriculumReportRow[];
  /** 項目 id → 完了人数（この表の行のうち） */
  doneByUnit: Map<string, number>;
};

export type CurriculumReport = {
  bookType: BookType;
  sections: CurriculumSection[];
  /** 在籍中なのに生年月日が未入力で、表に出せない人数 */
  missingBirthDate: number;
};

export type CurriculumReportInput = ReportFilter & {
  bookType: BookType;
  yearStart: string;
  yearEnd: string;
  items: CurriculumItem[];
  scouts: Scout[];
  enrollments: Enrollment[];
  dens: Den[];
  completions: Completion[];
  awards: Award[];
};

/** カブブックの表の並び（上の年次から。ブック履修の入口と同じ） */
export const RANK_ORDER: readonly Rank[] = [...RANKS].reverse();

/**
 * - 項目：論理削除されておらず、有効期間が照会の期間と重なるもの（年度の途中で廃止された項目も出す）
 * - 完了：期間の末日までに完了したもの（期間の開始日より前の完了も含める＝その時点での達成状況）
 * - 修了：カブブックの年次ごとの awards（手動記録）をそのまま出す
 */
export function buildCurriculumReport(input: CurriculumReportInput): CurriculumReport {
  const [from, to] = clampPeriod(input.yearStart, input.yearEnd, input.from, input.to);
  const items = input.items.filter((i) => (!i.valid_from || i.valid_from <= to) && (!i.valid_to || i.valid_to >= from));
  const forest = buildForest(items, { bookType: input.bookType });

  const completionsByScout = new Map<string, Map<string, Completion>>();
  for (const c of input.completions) {
    if (c.deleted_at !== null || c.completed_on > to) continue;
    let m = completionsByScout.get(c.scout_id);
    if (!m) completionsByScout.set(c.scout_id, (m = new Map()));
    m.set(c.item_id, c);
  }
  const awardsByScout = new Map<string, Map<string, Award>>();
  for (const a of input.awards) {
    if (a.deleted_at !== null) continue;
    let m = awardsByScout.get(a.scout_id);
    if (!m) awardsByScout.set(a.scout_id, (m = new Map()));
    m.set(a.item_id, a);
  }

  const { rows: scouts, missingBirthDate } = reportScouts(input, { ...input, yearRange: [input.yearStart, input.yearEnd] });

  const section = (key: string, title: string, rank: Rank | null, roots: TreeNode[], members: typeof scouts): CurriculumSection => {
    const columns = roots.flatMap((root) => unitsOf(root).map((unit) => ({ unit, group: unit.parent ?? unit })));
    const groups = [...new Set(columns.map((c) => c.group))];
    const unitIds = new Set(columns.map((c) => c.unit.item.id));
    const doneByUnit = new Map([...unitIds].map((id) => [id, 0]));
    const rows = members.map(({ scout, den }): CurriculumReportRow => {
      const all = completionsByScout.get(scout.id);
      const completions = new Map([...(all ?? [])].filter(([itemId]) => unitIds.has(itemId)));
      for (const id of completions.keys()) doneByUnit.set(id, (doneByUnit.get(id) ?? 0) + 1);
      const award = rank && roots[0] ? (awardsByScout.get(scout.id)?.get(roots[0].item.id) ?? null) : null;
      const total = columns.length;
      return { scout, den, completions, done: completions.size, total, rate: total === 0 ? null : completions.size / total, award };
    });
    return { key, title, rank, groups, columns, rows, doneByUnit };
  };

  if (input.bookType === 'challenge') {
    return { bookType: 'challenge', sections: [section('challenge', 'チャレンジ章', null, forest, scouts)], missingBirthDate };
  }

  const sections: CurriculumSection[] = [];
  for (const rank of RANK_ORDER) {
    const members = scouts.filter((s) => s.rank === rank);
    if (members.length === 0) continue;
    const root = rankRoot(forest, rank);
    sections.push(section(rank, RANK_LABELS[rank], rank, root ? [root] : [], members));
  }
  const unranked = scouts.filter((s) => !s.rank);
  if (unranked.length > 0) sections.push(section('none', '年次未設定', null, [], unranked));
  return { bookType: 'cubbook', sections, missingBirthDate };
}
