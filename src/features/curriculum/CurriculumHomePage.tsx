import { MissingBirthDateNotice } from '../scouts/MissingBirthDateNotice';
import { Link, useSearchParams } from 'react-router-dom';
import type { Scout } from '../../db/db';
import { Notice } from '../../app/ui';
import { formatDateJa } from '../../lib/dates';
import { STALL_DAYS, type Stall } from './stall';
import { RANK_LABELS, RANKS, type Rank } from './tree';
import { useStalledScouts } from './useCurriculumData';
import { SignChecklistLink } from './SignChecklistPage';

/** 表示する年次の順（上の年次から） */
const RANK_ORDER: readonly Rank[] = [...RANKS].reverse();

/**
 * ブック履修の入口。今年度の組ごとに、年次（くま・しか・うさぎ）別にスカウトを並べる。
 * スカウトを選ぶと、そのスカウトの履修を記録する画面へ。
 * カブブックが STALL_DAYS 日以上進んでいない人には日数を出し、その人だけに絞り込める（URL の stalled=1。ホームの知らせから来る）。
 */
export function CurriculumHomePage() {
  const { result, fiscalYear, loading, stalled, troopId } = useStalledScouts();
  const [params, setParams] = useSearchParams();
  if (loading || !result || !stalled) return <p className="text-gray-500">読み込み中…</p>;
  const onlyStalled = params.get('stalled') === '1' && stalled.size > 0;
  const setOnlyStalled = (on: boolean) => setParams(on ? { stalled: '1' } : {}, { replace: true });

  const groups = result.groups
    .map((g) => ({ ...g, scouts: onlyStalled ? g.scouts.filter((s) => stalled.has(s.id)) : g.scouts }))
    .filter((g) => g.scouts.length > 0);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">ブックの記録</h1>
      {troopId && <SignChecklistLink troopId={troopId} />}
      <MissingBirthDateNotice count={result.missingBirthDate} />
      {stalled.size > 0 && (
        <Notice tone="warn">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              カブブックが{STALL_DAYS}日以上進んでいないスカウトが <strong>{stalled.size}人</strong> います。
            </span>
            <button
              type="button"
              aria-pressed={onlyStalled}
              onClick={() => setOnlyStalled(!onlyStalled)}
              className="min-h-9 rounded-full border border-amber-400 bg-white px-3 text-sm font-medium text-amber-900 active:bg-amber-100"
            >
              {onlyStalled ? '全員を表示' : 'その人だけ表示'}
            </button>
          </div>
          {onlyStalled && <p className="mt-1 text-xs">日数は、今の年次の最後の完了から（まだ完了がなければ年度初めか入隊日から）数えています。</p>}
        </Notice>
      )}
      {result.groups.length === 0 && (
        <Notice tone="warn">表示するスカウトがいません（{fiscalYear}年度に小学3〜5年で在籍しているスカウトが対象です）。</Notice>
      )}
      {groups.map((g) => {
        const byRank = new Map<Rank | null, Scout[]>();
        for (const s of g.scouts) {
          const rank = result.rankByScout.get(s.id) ?? null;
          byRank.set(rank, [...(byRank.get(rank) ?? []), s]);
        }
        const rows = [...RANK_ORDER, null].filter((r) => byRank.has(r));
        return (
          <section key={g.den?.id ?? 'none'} className="rounded-2xl border border-gray-200 bg-white p-3">
            <h2 className="mb-2 font-bold">{g.den?.name ?? '組未設定'}</h2>
            <dl className="space-y-2">
              {rows.map((rank) => (
                <div key={rank ?? 'none'} className="flex items-start gap-2">
                  <dt className="w-14 shrink-0 pt-2 text-sm font-bold text-gray-600">{rank ? RANK_LABELS[rank] : '未設定'}</dt>
                  <dd className="flex min-w-0 flex-1 flex-wrap gap-1">
                    {byRank.get(rank)!.map((s) => (
                      <ScoutChip key={s.id} scout={s} stall={stalled.get(s.id)} detail={onlyStalled} />
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        );
      })}
    </div>
  );
}

function ScoutChip({ scout, stall, detail }: { scout: Scout; stall: Stall | undefined; detail: boolean }) {
  const to = `/curriculum/scouts/${scout.id}`;
  if (!stall) {
    return (
      <Link
        to={to}
        className="min-h-10 rounded-full border border-brand-200 bg-brand-50 px-4 py-2 text-sm font-medium text-brand-900 active:bg-brand-100"
      >
        {scout.name}
      </Link>
    );
  }
  const from = stall.hasCompletion ? `最後の完了 ${formatDateJa(stall.since)}` : `${formatDateJa(stall.since)} から完了なし`;
  return (
    <Link
      to={to}
      aria-label={`${scout.name}：カブブックが${stall.days}日進んでいません（${from}）`}
      className={`min-h-10 border border-amber-400 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-950 active:bg-amber-100 ${detail ? 'rounded-xl' : 'rounded-full'}`}
    >
      {scout.name}
      <span className="ml-1.5 text-xs font-bold text-amber-800">{stall.days}日</span>
      {detail && <span className="ml-1.5 text-xs font-normal text-amber-800">（{from}）</span>}
    </Link>
  );
}
