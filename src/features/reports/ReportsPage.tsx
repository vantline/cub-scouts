import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { countPending, getLastSyncedAt } from '../../sync/queries';
import { fiscalYearOf, fiscalYearRange, formatDateJa, todayLocal } from '../../lib/dates';
import { Button, Field, Input, Notice, Select } from '../../app/ui';
import { ACTIVITY_KIND_LABELS } from '../activities/labels';
import { ATTENDANCE_LABELS, type AttendanceStatus } from '../attendance/roster';
import { Segmented } from '../curriculum/CurriculumHomePage';
import { itemLabel, pathOf } from '../curriculum/tree';
import { useMyMember } from '../members/useMyMember';
import { ATTENDANCE_MARKS, buildAttendanceReport, formatRate, type AttendanceReport } from './attendanceReport';
import { buildCurriculumReport, type CurriculumReport } from './curriculumReport';
import { clampPeriod, type ReportFilter } from './scope';
import { useReportData, type ReportData } from './useReportData';

type View = 'attendance' | 'cubbook' | 'challenge';
const VIEWS: [View, string][] = [
  ['attendance', '出欠'],
  ['cubbook', 'カブブック'],
  ['challenge', 'チャレンジ章'],
];

/** 照会（出欠・ブック履修状況）と Excel 出力。PC の広い画面向け（スマホでは横にスクロールする） */
export function ReportsPage() {
  const me = useMyMember();
  const troopId = me.state === 'ok' ? me.member.troop_id : null;
  const startMonth = me.state === 'ok' ? (me.troop?.fiscal_year_start_month ?? 4) : 4;
  const data = useReportData(troopId);
  const [params, setParams] = useSearchParams();

  const currentYear = fiscalYearOf(todayLocal(), startMonth);
  const view: View = (VIEWS.find(([v]) => v === params.get('view'))?.[0] as View) ?? 'attendance';
  const fiscalYear = Number(params.get('fy')) || currentYear;
  const filter: ReportFilter = {
    fiscalYear,
    from: params.get('from') || null,
    to: params.get('to') || null,
    denId: params.get('den') || null,
  };
  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  const [yearStart, yearEnd] = fiscalYearRange(fiscalYear, startMonth);
  const years = useMemo(() => {
    const s = new Set([currentYear]);
    for (const e of data?.enrollments ?? []) if (e.deleted_at === null) s.add(e.fiscal_year);
    for (const a of data?.activities ?? []) if (a.deleted_at === null) s.add(fiscalYearOf(a.held_on, startMonth));
    return [...s].sort((a, b) => b - a);
  }, [data, currentYear, startMonth]);
  const dens = useMemo(
    () =>
      (data?.dens ?? [])
        .filter((d) => d.deleted_at === null && d.fiscal_year === fiscalYear)
        .sort((a, b) => a.sort_order - b.sort_order),
    [data, fiscalYear],
  );

  const reports = useMemo(() => {
    if (!data) return null;
    const common = { ...filter, yearStart, yearEnd, ...data };
    return {
      attendance: buildAttendanceReport(common),
      cubbook: buildCurriculumReport({ ...common, bookType: 'cubbook' }),
      challenge: buildCurriculumReport({ ...common, bookType: 'challenge' }),
    };
    // filter はURLから毎回作るので、中身で比較する
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, fiscalYear, filter.from, filter.to, filter.denId, yearStart, yearEnd]);

  if (me.state === 'loading' || data === undefined) return <p className="text-gray-500">読み込み中…</p>;
  if (!troopId || !data || !reports) return <Notice tone="warn">隊のメンバーとして登録されていません。</Notice>;

  const [from, to] = clampPeriod(yearStart, yearEnd, filter.from, filter.to);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-xl font-bold">照会・Excel出力</h1>
        <ExcelButton
          data={data}
          reports={reports}
          troopName={me.state === 'ok' ? (me.troop?.name ?? '') : ''}
          fiscalYear={fiscalYear}
          from={from}
          to={to}
          denName={dens.find((d) => d.id === filter.denId)?.name ?? null}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:max-w-4xl">
        <Field label="年度">
          <Select value={fiscalYear} onChange={(e) => update({ fy: e.target.value, den: null, from: null, to: null })}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}年度
              </option>
            ))}
          </Select>
        </Field>
        <Field label="組">
          <Select value={filter.denId ?? ''} onChange={(e) => update({ den: e.target.value })}>
            <option value="">全員</option>
            {dens.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="期間（から）">
          <Input type="date" min={yearStart} max={yearEnd} value={filter.from ?? ''} onChange={(e) => update({ from: e.target.value })} />
        </Field>
        <Field label="期間（まで）">
          <Input type="date" min={yearStart} max={yearEnd} value={filter.to ?? ''} onChange={(e) => update({ to: e.target.value })} />
        </Field>
      </div>
      <p className="text-xs text-gray-500">
        {from} 〜 {to}。この端末に同期済みのデータで集計しています。
      </p>

      <div className="max-w-md">
        <Segmented value={view} options={VIEWS} onChange={(v) => update({ view: v })} />
      </div>

      {reports.attendance.usedFallback && (
        <Notice tone="warn">{fiscalYear}年度の組・所属が登録されていないため、在籍中の全員を表示しています。</Notice>
      )}
      {view === 'attendance' && <AttendanceMatrix report={reports.attendance} />}
      {view === 'cubbook' && <CubbookMatrix report={reports.cubbook} />}
      {view === 'challenge' && <ChallengeMatrix report={reports.challenge} />}
    </div>
  );
}

