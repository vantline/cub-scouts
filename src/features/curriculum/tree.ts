/**
 * 履修マスタ（curriculum_items）のツリーと、履修状況の集計（純粋関数）。
 * 画面表示と、のちの履修状況照会・Excel出力で共有する（CLAUDE.md 方針7）。
 */
import type { Award, Completion, CurriculumItem } from '../../db/db';

export type BookType = CurriculumItem['book_type'];

export const BOOK_TYPE_LABELS: Record<BookType, string> = {
  cubbook: 'カブブック',
  challenge: 'チャレンジ章',
};

export type TreeNode = {
  item: CurriculumItem;
  parent: TreeNode | null;
  children: TreeNode[];
};

/** その日に有効な項目か（valid_from / valid_to は null なら無期限） */
export function isValidOn(item: Pick<CurriculumItem, 'valid_from' | 'valid_to'>, date: string): boolean {
  return (!item.valid_from || item.valid_from <= date) && (!item.valid_to || date <= item.valid_to);
}

const compareItems = (a: TreeNode, b: TreeNode) =>
  a.item.sort_order - b.item.sort_order ||
  (a.item.code ?? '').localeCompare(b.item.code ?? '', 'ja', { numeric: true }) ||
  a.item.name.localeCompare(b.item.name, 'ja');

/**
 * ツリーを組み立てる。論理削除された項目、指定日に有効でない項目、
 * 親が見つからない（削除・無効になった）項目とその子孫は含めない。
 */
export function buildForest(items: CurriculumItem[], opts: { bookType?: BookType; date?: string } = {}): TreeNode[] {
  const usable = items.filter(
    (i) =>
      i.deleted_at === null &&
      (!opts.bookType || i.book_type === opts.bookType) &&
      (!opts.date || isValidOn(i, opts.date)),
  );
  const nodes = new Map(usable.map((item) => [item.id, { item, parent: null, children: [] } as TreeNode]));
  const roots: TreeNode[] = [];
  for (const node of nodes.values()) {
    if (node.item.parent_id === null) {
      roots.push(node);
      continue;
    }
    const parent = nodes.get(node.item.parent_id);
    if (!parent) continue;
    node.parent = parent;
    parent.children.push(node);
  }
  const sortDeep = (list: TreeNode[]) => {
    list.sort(compareItems);
    for (const n of list) sortDeep(n.children);
  };
  sortDeep(roots);
  // 根まで辿れないもの（親が除外された子孫）を落とすため、根から辿れるものだけを返す
  return roots;
}

/** ツリーの全ノードを id で引けるようにする */
export function indexForest(forest: TreeNode[]): Map<string, TreeNode> {
  const map = new Map<string, TreeNode>();
  const walk = (n: TreeNode) => {
    map.set(n.item.id, n);
    n.children.forEach(walk);
  };
  forest.forEach(walk);
  return map;
}

/** 末端ノード（細目）。完了を記録する対象 */
export function leavesOf(node: TreeNode): TreeNode[] {
  if (node.children.length === 0) return [node];
  return node.children.flatMap(leavesOf);
}

/** 根からそのノードまでの項目（パンくず表示用） */
export function pathOf(node: TreeNode): CurriculumItem[] {
  const path: CurriculumItem[] = [];
  for (let n: TreeNode | null = node; n; n = n.parent) path.unshift(n.item);
  return path;
}

export function itemLabel(item: Pick<CurriculumItem, 'code' | 'name'>): string {
  return item.code ? `${item.code} ${item.name}` : item.name;
}

export type Progress = {
  /** 完了した末端ノードの数 */
  done: number;
  /** 末端ノードの総数 */
  total: number;
};

/** そのノードの下の細目のうち、完了している数 */
export function countProgress(node: TreeNode, completedItemIds: ReadonlySet<string>): Progress {
  const leaves = leavesOf(node);
  return { done: leaves.filter((l) => completedItemIds.has(l.item.id)).length, total: leaves.length };
}

/** 有効な（論理削除されていない）完了記録を、スカウトごと・項目ごとに引けるようにする */
export function indexCompletions(completions: Completion[]): Map<string, Map<string, Completion>> {
  const byScout = new Map<string, Map<string, Completion>>();
  for (const c of completions) {
    if (c.deleted_at !== null) continue;
    let m = byScout.get(c.scout_id);
    if (!m) byScout.set(c.scout_id, (m = new Map()));
    m.set(c.item_id, c);
  }
  return byScout;
}

/** 有効な修了記録を、項目ごとに引けるようにする（1人分） */
export function indexAwards(awards: Award[]): Map<string, Award> {
  return new Map(awards.filter((a) => a.deleted_at === null).map((a) => [a.item_id, a]));
}

/** 名前・番号での絞り込み（部分一致、大文字小文字・全角半角の英数を区別しない） */
export function matchesQuery(item: Pick<CurriculumItem, 'code' | 'name'>, query: string): boolean {
  const q = normalize(query.trim());
  if (!q) return true;
  return normalize(`${item.code ?? ''} ${item.name}`).includes(q);
}

const normalize = (s: string) => s.normalize('NFKC').toLowerCase();
