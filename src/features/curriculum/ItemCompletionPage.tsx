import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { formatDateJa, todayLocal } from '../../lib/dates';
import { Field, Input, Notice, Select } from '../../app/ui';
import { toggleCompletion } from './completionActions';
import { BOOK_TYPE_LABELS, buildForest, indexForest, itemLabel, leavesOf, pathOf } from './tree';
import { useCurrentScoutGroups, useCurriculumItems } from './useCurriculumData';

/** 細目ごとの履修登録（スマホ）。スカウトをタップすると、選んだ日付で完了／取り消し */
export function ItemCompletionPage() {
  const { itemId = '' } = useParams();
  const items = useCurriculumItems();
  const { troopId, result, fiscalYear, loading } = useCurrentScoutGroups();
  const [date, setDate] = useState(todayLocal);
  const [denId, setDenId] = useState('');
  const node = useMemo(() => (items ? indexForest(buildForest(items)).get(itemId) : undefined), [items, itemId]);
  const completions = useLiveQuery(() => db.completions.where('item_id').equals(itemId).toArray(), [itemId]);
  const byScout = useMemo(
    () => new Map((completions ?? []).filter((c) => c.deleted_at === null).map((c) => [c.scout_id, c])),
    [completions],
  );

  if (!items || loading || !result || !completions) return <p className="text-gray-500">読み込み中…</p>;
  if (!node || !troopId) return <Notice tone="warn">この細目は見つかりません（削除された可能性があります）。</Notice>;

  const path = pathOf(node);
  if (node.children.length > 0) {
    return (
      <div className="space-y-3">
        <Breadcrumb path={path} />
        <h1 className="text-xl font-bold">{itemLabel(node.item)}</h1>
        <Notice>細目を選んでください。</Notice>
        <ul className="space-y-1">
          {leavesOf(node).map((l) => (
            <li key={l.item.id}>
              <Link to={`/curriculum/items/${l.item.id}`} className="block rounded-lg border border-gray-200 bg-white px-3 py-2">
                {itemLabel(l.item)}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const groups = result.groups.filter((g) => !denId || g.den?.id === denId);
  const shown = groups.flatMap((g) => g.scouts);
  const doneShown = shown.filter((s) => byScout.has(s.id)).length;
  const dens = result.groups.flatMap((g) => (g.den ? [g.den] : []));

  return (
    <div className="space-y-3">
      <Breadcrumb path={path} />
      <h1 className="text-xl font-bold">{itemLabel(node.item)}</h1>

      <div className="sticky top-[49px] z-[5] -mx-4 space-y-2 border-b border-gray-200 bg-gray-50/95 px-4 py-2 backdrop-blur">
        <div className="grid grid-cols-2 gap-2">
          <Field label="完了日">
            <Input type="date" value={date} max={todayLocal()} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </Field>
          <Field label="組">
            <Select value={denId} onChange={(e) => setDenId(e.target.value)}>
              <option value="">全員</option>
              {dens.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="text-sm text-gray-600">
          完了 <span className="font-bold text-gray-900">{doneShown}</span> / {shown.length}人
          <span className="ml-2 text-xs">（タップで完了・もう一度タップで取り消し）</span>
        </div>
      </div>

      {result.usedFallback && shown.length > 0 && (
        <Notice tone="warn">{fiscalYear}年度の組・所属が登録されていないため、在籍中の全員を表示しています。</Notice>
      )}
      {shown.length === 0 && <Notice tone="warn">表示するスカウトがいません。</Notice>}

      {groups.map((g) => (
        <section key={g.den?.id ?? 'none'} className="space-y-1">
          {(groups.length > 1 || g.den) && <h2 className="pt-2 text-sm font-bold text-gray-600">{g.den?.name ?? '組未設定'}</h2>}
          <ul className="space-y-1">
            {g.scouts.map((s) => {
              const c = byScout.get(s.id);
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() =>
                      void toggleCompletion({ troopId, scoutId: s.id, itemId: node.item.id, date, existing: c, scoutName: s.name })
                    }
                    className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left active:bg-gray-100 ${
                      c ? 'border-green-600 bg-green-50' : 'border-gray-200 bg-white'
                    }`}
                    aria-pressed={!!c}
                    aria-label={`${s.name}：${c ? `${formatDateJa(c.completed_on)}に完了` : '未完了'}。タップで切り替え`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-base font-medium">{s.name}</span>
                      <span className="block truncate text-xs text-gray-500">{s.name_kana}</span>
                    </span>
                    {c ? (
                      <span className="shrink-0 rounded-lg bg-green-600 px-3 py-1.5 text-sm font-bold text-white">
                        ✓ {formatDateJa(c.completed_on)}
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-lg border border-dashed border-gray-300 px-3 py-1.5 text-sm text-gray-500">
                        未完了
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function Breadcrumb({ path }: { path: { id: string; name: string; book_type: keyof typeof BOOK_TYPE_LABELS }[] }) {
  if (path.length === 0) return null;
  return (
    <nav className="text-xs text-gray-500">
      <Link to={`/curriculum?tab=items&book=${path[0].book_type}`} className="underline">
        {BOOK_TYPE_LABELS[path[0].book_type]}
      </Link>
      {path.slice(0, -1).map((i) => (
        <span key={i.id}> › {i.name}</span>
      ))}
    </nav>
  );
}
