import { scoutRank } from '../scouts/eligibility';
import { useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Award, type Completion, type Scout } from '../../db/db';
import { saveRow, softDelete } from '../../db/write';
import { fiscalYearOf, formatDateJa, todayLocal } from '../../lib/dates';
import { useFiscalYear } from '../fiscalYear/useFiscalYear';
import { awardId } from '../../lib/uuid';
import { Button, Field, Input, Notice, Segmented, Textarea } from '../../app/ui';
import { toggleCompletion } from './completionActions';
import {
  BOOK_TYPE_LABELS,
  buildForest,
  countProgress,
  displayNo,
  indexAwards,
  itemLabel,
  RANK_LABELS,
  RANKS,
  rankRoot,
  type BookType,
  type Rank,
  type TreeNode,
  unitsOf,
} from './tree';
import { monthlyCumulative } from './progressSeries';
import { ProgressChart } from './ProgressChart';
import { useCurriculumItems } from './useCurriculumData';

type Ctx = {
  scout: Scout;
  done: ReadonlySet<string>;
  byItem: Map<string, Completion>;
  date: string;
  /** 選択中の年度と、隊の年度開始月（チャレンジ章の取得が今年度のものか判定する） */
  fiscalYear: number;
  startMonth: number;
};

/**
 * スカウト1人の履修を記録する。
 * - カブブック：今年度の年次（うさぎ・しか・くま）の細目までを全部開いて表示する。細目をタップで完了。課程の修了は手で記録する
 * - チャレンジ章：分類ごとに課目（＝章）を表示する。課目をタップで取得。細目は名前をタップすると開く
 */