function ExcelButton(props: {
  data: ReportData;
  reports: { attendance: AttendanceReport; cubbook: CurriculumReport; challenge: CurriculumReport };
  troopName: string;
  fiscalYear: number;
  from: string;
  to: string;
  denName: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastSyncedAt = useLiveQuery(() => getLastSyncedAt(db), []);
  const pending = useLiveQuery(() => countPending(db), []);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const [{ buildWorkbook, workbookFileName }, { createXlsx, downloadFile }] = await Promise.all([
        import('./workbook'),
        import('./excel'),
      ]);
      const input = {
        troopName: props.troopName,
        fiscalYear: props.fiscalYear,
        from: props.from,
        to: props.to,
        denName: props.denName,
        exportedAt: new Date(),
        lastSyncedAt: lastSyncedAt ?? null,
        pending: pending ?? 0,
        members: props.data.members,
        ...props.reports,
      };
      downloadFile(await createXlsx(buildWorkbook(input)), workbookFileName(input));
    } catch (e) {
      // オフラインで ExcelJS をまだ読み込んでいないと失敗する
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="text-right">
      <Button onClick={() => void run()} disabled={busy}>
        {busy ? '作成中…' : 'Excelに出力'}
      </Button>
      <div className="mt-1 text-xs text-gray-500">
        最終同期 {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString('ja-JP') : '未同期'}
        {!!pending && <span className="text-amber-700">・未送信 {pending}件</span>}
      </div>
      {error && <div className="mt-1 text-xs text-red-700">Excelを作れませんでした：{error}</div>}
    </div>
  );
}

const th = 'border border-gray-200 bg-gray-100 px-1.5 py-1 text-xs font-medium';
const td = 'border border-gray-200 px-1.5 py-1 text-center';
const stickyCol = 'sticky left-0 z-[1] min-w-32 bg-white text-left';

function MatrixFrame({ children }: { children: ReactNode }) {
  return (
    <div className="max-h-[75dvh] overflow-auto rounded-xl border border-gray-200 bg-white">
      <table className="border-separate border-spacing-0 text-sm">{children}</table>
    </div>
  );
}

function NameCell({ name, kana, den }: { name: string; kana: string; den: string | null }) {
  return (
    <th scope="row" className={`${td} ${stickyCol} font-normal`}>
      <span className="block whitespace-nowrap font-medium" title={kana}>
        {name}
      </span>
      <span className="block text-xs text-gray-500">{den ?? '組未設定'}</span>
    </th>
  );
}

const MARK_STYLE: Record<AttendanceStatus, string> = {
  present: 'text-green-700 font-bold',
  absent_notified: 'text-amber-600',
  absent: 'text-red-600',
};

