/**
 * 履修マスタ（curriculum_items）のツリーと、履修状況の集計（純粋関数）。
 * 画面表示と、履修状況照会・Excel出力で共有する（CLAUDE.md 方針7）。
 */
import type { Award, Completion, CurriculumItem, Enrollment } from '../../db/db';

export type BookType = CurriculumItem['book_type'];

export const BOOK_TYPE_LABELS: Record<BookType, string> = {
  cubbook: 'カブブック',
  challenge: 'チャレンジ章',
};

/** カブブックの年次（＝課程。enrollments.rank と同じ値） */
export type Rank = NonNullable<Enrollment['rank']>;
export const RANKS: readonly Rank[] = ['usagi', 'shika', 'kuma'];
export const RANK_LABELS: Record<Rank, string> = { usagi: 'うさぎ', shika: 'しか', kuma: 'くま' };
/** カブブックの年次ノード（level 1）の code */
export const RANK_ROOT_CODES: Record<Rank, string> = { usagi: 'U', shika: 'S', kuma: 'K' };

/** 段の名前 */
export const LEVEL_LABELS: Record<BookType, Record<number, string>> = {
  cubbook: { 1: '年次', 2: '分類', 3: '課目', 4: '細目' },
  challenge: { 1: '分類', 2: '課目', 3: '細目' },
};

/** 完了（completions）を付ける段：カブブックは細目、チャレンジ章は課目 */
export const COMPLETION_LEVEL: Record<BookType, number> = { cubbook: 4, challenge: 2 };

export const isCompletionUnit = (item: Pick<CurriculumItem, 'book_type' | 'level'>) =>
  item.level === COMPLETION_LEVEL[item.book_type];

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

/** そのノードの下（自分を含む）で完了を記録する項目。カブブックは細目、チャレンジ章は課目 */
export function unitsOf(node: TreeNode): TreeNode[] {
  const unit = COMPLETION_LEVEL[node.item.book_type];
  if (node.item.level === unit) return [node];
  if (node.item.level > unit) return [];
  return node.children.flatMap(unitsOf);
}

/** カブブックの年次ノード */
export function rankRoot(forest: TreeNode[], rank: Rank): TreeNode | undefined {
  return forest.find((n) => n.item.book_type === 'cubbook' && n.item.level === 1 && n.item.code === RANK_ROOT_CODES[rank]);
}

/** 年次ノードから年次を引く */
export function rankOfRoot(item: Pick<CurriculumItem, 'code'>): Rank | null {
  return RANKS.find((r) => RANK_ROOT_CODES[r] === item.code) ?? null;
}

/** 根からそのノードまでの項目（パンくず表示用） */
export function pathOf(node: TreeNode): CurriculumItem[] {
  const path: CurriculumItem[] = [];
  for (let n: TreeNode | null = node; n; n = n.parent) path.unshift(n.item);
  return path;
}

/** 画面に出す番号（code の最後の番号。U-1-5-2 → 2）。年次ノードは番号を出さない */
export function displayNo(item: Pick<CurriculumItem, 'code' | 'book_type' | 'level'>): string {
  if (!item.code || (item.book_type === 'cubbook' && item.level === 1)) return '';
  return item.code.split('-').at(-1) ?? '';
}

export function itemLabel(item: Pick<CurriculumItem, 'code' | 'name' | 'book_type' | 'level'>): string {
  const no = displayNo(item);
  return no ? `${no} ${item.name}` : item.name;
}

export type Progress = {
  /** 完了した項目の数 */
  done: number;
  /** 完了を記録する項目（unitsOf）の総数 */
  total: number;
};

/** そのノードの下の完了を記録する項目のうち、完了している数 */
export function countProgress(node: TreeNode, completedItemIds: ReadonlySet<string>): Progress {
  const units = unitsOf(node);
  return { done: units.filter((l) => completedItemIds.has(l.item.id)).length, total: units.length };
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