export function ScoutCurriculumPage() {
  const { scoutId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const book: BookType = params.get('book') === 'challenge' ? 'challenge' : 'cubbook';
  const { fiscalYear, startMonth } = useFiscalYear();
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

  if (scout === undefined || !items || !completions || !awards) {
    return <p className="text-gray-500">読み込み中…</p>;
  }
  if (!scout || scout.deleted_at) return <Notice tone="warn">このスカウトは見つかりません。</Notice>;

  // 年次は生年月日と選択中の年度から計算する。小3〜小5 でなければ画面で選ぶ（URL の rank）
  const enrolledRank = scoutRank(scout, fiscalYear);
  const pickedRank = RANKS.find((r) => r === params.get('rank')) ?? 'usagi';
  const rank: Rank = enrolledRank ?? pickedRank;
  const ctx: Ctx = { scout, done: new Set(byItem.keys()), byItem, date, fiscalYear, startMonth };
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };

  return (
    <div className="space-y-3">
      <div>
        <div className="text-sm text-gray-600">
          {scout.name_kana}
          {enrolledRank && `・${RANK_LABELS[enrolledRank]}`}
        </div>
        <h1 className="text-xl font-bold">{scout.name}</h1>
      </div>
      <Segmented
        value={book}
        options={(Object.keys(BOOK_TYPE_LABELS) as BookType[]).map((b) => [b, BOOK_TYPE_LABELS[b]])}
        onChange={(b) => setParam('book', b)}
      />
      <BookProgressChart book={book} units={book === 'cubbook' ? rankUnits(forest, rank) : forest.flatMap(unitsOf)} ctx={ctx} rank={rank} />
      <div className="sticky top-[49px] z-[5] -mx-4 border-b border-gray-200 bg-gray-50/95 px-4 py-2 backdrop-blur">
        <Field label={book === 'cubbook' ? '完了日（これから付ける完了に使う）' : '取得日（これから付ける取得に使う）'}>
          <Input type="date" value={date} max={todayLocal()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
      </div>
      {forest.length === 0 && <Notice tone="warn">履修マスタがまだありません。同期が終わっているか確認してください。</Notice>}
      {book === 'cubbook' ? (
        <>
          {!enrolledRank && (
            <div className="space-y-2">
              <Notice tone="warn">
                {scout.birth_date
                  ? `${fiscalYear}年度は小学3〜5年ではないため、年次が決まりません。`
                  : '生年月日が未入力のため、年次が決まりません。'}
                表示する年次を選んでください。
              </Notice>
              <Segmented value={rank} options={RANKS.map((r) => [r, RANK_LABELS[r]])} onChange={(r) => setParam('rank', r)} />
            </div>
          )}
          <CubbookRank root={rankRoot(forest, rank)} award={awardByItem.get(rankRoot(forest, rank)?.item.id ?? '')} ctx={ctx} />
        </>
      ) : (
        forest.map((cat) => <ChallengeCategory key={cat.item.id} category={cat} ctx={ctx} />)
      )}
    </div>
  );
}

function rankUnits(forest: TreeNode[], rank: Rank): TreeNode[] {
  const root = rankRoot(forest, rank);
  return root ? unitsOf(root) : [];
}

/**
 * 進捗グラフ。カブブックは表示中の年次の細目の完了数、チャレンジ章は取得した章の数を、月末ごとの累計で出す。
 * どちらも年度より前の完了・取得から積み上げる（チャレンジ章は前年度までの取得数が年度初めの値になる）。縦軸の上限はマスタの総数で固定する。
 */
function BookProgressChart({ book, units, ctx, rank }: { book: BookType; units: TreeNode[]; ctx: Ctx; rank: Rank }) {
  if (units.length === 0) return null;
  const dates = units.flatMap((u) => ctx.byItem.get(u.item.id)?.completed_on ?? []);
  const cubbook = book === 'cubbook';
  const { start, points, before } = monthlyCumulative(dates, {
    fiscalYear: ctx.fiscalYear,
    startMonth: ctx.startMonth,
    today: todayLocal(),
    includeBefore: true,
  });
  if (cubbook) {
    return (
      <ProgressChart title={`${RANK_LABELS[rank]}の細目の完了数`} note={`全${units.length}細目`} start={start} points={points} max={units.length} unit="細目" />
    );
  }
  return (
    <ProgressChart
      title="チャレンジ章の取得数（累計）"
      note={`全${units.length}章${before > 0 ? `・前年度までに${before}章` : ''}`}
      start={start}
      points={points}
      max={units.length}
      unit="章"
    />
  );
}

/** カブブック：その年次の 分類 → 課目 → 細目 を全部開いて表示する */
function CubbookRank({ root, award, ctx }: { root: TreeNode | undefined; award: Award | undefined; ctx: Ctx }) {
  if (!root) return null;
  const p = countProgress(root, ctx.done);
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-lg font-bold">{root.item.name}</h2>
        <span className="text-sm text-gray-600">
          細目 {p.done}/{p.total}
        </span>
      </div>
      <AwardEditor key={award?.id ?? 'new'} root={root} scout={ctx.scout} award={award} />
      {root.children.map((cat) => (
        <section key={cat.item.id} className="space-y-2 rounded-2xl border border-gray-200 bg-white p-2">
          <h3 className="px-1 font-bold">{itemLabel(cat.item)}</h3>
          {cat.children.map((subject) => {
            const sp = countProgress(subject, ctx.done);
            return (
              <div key={subject.item.id} className="space-y-1">
                <div className="flex justify-between px-1 text-sm font-bold text-gray-600">
                  <span>{itemLabel(subject.item)}</span>
                  <span className="text-xs font-normal">
                    {sp.done}/{sp.total}
                  </span>
                </div>
                <ul className="space-y-1">
                  {subject.children.map((n) => (
                    <li key={n.item.id}>
                      <CompletionButton node={n} ctx={ctx} pendingLabel="未完了" />
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

/** チャレンジ章：分類ごとに課目を並べる。課目の右のボタンで取得、名前をタップで細目を開く */
function ChallengeCategory({ category, ctx }: { category: TreeNode; ctx: Ctx }) {
  const p = countProgress(category, ctx.done);
  return (
    <section className="space-y-1 rounded-2xl border border-gray-200 bg-white p-2">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="font-bold">{itemLabel(category.item)}</h2>
        <span className="text-xs text-gray-600">
          取得 {p.done}/{p.total}
        </span>
      </div>
      <ul className="space-y-1">
        {category.children.map((subject) => (
          <ChallengeSubject key={subject.item.id} subject={subject} ctx={ctx} />
        ))}
      </ul>
    </section>
  );
}

function ChallengeSubject({ subject, ctx }: { subject: TreeNode; ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  const c = ctx.byItem.get(subject.item.id);
  // 選択中の年度以外（前年度までなど）に取得した章は取り消せない。日付も出さず「取得済み」とだけ出す
  const locked = !!c && fiscalYearOf(c.completed_on, ctx.startMonth) !== ctx.fiscalYear;
  return (
    <li
      className={`rounded-lg border ${
        locked ? 'border-gray-200 bg-gray-100 text-gray-500' : c ? 'border-green-600 bg-green-50' : 'border-gray-200 bg-white'
      }`}
    >
      <div className="flex min-h-11 items-center gap-2 pr-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left"
        >
          <span aria-hidden className="text-gray-400">
            {open ? '▾' : '▸'}
          </span>
          <span className="min-w-0 font-medium">{itemLabel(subject.item)}</span>
        </button>
        {locked ? (
          <span
            aria-label={`${subject.item.name}：${ctx.fiscalYear}年度より前に取得済み（取り消せません）`}
            className="shrink-0 cursor-not-allowed rounded border border-gray-300 bg-gray-200 px-2 py-1 text-xs font-bold text-gray-500"
          >
            取得済み
          </span>
        ) : (
          <StatusButton completion={c} onClick={() => toggle(subject, c, ctx)} pendingLabel="未取得" label={subject.item.name} />
        )}
      </div>
      {open && (
        <ol className="space-y-1 border-t border-gray-100 px-3 py-2 text-sm text-gray-700">
          {subject.children.map((n) => (
            <li key={n.item.id} className="flex gap-2 whitespace-pre-line">
              <span className="shrink-0 text-gray-500">{displayNo(n.item)}</span>
              <span>{n.item.name}</span>
            </li>
          ))}
          {subject.children.length === 0 && <li className="text-gray-500">細目がありません</li>}
        </ol>
      )}
    </li>
  );
}

const toggle = (node: TreeNode, existing: Completion | undefined, ctx: Ctx) =>
  void toggleCompletion({
    troopId: ctx.scout.troop_id,
    scoutId: ctx.scout.id,
    itemId: node.item.id,
    date: ctx.date,
    existing,
    scoutName: ctx.scout.name,
  });

/** 行全体をタップして完了を切り替える（カブブックの細目） */
function CompletionButton({ node, ctx, pendingLabel }: { node: TreeNode; ctx: Ctx; pendingLabel: string }) {
  const c = ctx.byItem.get(node.item.id);
  return (
    <button
      type="button"
      onClick={() => toggle(node, c, ctx)}
      aria-pressed={!!c}
      className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left active:bg-gray-100 ${
        c ? 'border-green-600 bg-green-50' : 'border-gray-200 bg-white'
      }`}
    >
      <span className="min-w-0 whitespace-pre-line text-sm">{itemLabel(node.item)}</span>
      <StatusChip completion={c} pendingLabel={pendingLabel} />
    </button>
  );
}

function StatusChip({ completion, pendingLabel }: { completion: Completion | undefined; pendingLabel: string }) {
  return completion ? (
    <span className="shrink-0 rounded bg-green-600 px-2 py-1 text-xs font-bold text-white">✓ {formatDateJa(completion.completed_on)}</span>
  ) : (
    <span className="shrink-0 rounded border border-dashed border-gray-300 px-2 py-1 text-xs text-gray-500">{pendingLabel}</span>
  );
}

function StatusButton(props: { completion: Completion | undefined; onClick: () => void; pendingLabel: string; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={!!props.completion}
      aria-label={`${props.label}：${props.completion ? '取得済み。タップで取り消し' : '未取得。タップで取得'}`}
      onClick={props.onClick}
      className="shrink-0 py-1 active:opacity-70"
    >
      <StatusChip completion={props.completion} pendingLabel={props.pendingLabel} />
    </button>
  );
}

/** 課程（年次）の修了（修了日・授与日）を手で記録する。細目の完了数からの自動判定はしない */
function AwardEditor({ root, scout, award }: { root: TreeNode; scout: Scout; award: Award | undefined }) {
  const [editing, setEditing] = useState(false);
  const [completedOn, setCompletedOn] = useState(award?.completed_on ?? '');
  const [awardedOn, setAwardedOn] = useState(award?.awarded_on ?? '');
  const [note, setNote] = useState(award?.note ?? '');
  const label = `${root.item.name}課程の修了`;

  if (!editing) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg bg-gray-100 px-3 py-2 text-sm">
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
    if (!award || !window.confirm(`${scout.name}さんの「${label}」の記録を取り消しますか？`)) return;
    await softDelete('awards', award.id);
  };

  return (
    <div className="space-y-2 rounded-lg bg-gray-100 p-3">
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
