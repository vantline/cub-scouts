import { MissingBirthDateNotice } from '../scouts/MissingBirthDateNotice';
import { Link } from 'react-router-dom';
import type { Scout } from '../../db/db';
import { Notice } from '../../app/ui';
import { RANK_LABELS, RANKS, type Rank } from './tree';
import { useCurrentScoutGroups } from './useCurriculumData';

/** 表示する年次の順（上の年次から） */
const RANK_ORDER: readonly Rank[] = [...RANKS].reverse();

/**
 * ブック履修の入口。今年度の組ごとに、年次（くま・しか・うさぎ）別にスカウトを並べる。
 * スカウトを選ぶと、そのスカウトの履修を記録する画面へ。
 */
export function CurriculumHomePage() {
  const { result, fiscalYear, loading } = useCurrentScoutGroups();
  if (loading || !result) return <p className="text-gray-500">読み込み中…</p>;
  const empty = result.groups.length === 0;
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">ブックの記録</h1>
      <MissingBirthDateNotice count={result.missingBirthDate} />
      {empty && <Notice tone="warn">表示するスカウトがいません（{fiscalYear}年度に小学3〜5年で在籍しているスカウトが対象です）。</Notice>}
      {result.groups.map((g) => {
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
                      <Link
                        key={s.id}
                        to={`/curriculum/scouts/${s.id}`}
                        className="min-h-10 rounded-full border border-brand-200 bg-brand-50 px-4 py-2 text-sm font-medium text-brand-900 active:bg-brand-100"
                      >
                        {s.name}
                      </Link>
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
