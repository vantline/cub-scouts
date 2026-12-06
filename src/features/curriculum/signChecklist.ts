/**
 * サインの突き合わせ用チェックリスト（docs/screens.md「ブックの記録」）。
 * 活動の最後に、その日に完了（取得）とした記録を、スカウトのブックのサインと突き合わせる。
 *
 * チェックは複数のリーダーで分担して付けるので、sign_checks テーブルで同期する（completions の updated_by＝認定者を上書きしないよう別テーブル）。
 */
import { db, type Completion, type CurriculumItem, type Den, type Scout, type SignCheck } from '../../db/db';
import { saveRow, softDelete } from '../../db/write';
import { signCheckId } from '../../lib/uuid';
import { buildForest, displayNo, itemLabel, type BookType, type TreeNode } from './tree';

export type ChecklistRow = {
  completionId: string;
  book: BookType;
  /** 細目（カブブック）・課目（チャレンジ章）の名前（番号付き） */
  label: string;
  /** 上の段（カブブック：年次 ＞ 課目番号 課目 ＞ 細目番号、チャレンジ章：チャレンジ章 ＞ 分類） */
  context: string;
};
export type ChecklistScout = { scout: Pick<Scout, 'id' | 'name'>; rows: ChecklistRow[] };
/** other：名簿（groups）にいないスカウトをまとめた最後の組 */
export type ChecklistGroup = { den: Den | null; other?: boolean; scouts: ChecklistScout[] };

/**
 * date に完了（取得）とした記録を、組 → スカウト → 項目の順に並べる。
 * 組・スカウトの順は groups（ブックの記録の入口と同じ並び）に従い、groups にいないスカウトは最後の「その他」にまとめる。
 * 項目はマスタの並び（カブブック → チャレンジ章）。
 */
export function buildSignChecklist(input: {
  date: string;
  completions: Completion[];
  items: CurriculumItem[];
  scouts: Pick<Scout, 'id' | 'name' | 'deleted_at'>[];
  groups: { den: Den | null; scouts: Pick<Scout, 'id'>[] }[];
}): { groups: ChecklistGroup[]; total: number } {
  const order = new Map<string, number>();
  const nodes = new Map<string, TreeNode>();
  const walk = (n: TreeNode) => {
    order.set(n.item.id, order.size);
    nodes.set(n.item.id, n);
    n.children.forEach(walk);
  };
  (['cubbook', 'challenge'] as const).forEach((b) => buildForest(input.items, { bookType: b }).forEach(walk));

  const rowsByScout = new Map<string, (ChecklistRow & { order: number })[]>();
  for (const c of input.completions) {
    if (c.deleted_at !== null || c.completed_on !== input.date) continue;
    const node = nodes.get(c.item_id);
    if (!node) continue;
    const row = { completionId: c.id, book: node.item.book_type as BookType, ...describe(node), order: order.get(c.item_id) ?? 0 };
    rowsByScout.set(c.scout_id, [...(rowsByScout.get(c.scout_id) ?? []), row]);
  }

  const scoutById = new Map(input.scouts.filter((s) => s.deleted_at === null).map((s) => [s.id, s]));
  const take = (id: string): ChecklistScout | null => {
    const rows = rowsByScout.get(id);
    const scout = scoutById.get(id);
    if (!rows || !scout) return null;
    rowsByScout.delete(id);
    rows.sort((a, b) => a.order - b.order);
    return { scout: { id: scout.id, name: scout.name }, rows: rows.map(({ order: _, ...r }) => r) };
  };

  const groups: ChecklistGroup[] = [];
  for (const g of input.groups) {
    const scouts = g.scouts.map((s) => take(s.id)).filter((s): s is ChecklistScout => s !== null);
    if (scouts.length) groups.push({ den: g.den, scouts });
  }
  const rest = [...rowsByScout.keys()]
    .map(take)
    .filter((s): s is ChecklistScout => s !== null)
    .sort((a, b) => a.scout.name.localeCompare(b.scout.name, 'ja'));
  if (rest.length) groups.push({ den: null, other: true, scouts: rest });

  const total = groups.reduce((n, g) => n + g.scouts.reduce((m, s) => m + s.rows.length, 0), 0);
  return { groups, total };
}

function describe(node: TreeNode): { label: string; context: string } {
  const no = displayNo(node.item);
  const label = no ? `${no} ${node.item.name}` : node.item.name;
  const ancestors: TreeNode[] = [];
  for (let n = node.parent; n; n = n.parent) ancestors.unshift(n);
  // カブブック：年次 ＞ 課目番号 課目 ＞ 細目番号（分類は省く。細目の文は下の段に出すので番号だけ）
  // チャレンジ章：チャレンジ章 ＞ 分類
  const context =
    node.item.book_type === 'cubbook'
      ? [
          ancestors[0]?.item.name,
          ancestors.length > 1 ? itemLabel(ancestors.at(-1)!.item) : undefined,
          ancestors.length > 0 ? no || undefined : undefined,
        ]
          .filter((x): x is string => !!x)
          .join(' ＞ ')
      : ['チャレンジ章', ancestors.at(-1)?.item.name].filter((x): x is string => !!x).join(' ＞ ');
  return { label, context };
}

/**
 * 有効なチェックが付いている完了記録の id。
 * チェックが外されていない（deleted_at が null）かつ、チェックしたときの完了日が今の完了日と同じもの。
 */
export function checkedCompletionIds(
  checks: Pick<SignCheck, 'completion_id' | 'completed_on' | 'deleted_at'>[],
  completions: Pick<Completion, 'id' | 'completed_on' | 'deleted_at'>[],
): Set<string> {
  const dateById = new Map(completions.filter((c) => c.deleted_at === null).map((c) => [c.id, c.completed_on]));
  return new Set(
    checks.filter((k) => k.deleted_at === null && dateById.get(k.completion_id) === k.completed_on).map((k) => k.completion_id),
  );
}

/** チェックを付ける・外す（同期する。id は完了記録から決まるので、外したチェックは付け直すと復活する） */
export async function setSignCheck(completion: Pick<Completion, 'id' | 'troop_id' | 'completed_on'>, on: boolean) {
  const id = signCheckId(completion.id);
  if (on) {
    await saveRow('sign_checks', {
      id,
      troop_id: completion.troop_id,
      completion_id: completion.id,
      completed_on: completion.completed_on,
    });
    return;
  }
  const existing = await db.sign_checks.get(id);
  if (existing && existing.deleted_at === null) await softDelete('sign_checks', id);
}
