import { Link } from 'react-router-dom';
import { formatDateJa } from '../../lib/dates';
import { useFiscalYear } from '../fiscalYear/useFiscalYear';
import { COMMENDATION_KIND_LABELS } from './commendations';
import { useYearCommendations } from './useYearCommendations';

/** スカウトの詳細：選択中の年度に受けた賞（個人賞・組賞） */
export function ScoutCommendations({ scoutId, troopId }: { scoutId: string; troopId: string }) {
  const { fiscalYear, startMonth } = useFiscalYear();
  const awards = useYearCommendations(troopId, fiscalYear, startMonth);
  if (!awards) return null;
  const mine = awards.entries.filter((e) => e.recipients.includes(scoutId));
  const count = awards.byScout.get(scoutId);
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-bold text-gray-500">
        {fiscalYear}年度の表彰{count ? `（個人賞 ${count.individual}・組賞 ${count.den}）` : ''}
      </h2>
      {mine.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 px-3 py-4 text-center text-sm text-gray-500">まだ受賞していません</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {mine.map((e) => (
            <li key={e.commendation.id}>
              <Link to={`/activities/${e.activity.id}/attendance`} className="flex items-center gap-2 px-3 py-2 active:bg-gray-50">
                <span className="w-20 shrink-0 text-sm text-gray-600">{formatDateJa(e.activity.held_on)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{e.commendation.title}</span>
                  <span className="block truncate text-xs text-gray-500">
                    {COMMENDATION_KIND_LABELS[e.commendation.kind]}
                    {e.den && `（${e.den.name}）`}・{e.activity.title}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
