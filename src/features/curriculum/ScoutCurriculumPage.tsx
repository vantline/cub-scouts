import { useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Award, type Completion, type Scout } from '../../db/db';
import { saveRow, softDelete } from '../../db/write';
import { formatDateJa, todayLocal } from '../../lib/dates';
import { awardId } from '../../lib/uuid';
import { Button, Field, Input, Notice, Textarea } from '../../app/ui';
import { Segmented } from './CurriculumHomePage';
import { toggleCompletion } from './completionActions';
import {
  BOOK_TYPE_LABELS,
  buildForest,
  countProgress,
  indexAwards,
  itemLabel,
  type BookType,
  type TreeNode,
} from './tree';
import { useCurriculumItems } from './useCurriculumData';

/** スカウト1人の履修状況。細目の完了と、章・課程の修了（手動で記録）を付ける */
export function ScoutCurriculumPage() {
  const { scoutId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const book: BookType = params.get('book') === 'challenge' ? 'challenge' : 'cubbook';
  const scout = useLiveQuery(async () => (await db.scouts.get(scoutId)) ?? null, [scoutId]);
  const items = useCurriculumItems();
  const completions = useLiveQuery(() => db.completions.where('scout_id').equals(scoutId).toArray(), [scoutId]);
  const awards = useLiveQuery(() => db.awards.where('scout_id').equals(scoutId).toArray(), [scoutId]);
  const [date, setDate] = useState(todayLocal);

  const forest = useMemo(() => (items ? buildForest(items, { bookType: book, date: todayLocal() }) : []), [items, book]);
  const byItem = useMemo(
    () => new Map((completions ?? []).filter((c) => c.deleted_at === null).map((c) => [c.item_id, c])),
    [completions],
  );
  const awardByItem = useMemo(() => indexAwards(awards ?? []), [awards]);

  if (scout === undefined || !items || !completions || !awards) return <p className="text-gray-500">読み込み中…</p>;
  if (!scout || scout.deleted_at) return <Notice tone="warn">このスカウトは見つかりません。</Notice>;

  const done = new Set(byItem.keys());
  return (
    <div className="space-y-3">
      <div>
        <div className="text-sm text-gray-600">{scout.name_kana}</div>
        <h1 className="text-xl font-bold">{scout.name}</h1>
      </div>
      <Segmented
        value={book}
        options={(Object.keys(BOOK_TYPE_LABELS) as BookType[]).map((b) => [b, BOOK_TYPE_LABELS[b]])}
        onChange={(b) => setParams({ book: b }, { replace: true })}
      />
      <div className="sticky top-[49px] z-[5] -mx-4 border-b border-gray-200 bg-gray-50/95 px-4 py-2 backdrop-blur">
        <Field label="完了日（これから付ける完了に使う）">
          <Input type="date" value={date} max={todayLocal()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
      </div>
      {forest.length === 0 && <Notice tone="warn">履修マスタがまだありません。</Notice>}
      {forest.map((root) => (
        <RootCard
          key={root.item.id}
          root={root}
          scout={scout}
          done={done}
          byItem={byItem}
          award={awardByItem.get(root.item.id)}
          date={date}
        />
      ))}
    </div>
  );
}

function RootCard(props: {
  root: TreeNode;
  scout: Scout;
  done: ReadonlySet<string>;
  byItem: Map<string, Completion>;
  award: Award | undefined;
  date: string;
}) {
  const { root, done } = props;
  const p = countProgress(root, done);
  return (
    <details className="rounded-xl border border-gray-200 bg-white">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 px-3 py-2">
        <span className="font-bold">{itemLabel(root.item)}</span>
        <span className="flex shrink-0 items-center gap-2 text-xs">
          {props.award && (
            <span className="rounded bg-blue-800 px-2 py-0.5 font-bold text-white">
              {props.award.awarded_on ? '授与済' : props.award.completed_on ? '修了' : '記録あり'}
            </span>
          )}
          <span className="text-gray-600">
            {p.done}/{p.total}
            {root.item.required_count !== null && `（必要${root.item.required_count}）`}
          </span>
        </span>
      </summary>
      <div className="space-y-3 border-t border-gray-100 px-2 py-2">
        <LeafList nodes={root.children.length ? root.children : [root]} {...props} />
        <AwardEditor key={props.award?.id ?? 'new'} root={root} scout={props.scout} award={props.award} />
      </div>
    </details>
  );
}

function LeafList({
  nodes,
  scout,
  done,
  byItem,
  date,
}: {
  nodes: TreeNode[];
  scout: Scout;
  done: ReadonlySet<string>;
  byItem: Map<string, Completion>;
  date: string;
}) {
  return (
    <ul className="space-y-1">
      {nodes.map((n) => {
        if (n.children.length > 0) {
          const p = countProgress(n, done);
          return (
            <li key={n.item.id}>
              <div className="flex justify-between px-1 pt-1 text-sm font-bold text-gray-600">
                <span>{itemLabel(n.item)}</span>
                <span className="text-xs font-normal">
                  {p.done}/{p.total}
                </span>
              </div>
              <LeafList nodes={n.children} scout={scout} done={done} byItem={byItem} date={date} />
            </li>
          );
        }
        const c = byItem.get(n.item.id);
        return (
          <li key={n.item.id}>
            <button
              type="button"
              onClick={() =>
                void toggleCompletion({
                  troopId: scout.troop_id,
                  scoutId: scout.id,
                  itemId: n.item.id,
                  date,
                  existing: c,
                  scoutName: scout.name,
                })
              }
              aria-pressed={!!c}
              className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left active:bg-gray-100 ${
                c ? 'border-green-600 bg-green-50' : 'border-gray-200 bg-white'
              }`}
            >
              <span className="min-w-0">{itemLabel(n.item)}</span>
              {c ? (
                <span className="shrink-0 rounded bg-green-600 px-2 py-1 text-xs font-bold text-white">
                  ✓ {formatDateJa(c.completed_on)}
                </span>
              ) : (
                <span className="shrink-0 rounded border border-dashed border-gray-300 px-2 py-1 text-xs text-gray-500">未完了</span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** 章・課程の修了（修了日・授与日）を手で記録する。細目の完了数からの自動判定はしない */
function AwardEditor({ root, scout, award }: { root: TreeNode; scout: Scout; award: Award | undefined }) {
  const [editing, setEditing] = useState(false);
  const [completedOn, setCompletedOn] = useState(award?.completed_on ?? '');
  const [awardedOn, setAwardedOn] = useState(award?.awarded_on ?? '');
  const [note, setNote] = useState(award?.note ?? '');
  const label = root.item.book_type === 'challenge' ? '章の修了' : '課程の修了';

  if (!editing) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2 text-sm">
        <span>
          {label}：
          {award ? (
            <>
              修了 {award.completed_on ? formatDateJa(award.completed_on) : '―'}・授与{' '}
              {award.awarded_on ? formatDateJa(award.awarded_on) : '―'}
              {award.note && <span className="block text-xs text-gray-600">{award.note}</span>}
            </>
          ) : (
            <span className="text-gray-500">未記録</span>
          )}
        </span>
        <Button variant="secondary" className="shrink-0 text-sm" onClick={() => setEditing(true)}>
          {award ? '修正' : '記録する'}
        </Button>
      </div>
    );
  }

  const save = async () => {
    await saveRow('awards', {
      id: awardId(scout.id, root.item.id),
      troop_id: scout.troop_id,
      scout_id: scout.id,
      item_id: root.item.id,
      completed_on: completedOn || null,
      awarded_on: awardedOn || null,
      note: note.trim() || null,
    });
    setEditing(false);
  };
  const clear = async () => {
    if (!award || !window.confirm(`${scout.name}さんの「${root.item.name}」の修了記録を取り消しますか？`)) return;
    await softDelete('awards', award.id);
  };

  return (
    <div className="space-y-2 rounded-lg bg-gray-50 p-3">
      <div className="text-sm font-bold">{label}を記録</div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="修了日">
          <Input type="date" value={completedOn} onChange={(e) => setCompletedOn(e.target.value)} />
        </Field>
        <Field label="授与日">
          <Input type="date" value={awardedOn} onChange={(e) => setAwardedOn(e.target.value)} />
        </Field>
      </div>
      <Field label="メモ">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void save()} disabled={!completedOn && !awardedOn}>
          保存
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setCompletedOn(award?.completed_on ?? '');
            setAwardedOn(award?.awarded_on ?? '');
            setNote(award?.note ?? '');
            setEditing(false);
          }}
        >
          やめる
        </Button>
        {award && (
          <Button variant="danger" className="ml-auto" onClick={() => void clear()}>
            記録を取り消す
          </Button>
        )}
      </div>
    </div>
  );
}