function AttendanceMatrix({ report }: { report: AttendanceReport }) {
  if (report.rows.length === 0) return <Notice tone="warn">表示するスカウトがいません。</Notice>;
  if (report.activities.length === 0) return <Notice>この期間の活動はありません。</Notice>;
  return (
    <>
      <MatrixFrame>
        <thead className="sticky top-0 z-[2]">
          <tr>
            <th className={`${th} ${stickyCol} bg-gray-100`}>氏名</th>
            {report.activities.map((a) => (
              <th key={a.id} className={`${th} min-w-12`} title={`${formatDateJa(a.held_on)} ${ACTIVITY_KIND_LABELS[a.kind]}：${a.title}`}>
                <span className="block whitespace-nowrap">{formatDateJa(a.held_on)}</span>
                <span className="block max-w-16 truncate font-normal text-gray-500">{a.title}</span>
              </th>
            ))}
            <th className={th}>出席</th>
            <th className={th}>欠席</th>
            <th className={th}>未入力</th>
            <th className={th}>出席率</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => (
            <tr key={row.scout.id}>
              <NameCell name={row.scout.name} kana={row.scout.name_kana} den={row.den?.name ?? null} />
              {report.activities.map((a) => {
                const s = row.cells.get(a.id);
                return (
                  <td key={a.id} className={`${td} ${row.targetIds.has(a.id) ? '' : 'bg-gray-50 text-gray-300'}`} title={s ? ATTENDANCE_LABELS[s] : undefined}>
                    {s ? <span className={MARK_STYLE[s]}>{ATTENDANCE_MARKS[s]}</span> : row.targetIds.has(a.id) ? '' : '－'}
                  </td>
                );
              })}
              <td className={td}>{row.present}</td>
              <td className={td}>{row.absentNotified + row.absent}</td>
              <td className={`${td} ${row.unrecorded ? 'text-amber-700' : ''}`}>{row.unrecorded}</td>
              <td className={`${td} font-medium`}>{formatRate(row.rate)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th className={`${th} ${stickyCol} bg-gray-100`}>出席人数</th>
            {report.activities.map((a) => (
              <td key={a.id} className={`${td} bg-gray-100`}>
                {report.presentByActivity.get(a.id) ?? 0}
              </td>
            ))}
            <td className={`${td} bg-gray-100`} colSpan={4} />
          </tr>
        </tfoot>
      </MatrixFrame>
      <p className="text-xs text-gray-500">
        ○ 出席　△ 欠席（連絡あり）　× 欠席（連絡なし）　空欄 未入力　－ 対象外（他の組の活動）。出席率は対象の活動に対する出席の割合
      </p>
    </>
  );
}

function CubbookMatrix({ report }: { report: CurriculumReport }) {
  if (report.rows.length === 0) return <Notice tone="warn">表示するスカウトがいません。</Notice>;
  if (report.columns.length === 0) return <Notice tone="warn">履修マスタがありません。</Notice>;
  return (
    <>
      <MatrixFrame>
        <thead className="sticky top-0 z-[2]">
          <tr>
            <th rowSpan={2} className={`${th} ${stickyCol} bg-gray-100`}>
              氏名
            </th>
            <th rowSpan={2} className={th}>
              合計
            </th>
            {report.roots.map((root) => (
              <th key={root.item.id} colSpan={countLeaves(report, root.item.id) + 1} className={th}>
                {root.item.name}
              </th>
            ))}
          </tr>
          <tr>
            {report.roots.map((root) => [
              <th key={`${root.item.id}-sum`} className={`${th} bg-gray-200`}>
                進捗
              </th>,
              ...report.columns
                .filter((c) => c.root === root)
                .map((c) => (
                  <th key={c.leaf.item.id} className={`${th} max-w-20 font-normal`} title={pathOf(c.leaf).map(itemLabel).join(' › ')}>
                    <span className="line-clamp-3">{c.leaf.item.code ?? c.leaf.item.name}</span>
                  </th>
                )),
            ])}
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => (
            <tr key={row.scout.id}>
              <NameCell name={row.scout.name} kana={row.scout.name_kana} den={row.den?.name ?? null} />
              <td className={`${td} whitespace-nowrap font-medium`}>
                {row.done}/{row.total}
                <span className="block text-xs text-gray-500">{formatRate(row.rate)}</span>
              </td>
              {report.roots.map((root) => {
                const p = row.roots.get(root.item.id)!;
                return [
                  <td key={`${root.item.id}-sum`} className={`${td} whitespace-nowrap bg-gray-50`}>
                    {p.done}/{p.total}
                    {p.award && <AwardBadge award={p.award} />}
                  </td>,
                  ...report.columns
                    .filter((c) => c.root === root)
                    .map((c) => {
                      const comp = row.completions.get(c.leaf.item.id);
                      return (
                        <td key={c.leaf.item.id} className={`${td} ${comp ? 'bg-green-50 text-green-700' : ''}`} title={comp ? `${formatDateJa(comp.completed_on)} 完了` : undefined}>
                          {comp ? '✓' : ''}
                        </td>
                      );
                    }),
                ];
              })}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th className={`${th} ${stickyCol} bg-gray-100`}>完了人数</th>
            <td className={`${td} bg-gray-100`} />
            {report.roots.map((root) => [
              <td key={`${root.item.id}-sum`} className={`${td} bg-gray-100`} />,
              ...report.columns
                .filter((c) => c.root === root)
                .map((c) => (
                  <td key={c.leaf.item.id} className={`${td} bg-gray-100`}>
                    {report.doneByLeaf.get(c.leaf.item.id) ?? 0}
                  </td>
                )),
            ])}
          </tr>
        </tfoot>
      </MatrixFrame>
      <p className="text-xs text-gray-500">✓ 完了（期間の末日までに完了したもの）。細目にマウスを乗せると名前、✓に乗せると完了日が出ます</p>
    </>
  );
}

const countLeaves = (report: CurriculumReport, rootId: string) => report.columns.filter((c) => c.root.item.id === rootId).length;

function AwardBadge({ award }: { award: { completed_on: string | null; awarded_on: string | null } }) {
  const label = award.awarded_on ? '授与' : award.completed_on ? '修了' : null;
  if (!label) return null;
  const date = award.awarded_on ?? award.completed_on!;
  return (
    <span className="ml-1 rounded bg-blue-800 px-1 text-xs text-white" title={`${label} ${formatDateJa(date)}`}>
      {label}
    </span>
  );
}

function ChallengeMatrix({ report }: { report: CurriculumReport }) {
  if (report.rows.length === 0) return <Notice tone="warn">表示するスカウトがいません。</Notice>;
  if (report.roots.length === 0) return <Notice tone="warn">履修マスタがありません。</Notice>;
  return (
    <>
      <MatrixFrame>
        <thead className="sticky top-0 z-[2]">
          <tr>
            <th className={`${th} ${stickyCol} bg-gray-100`}>氏名</th>
            {report.roots.map((root) => (
              <th key={root.item.id} className={`${th} min-w-20`}>
                {root.item.name}
                {root.item.required_count !== null && (
                  <span className="block font-normal text-gray-500">必要{root.item.required_count}</span>
                )}
              </th>
            ))}
            <th className={th}>修了</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => {
            let awarded = 0;
            const cells = report.roots.map((root) => {
              const p = row.roots.get(root.item.id)!;
              if (p.award?.completed_on || p.award?.awarded_on) awarded++;
              return (
                <td key={root.item.id} className={`${td} whitespace-nowrap ${p.done > 0 ? 'bg-green-50' : ''}`}>
                  {p.done}/{p.total}
                  {p.award && <AwardBadge award={p.award} />}
                </td>
              );
            });
            return (
              <tr key={row.scout.id}>
                <NameCell name={row.scout.name} kana={row.scout.name_kana} den={row.den?.name ?? null} />
                {cells}
                <td className={`${td} font-medium`}>{awarded}</td>
              </tr>
            );
          })}
        </tbody>
      </MatrixFrame>
      <p className="text-xs text-gray-500">完了した細目の数／細目の数。「修了」「授与」は手動で記録したもの</p>
    </>
  );
}
