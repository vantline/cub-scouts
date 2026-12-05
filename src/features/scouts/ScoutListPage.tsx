import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Den, type Scout } from '../../db/db';
import { Input, Notice } from '../../app/ui';
import { RANK_LABELS } from '../curriculum/tree';
import { useFiscalYear } from '../fiscalYear/useFiscalYear';
import { useMyMember } from '../members/useMyMember';
import { useYearCommendations } from '../commendations/useYearCommendations';
import {
  compareByGradeKana,
  gradeLabel,
  isCurrentlyOnRoster,
  normalizeScoutStatus,
  rankForGrade,
  schoolGrade,
  SCOUT_STATUS_LABELS,
  type ScoutStatus,
} from './eligibility';

type View = 'roster' | ScoutStatus | 'all';
const VIEWS: [View, string][] = [
  ['roster', '名簿'],
  ['suspended', '休隊'],
  ['left', '退団'],
  ['all', 'すべて'],
];

/** スカウトの一覧（全リーダーが閲覧できる。登録・編集は admin だけ） */
export function ScoutListPage() {
  const me = useMyMember();
  const troopId = me.state === 'ok' ? me.member.troop_id : null;
  const { fiscalYear, startMonth } = useFiscalYear();
  const awards = useYearCommendations(troopId, fiscalYear, startMonth);
  const [params, setParams] = useSearchParams();
  const view: View = (VIEWS.find(([v]) => v === params.get('view'))?.[0] ?? 'roster') as View;
  const q = params.get('q') ?? '';

  const data = useLiveQuery(async () => {
    if (!troopId) return null;
    const [scouts, dens, enrollments] = await Promise.all([
      db.scouts.where('troop_id').equals(troopId).toArray(),
      db.dens.where('fiscal_year').equals(fiscalYear).toArray(),
      db.enrollments.where('fiscal_year').equals(fiscalYear).toArray(),
    ]);
    const densById = new Map(dens.filter((d) => d.troop_id === troopId && d.deleted_at === null).map((d) => [d.id, d]));
    const denByScout = new Map<string, Den>();
    for (const e of enrollments) {
      const d = e.troop_id === troopId && e.deleted_at === null && e.den_id ? densById.get(e.den_id) : undefined;
      if (d) denByScout.set(e.scout_id, d);
    }
    return { scouts: scouts.filter((s) => s.deleted_at === null), denByScout };
  }, [troopId, fiscalYear]);

  const filtered = useMemo(() => {
    if (!data) return null;
    const needle = q.trim();
    const match = (s: Scout) => !needle || s.name.includes(needle) || s.name_kana.includes(needle);
    // 年次（学年の高い順）→ ふりがな順。組は関係なし
    const sorted = data.scouts.filter(match).sort(compareByGradeKana(fiscalYear));
    if (view === 'roster') {
      return {
        main: sorted.filter((s) => isCurrentlyOnRoster(s, fiscalYear)),
        outside: sorted.filter((s) => normalizeScoutStatus(s.status) === 'active' && !isCurrentlyOnRoster(s, fiscalYear)),
      };
    }
    return { main: view === 'all' ? sorted : sorted.filter((s) => normalizeScoutStatus(s.status) === view), outside: [] };
  }, [data, q, view, fiscalYear]);

  if (me.state !== 'ok' || !data || !filtered) return <p className="text-gray-500">読み込み中…</p>;

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">スカウト</h1>
        {me.isAdmin && (
          <Link
            to="/admin/scouts/new"
            className="inline-flex min-h-10 items-center rounded-full border border-brand-700 bg-white px-4 font-medium text-brand-700 active:bg-brand-50"
          >
            ＋ スカウトを登録
          </Link>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {VIEWS.map(([v, label]) => (
          <button
            key={v}
            type="button"
            onClick={() => setParam('view', v === 'roster' ? '' : v)}
            className={`min-h-10 rounded-full px-4 text-sm font-medium ${
              v === view ? 'bg-brand-700 text-white' : 'border border-gray-300 bg-white text-gray-700'
            }`}
          >
            {label}
          </button>
        ))}
        <div className="min-w-40 flex-1">
          <Input type="search" placeholder="名前・ふりがなで検索" value={q} onChange={(e) => setParam('q', e.target.value)} />
        </div>
      </div>

      {view === 'roster' && (
        <p className="text-sm text-gray-600">
          {fiscalYear}年度に小学3〜5年で在籍しているスカウト（組・年次は{fiscalYear}年度。年度はホームで選ぶ）
        </p>
      )}

      <ScoutRows scouts={filtered.main} fiscalYear={fiscalYear} denByScout={data.denByScout} awardCount={(id) => awards?.byScout.get(id)?.total ?? 0} empty="該当するスカウトはいません" />

      {filtered.outside.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-bold text-gray-500">名簿の対象外（在籍）</h2>
          <ScoutRows scouts={filtered.outside} fiscalYear={fiscalYear} denByScout={data.denByScout} awardCount={(id) => awards?.byScout.get(id)?.total ?? 0} showReason />
        </section>
      )}
      {!me.isAdmin && <Notice>スカウトの登録・編集は管理者（隊長など）が行います。</Notice>}
    </div>
  );
}

function ScoutRows({
  scouts,
  fiscalYear,
  denByScout,
  awardCount,
  empty,
  showReason,
}: {
  scouts: Scout[];
  fiscalYear: number;
  denByScout: Map<string, Den>;
  /** 選択中の年度の受賞数（個人賞＋組賞） */
  awardCount: (scoutId: string) => number;
  empty?: string;
  showReason?: boolean;
}) {
  if (scouts.length === 0) {
    return empty ? (
      <p className="rounded-xl border border-dashed border-gray-300 px-3 py-4 text-center text-sm text-gray-500">{empty}</p>
    ) : null;
  }
  return (
    <ul className="divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200 bg-white">
      {scouts.map((s) => {
        const grade = schoolGrade(s.birth_date, fiscalYear);
        const rank = rankForGrade(grade);
        const status = normalizeScoutStatus(s.status);
        const den = denByScout.get(s.id);
        return (
          <li key={s.id}>
            <Link to={`/admin/scouts/${s.id}`} className="flex items-center gap-3 px-3 py-2.5 active:bg-gray-50">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{s.name}</span>
                <span className="block truncate text-xs text-gray-500">{s.name_kana}</span>
              </span>
              <span className="flex shrink-0 flex-wrap items-center justify-end gap-1 text-xs">
                {showReason && !s.birth_date ? (
                  <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-800">生年月日が未入力</span>
                ) : (
                  <span className="rounded bg-gray-100 px-1.5 py-0.5 text-gray-700">
                    {gradeLabel(grade)}
                    {rank && `・${RANK_LABELS[rank]}`}
                  </span>
                )}
                {den && <span className="rounded bg-brand-100 px-1.5 py-0.5 text-brand-800">{den.name}</span>}
                {awardCount(s.id) > 0 && (
                  <span className="rounded bg-bark-100 px-1.5 py-0.5 text-bark-900">賞 {awardCount(s.id)}</span>
                )}
                {status !== 'active' && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">
                    {SCOUT_STATUS_LABELS[status]}
                    {s.left_on && `（${s.left_on}）`}
                  </span>
                )}
              </span>
              <span aria-hidden className="text-gray-400">
                ›
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
