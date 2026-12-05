import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Scout } from '../../db/db';
import { formatDateJa } from '../../lib/dates';
import { Notice, Segmented } from '../../app/ui';
import { COMMENDATION_KIND_LABELS, summarizeTitles } from '../commendations/commendations';
import type { CommendationReport } from './commendationReport';

type Order = 'roster' | 'fewest' | 'most';
const ORDERS: [Order, string][] = [
  ['roster', '組の順'],
  ['fewest', '少ない順'],
  ['most', '多い順'],
];

const th = 'border-b border-gray-200 bg-gray-100 px-2 py-1.5 text-left text-xs font-medium text-gray-600';
const td = 'border-b border-gray-100 px-2 py-1.5';
const num = `${td} text-center tabular-nums`;

/** 照会の「表彰」：スカウト別・組別の受賞数と明細 */
export function CommendationTables({ report, scouts }: { report: CommendationReport; scouts: Scout[] }) {
  const [order, setOrder] = useState<Order>('roster');
  const nameOf = new Map(scouts.map((s) => [s.id, s.name]));
  const rows = [...report.scoutRows];
  if (order !== 'roster') {
    // 同じ数なら組の順のまま（安定ソート）
    rows.sort((a, b) => (order === 'fewest' ? a.counts.total - b.counts.total : b.counts.total - a.counts.total));
  }
  const zero = report.scoutRows.filter((r) => r.counts.total === 0).length;

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">
            スカウト別
            {zero > 0 && <span className="ml-2 text-sm font-normal text-amber-800">まだ受賞していない人 {zero}人</span>}
          </h2>
          <div className="w-64">
            <Segmented value={order} options={ORDERS} onChange={setOrder} />
          </div>
        </div>
        {rows.length === 0 ? (
          <Notice tone="warn">表示するスカウトがいません。</Notice>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>組</th>
                  <th className={th}>氏名</th>
                  <th className={`${th} text-center`}>個人賞</th>
                  <th className={`${th} text-center`}>組賞</th>
                  <th className={`${th} text-center`}>合計</th>
                  <th className={th}>受けた賞</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.scout.id} className={r.counts.total === 0 ? 'bg-amber-50' : ''}>
                    <td className={`${td} whitespace-nowrap text-gray-600`}>{r.den?.name ?? '組未設定'}</td>
                    <td className={`${td} whitespace-nowrap font-medium`}>
                      <Link to={`/admin/scouts/${r.scout.id}`} className="hover:underline">
                        {r.scout.name}
                      </Link>
                    </td>
                    <td className={num}>{r.counts.individual}</td>
                    <td className={num}>{r.counts.den}</td>
                    <td className={`${num} font-bold`}>{r.counts.total}</td>
                    <td className={`${td} text-gray-700`}>{summarizeTitles(r.counts.titles)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-bold">組別（組賞の数）</h2>
        {report.denRows.length === 0 ? (
          <Notice>この年度の組はありません。</Notice>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white lg:max-w-3xl">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>組</th>
                  <th className={`${th} text-center`}>組賞</th>
                  <th className={th}>受けた賞</th>
                </tr>
              </thead>
              <tbody>
                {report.denRows.map((r) => (
                  <tr key={r.den.id}>
                    <td className={`${td} whitespace-nowrap font-medium`}>{r.den.name}</td>
                    <td className={`${num} font-bold`}>{r.count}</td>
                    <td className={`${td} text-gray-700`}>{summarizeTitles(r.titles)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-bold">明細</h2>
        {report.entries.length === 0 ? (
          <Notice>この期間の表彰はありません。</Notice>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>日付</th>
                  <th className={th}>活動</th>
                  <th className={th}>種類</th>
                  <th className={th}>賞の名前</th>
                  <th className={th}>受賞</th>
                </tr>
              </thead>
              <tbody>
                {report.entries.map((e) => (
                  <tr key={e.commendation.id}>
                    <td className={`${td} whitespace-nowrap`}>{formatDateJa(e.activity.held_on)}</td>
                    <td className={td}>
                      <Link to={`/activities/${e.activity.id}/attendance`} className="hover:underline">
                        {e.activity.title}
                      </Link>
                    </td>
                    <td className={`${td} whitespace-nowrap`}>{COMMENDATION_KIND_LABELS[e.commendation.kind]}</td>
                    <td className={`${td} font-medium`}>{e.commendation.title}</td>
                    <td className={`${td} text-gray-700`}>
                      {e.commendation.kind === 'den' && `${e.den?.name ?? '（削除された組）'}：`}
                      {e.recipients.map((id) => nameOf.get(id) ?? '（不明）').join('・') || '（出席者なし）'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
