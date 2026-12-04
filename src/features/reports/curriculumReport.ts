/**
 * ブック履修状況照会の集計（純粋関数）。画面のマトリクスと Excel の「カブブック進捗」「チャレンジ章」で共有する。
 */
import type { Award, Completion, CurriculumItem, Den, Enrollment, Scout } from '../../db/db';
import { buildForest, leavesOf, type BookType, type TreeNode } from '../curriculum/tree';
import { clampPeriod, reportScouts, type ReportFilter } from './scope';

export type CurriculumColumn = {
  /** 末端の細目 */
  leaf: TreeNode;
  /** その細目が属する課程・章（level 1） */
  root: TreeNode;
};

export type RootProgress = { done: number; total: number; award: Award | null };

export type CurriculumReportRow = {
  scout: Scout;
  den: Den | null;
  /** 細目 id → 完了記録（期間内に完了したものだけ） */
  completions: Map<string, Completion>;
  /** 課程・章の id → 進捗と修了記録 */
  roots: Map<string, RootProgress>;
  done: number;
  total: number;
  /** 達成率 = 完了した細目 ÷ 細目の数。細目が0なら null */
  rate: number | null;
};

export type CurriculumReport = {
  bookType: BookType;
  roots: TreeNode[];
  columns: CurriculumColumn[];
  rows: CurriculumReportRow[];
  /** 細目 id → 完了人数（表示している行のうち） */
  doneByLeaf: Map<string, number>;
  usedFallback: boolean;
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

/**
 * スカウト × 細目 のマトリクスと、課程・章ごとの進捗。
 * - 項目：論理削除されておらず、有効期間が照会の期間と重なるもの（年度の途中で廃止された細目も出す）
 * - 完了：期間の末日までに完了したもの（期間の開始日より前の完了も含める＝その時点での達成状況）
 * - 修了：課程・章ごとの awards（手動記録）をそのまま出す
 */
export function buildCurriculumReport(input: CurriculumReportInput): CurriculumReport {
  const [from, to] = clampPeriod(input.yearStart, input.yearEnd, input.from, input.to);
  const items = input.items.filter((i) => (!i.valid_from || i.valid_from <= to) && (!i.valid_to || i.valid_to >= from));
  const roots = buildForest(items, { bookType: input.bookType });
  const columns = roots.flatMap((root) => leavesOf(root).map((leaf) => ({ leaf, root })));
  const leafIds = new Set(columns.map((c) => c.leaf.item.id));
  const rootIds = new Set(roots.map((r) => r.item.id));

  const completionsByScout = new Map<string, Map<string, Completion>>();
  for (const c of input.completions) {
    if (c.deleted_at !== null || !leafIds.has(c.item_id) || c.completed_on > to) continue;
    let m = completionsByScout.get(c.scout_id);
    if (!m) completionsByScout.set(c.scout_id, (m = new Map()));
    m.set(c.item_id, c);
  }
  const awardsByScout = new Map<string, Map<string, Award>>();
  for (const a of input.awards) {
    if (a.deleted_at !== null || !rootIds.has(a.item_id)) continue;
    let m = awardsByScout.get(a.scout_id);
    if (!m) awardsByScout.set(a.scout_id, (m = new Map()));
    m.set(a.item_id, a);
  }

  const { rows: scouts, usedFallback } = reportScouts(input, input);
  const doneByLeaf = new Map([...leafIds].map((id) => [id, 0]));
  const rows = scouts.map(({ scout, den }): CurriculumReportRow => {
    const completions = completionsByScout.get(scout.id) ?? new Map<string, Completion>();
    const awards = awardsByScout.get(scout.id);
    const rootMap = new Map<string, RootProgress>(
      roots.map((r) => [r.item.id, { done: 0, total: 0, award: awards?.get(r.item.id) ?? null }]),
    );
    for (const { leaf, root } of columns) {
      const p = rootMap.get(root.item.id)!;
      p.total++;
      if (completions.has(leaf.item.id)) {
        p.done++;
        doneByLeaf.set(leaf.item.id, (doneByLeaf.get(leaf.item.id) ?? 0) + 1);
      }
    }
    const done = completions.size;
    return {
      scout,
      den,
      completions,
      roots: rootMap,
      done,
      total: columns.length,
      rate: columns.length === 0 ? null : done / columns.length,
    };
  });
  return { bookType: input.bookType, roots, columns, rows, doneByLeaf, usedFallback };
}
