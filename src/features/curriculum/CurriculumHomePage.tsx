import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { todayLocal } from '../../lib/dates';
import { Input, Notice } from '../../app/ui';
import {
  BOOK_TYPE_LABELS,
  buildForest,
  indexForest,
  itemLabel,
  leavesOf,
  matchesQuery,
  pathOf,
  type BookType,
  type TreeNode,
} from './tree';
import { useCurrentScoutGroups, useCurriculumItems } from './useCurriculumData';

type Tab = 'items' | 'scouts';

/** ブック履修の入口。「細目から」選ぶと複数人をまとめて、「スカウトから」選ぶと1人分を記録できる */
export function CurriculumHomePage() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'scouts' ? 'scouts' : 'items';
  const book: BookType = params.get('book') === 'challenge' ? 'challenge' : 'cubbook';
  const set = (next: Partial<{ tab: Tab; book: BookType }>) =>
    setParams({ tab: next.tab ?? tab, book: next.book ?? book }, { replace: true });

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">ブック履修</h1>
      <Segmented
        value={tab}
        options={[
          ['items', '細目から'],
          ['scouts', 'スカウトから'],
        ]}
        onChange={(v) => set({ tab: v })}
      />
      {tab === 'items' ? <ItemPicker book={book} onBook={(b) => set({ book: b })} /> : <ScoutPicker />}
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-gray-200 p-1" role="tablist">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={v === value}
          onClick={() => onChange(v)}
          className={`min-h-10 rounded-lg text-sm font-medium ${v === value ? 'bg-white shadow-sm' : 'text-gray-600'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function ItemPicker({ book, onBook }: { book: BookType; onBook: (b: BookType) => void }) {
  const items = useCurriculumItems();
  const { result } = useCurrentScoutGroups();
  const [query, setQuery] = useState('');
  const forest = useMemo(() => (items ? buildForest(items, { bookType: book, date: todayLocal() }) : []), [items, book]);

  // 今年度のスカウトのうち、各細目を完了している人数
  const scoutIds = useMemo(() => new Set(result?.groups.flatMap((g) => g.scouts.map((s) => s.id)) ?? []), [result]);
  const completions = useLiveQuery(() => db.completions.toArray(), []);
  const doneCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of completions ?? []) {
      if (c.deleted_at === null && scoutIds.has(c.scout_id)) m.set(c.item_id, (m.get(c.item_id) ?? 0) + 1);
    }
    return m;
  }, [completions, scoutIds]);

  const hits = useMemo(() => {
    if (!query.trim()) return null;
    return [...indexForest(forest).values()].filter((n) => n.children.length === 0 && pathOf(n).some((i) => matchesQuery(i, query)));
  }, [forest, query]);

  if (!items) return <p className="text-gray-500">読み込み中…</p>;
  return (
    <div className="space-y-3">
      <Segmented
        value={book}
        options={(Object.keys(BOOK_TYPE_LABELS) as BookType[]).map((b) => [b, BOOK_TYPE_LABELS[b]])}
        onChange={onBook}
      />
      <Input type="search" placeholder="番号・名前で探す" value={query} onChange={(e) => setQuery(e.target.value)} />
      {forest.length === 0 && (
        <Notice tone="warn">履修マスタがまだありません。同期が終わっているか確認してください。</Notice>
      )}
      {hits ? (
        <ul className="space-y-1">
          {hits.length === 0 && <li className="text-sm text-gray-500">見つかりません</li>}
          {hits.map((n) => (
            <LeafLink key={n.item.id} node={n} count={doneCount.get(n.item.id) ?? 0} total={scoutIds.size} showPath />
          ))}
        </ul>
      ) : (
        forest.map((root) => (
          <details key={root.item.id} className="rounded-xl border border-gray-200 bg-white">
            <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 px-3 py-2 font-bold">
              <span>{itemLabel(root.item)}</span>
              <span className="text-xs font-normal text-gray-500">{leavesOf(root).length}細目</span>
            </summary>
            <div className="space-y-2 border-t border-gray-100 px-2 py-2">
              {root.children.length === 0 ? (
                <ul>
                  <LeafLink node={root} count={doneCount.get(root.item.id) ?? 0} total={scoutIds.size} />
                </ul>
              ) : (
                <SubTree nodes={root.children} doneCount={doneCount} total={scoutIds.size} />
              )}
            </div>
          </details>
        ))
      )}
    </div>
  );
}

function SubTree({ nodes, doneCount, total }: { nodes: TreeNode[]; doneCount: Map<string, number>; total: number }) {
  return (
    <ul className="space-y-1">
      {nodes.map((n) =>
        n.children.length === 0 ? (
          <LeafLink key={n.item.id} node={n} count={doneCount.get(n.item.id) ?? 0} total={total} />
        ) : (
          <li key={n.item.id}>
            <div className="px-1 pt-1 text-sm font-bold text-gray-600">{itemLabel(n.item)}</div>
            <SubTree nodes={n.children} doneCount={doneCount} total={total} />
          </li>
        ),
      )}
    </ul>
  );
}

function LeafLink({ node, count, total, showPath }: { node: TreeNode; count: number; total: number; showPath?: boolean }) {
  return (
    <li>
      <Link
        to={`/curriculum/items/${node.item.id}`}
        className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 active:bg-gray-100"
      >
        <span className="min-w-0">
          {showPath && (
            <span className="block truncate text-xs text-gray-500">
              {pathOf(node)
                .slice(0, -1)
                .map((i) => i.name)
                .join(' › ')}
            </span>
          )}
          <span className="block">{itemLabel(node.item)}</span>
        </span>
        <span className="shrink-0 text-xs text-gray-500">
          {count}/{total}人
        </span>
      </Link>
    </li>
  );
}

function ScoutPicker() {
  const { result, fiscalYear, loading } = useCurrentScoutGroups();
  if (loading || !result) return <p className="text-gray-500">読み込み中…</p>;
  const empty = result.groups.length === 0;
  return (
    <div className="space-y-3">
      {result.usedFallback && !empty && (
        <Notice tone="warn">{fiscalYear}年度の組・所属が登録されていないため、在籍中の全員を表示しています。</Notice>
      )}
      {empty && <Notice tone="warn">表示するスカウトがいません。</Notice>}
      {result.groups.map((g) => (
        <section key={g.den?.id ?? 'none'} className="space-y-1">
          {(result.groups.length > 1 || g.den) && (
            <h2 className="pt-1 text-sm font-bold text-gray-600">{g.den?.name ?? '組未設定'}</h2>
          )}
          <ul className="grid grid-cols-2 gap-1 sm:grid-cols-3">
            {g.scouts.map((s) => (
              <li key={s.id}>
                <Link
                  to={`/curriculum/scouts/${s.id}`}
                  className="block min-h-12 rounded-xl border border-gray-200 bg-white px-3 py-2 active:bg-gray-100"
                >
                  <span className="block truncate font-medium">{s.name}</span>
                  <span className="block truncate text-xs text-gray-500">{s.name_kana}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
