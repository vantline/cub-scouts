import { MissingBirthDateNotice } from '../scouts/MissingBirthDateNotice';
import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { countPending, getLastSyncedAt } from '../../sync/queries';
import { fiscalYearOf, fiscalYearRange, formatDateJa } from '../../lib/dates';
import { Button, Field, Input, Notice, Segmented, Select } from '../../app/ui';
import { activityKindLabel } from '../activities/labels';
import { ATTENDANCE_LABELS, type AttendanceStatus } from '../attendance/roster';
import { displayNo, itemLabel, pathOf, type TreeNode } from '../curriculum/tree';
import { useFiscalYear } from '../fiscalYear/useFiscalYear';
import { useMyMember } from '../members/useMyMember';
import { ATTENDANCE_MARKS, buildAttendanceReport, formatRate, OUTSIDE, type AttendanceReport } from './attendanceReport';
import { buildCurriculumReport, type CurriculumColumn, type CurriculumReport, type CurriculumSection } from './curriculumReport';
import { clampPeriod, type ReportFilter } from './scope';
import { buildCommendationReport, type CommendationReport } from './commendationReport';
import { CommendationTables } from './CommendationTables';
import { useReportData, type ReportData } from './useReportData';

type View = 'attendance' | 'cubbook' | 'challenge' | 'commendation';
const VIEWS: [View, string][] = [
  ['attendance', '出欠'],
  ['cubbook', 'カブブック'],
  ['challenge', 'チャレンジ章'],
  ['commendation', '表彰'],
];

/** 照会（出欠・ブック履修状況）と Excel 出力。PC の広い画面向け（スマホでは横にスクロールする） */
export function ReportsPage() {
  const me = useMyMember();
  const troopId = me.state === 'ok' ? me.member.troop_id : null;
  const startMonth = me.state === 'ok' ? (me.troop?.fiscal_year_start_month ?? 4) : 4;
  const data = useReportData(troopId);
  const [params, setParams] = useSearchParams();

  const { fiscalYear: selectedYear, currentYear, setFiscalYear } = useFiscalYear();
  const view: View = (VIEWS.find(([v]) => v === params.get('view'))?.[0] as View) ?? 'attendance';
  // URL の fy があればそれを、なければトップ画面で選んだ年度を使う
  const fiscalYear = Number(params.get('fy')) || selectedYear;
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
    const s = new Set([currentYear, fiscalYear]);
    for (const e of data?.enrollments ?? []) if (e.deleted_at === null) s.add(e.fiscal_year);
    for (const a of data?.activities ?? []) if (a.deleted_at === null) s.add(fiscalYearOf(a.held_on, startMonth));
    return [...s].sort((a, b) => b - a);
  }, [data, currentYear, fiscalYear, startMonth]);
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
      commendation: buildCommendationReport({ ...common, startMonth }),
    };
    // filter はURLから毎回作るので、中身で比較する
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, fiscalYear, filter.from, filter.to, filter.denId, yearStart, yearEnd, startMonth]);

  if (me.state === 'loading' || data === undefined) return <p className="text-gray-500">読み込み中…</p>;
  if (!troopId || !data || !reports) return <Notice tone="warn">隊のメンバーとして登録されていません。</Notice>;

  const [from, to] = clampPeriod(yearStart, yearEnd, filter.from, filter.to);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-xl font-bold">一覧・Excel出力</h1>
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
          <Select value={fiscalYear} onChange={(e) => {
              // 照会で年度を変えたら、トップ画面の選択も合わせる
              setFiscalYear(Number(e.target.value));
              update({ fy: null, den: null, from: null, to: null });
            }}>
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

      <MissingBirthDateNotice count={reports.attendance.missingBirthDate} />
      {view === 'attendance' && <AttendanceMatrix report={reports.attendance} />}
      {view === 'cubbook' && <CubbookMatrix report={reports.cubbook} />}
      {view === 'challenge' && <ChallengeMatrix report={reports.challenge} />}
      {view === 'commendation' && <CommendationTables report={reports.commendation} scouts={data.scouts} />}
    </div>
  );
}

function ExcelButton(props: {
  data: ReportData;
  reports: { attendance: AttendanceReport; cubbook: CurriculumReport; challenge: CurriculumReport; commendation: CommendationReport };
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
        scouts: props.data.scouts,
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
  late: 'text-teal-700 font-bold',
  early_leave: 'text-sky-700 font-bold',
  excused: 'text-amber-600',
  absent: 'text-red-600',
};

const COUNT_COLUMNS = ['present', 'absent', 'late', 'early_leave', 'excused'] as const;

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
              <th key={a.id} className={`${th} min-w-12`} title={`${formatDateJa(a.held_on)} ${activityKindLabel(a.kind)}：${a.title}`}>
                <span className="block whitespace-nowrap">{formatDateJa(a.held_on)}</span>
                <span className="block max-w-16 truncate font-normal text-gray-500">{a.title}</span>
              </th>
            ))}
            {COUNT_COLUMNS.map((k) => (
              <th key={k} className={th}>
                {ATTENDANCE_LABELS[k]}
              </th>
            ))}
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
                if (s === OUTSIDE) {
                  return (
                    <td key={a.id} className={`${td} bg-gray-50 text-gray-300`} title="対象外（入隊前・休隊／退団後）">
                      ―
                    </td>
                  );
                }
                return (
                  <td key={a.id} className={td} title={s ? ATTENDANCE_LABELS[s] : undefined}>
                    {s && <span className={MARK_STYLE[s]}>{ATTENDANCE_MARKS[s]}</span>}
                  </td>
                );
              })}
              {COUNT_COLUMNS.map((k) => (
                <td key={k} className={td}>
                  {row.counts[k]}
                </td>
              ))}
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
                {report.attendedByActivity.get(a.id) ?? 0}
              </td>
            ))}
            <td className={`${td} bg-gray-100`} colSpan={COUNT_COLUMNS.length + 2} />
          </tr>
          <tr>
            <th className={`${th} ${stickyCol} bg-gray-100`}>出席率</th>
            {report.activities.map((a) => (
              <td key={a.id} className={`${td} bg-gray-100`}>
                {formatRate(report.rateByActivity.get(a.id) ?? null)}
              </td>
            ))}
            <td className={`${td} bg-gray-100`} colSpan={COUNT_COLUMNS.length + 2} />
          </tr>
        </tfoot>
      </MatrixFrame>
      <p className="text-xs text-gray-500">
        {COUNT_COLUMNS.map((k) => `${ATTENDANCE_MARKS[k]} ${ATTENDANCE_LABELS[k]}`).join('　')}　空欄 未入力　― 対象外（入隊前・休隊／退団後）。出席率は（出席・遅刻・早退・公休）÷（対象だった活動の数）。出席人数は遅刻・早退・公休を含み、活動ごとの出席率は 出席人数 ÷ その活動が対象だった人数
      </p>
    </>
  );
}

function CubbookMatrix({ report }: { report: CurriculumReport }) {
  if (report.sections.length === 0) return <Notice tone="warn">表示するスカウトがいません。</Notice>;
  return (
    <div className="space-y-4">
      {report.sections.map((section) => (
        <section key={section.key} className="space-y-1">
          <h2 className="font-bold">
            {section.title}
            <span className="ml-2 text-sm font-normal text-gray-500">{section.rows.length}人</span>
          </h2>
          {!section.rank ? (
            <Notice tone="warn">年度所属に年次（うさぎ・しか・くま）が登録されていないため、細目を表示できません。</Notice>
          ) : section.columns.length === 0 ? (
            <Notice tone="warn">この年次の履修マスタがありません。</Notice>
          ) : null}
          <SectionMatrix section={section} unitHeader={(c) => displayNo(c.unit.item)} award />
        </section>
      ))}
      <p className="text-xs text-gray-500">
        ✓ 完了（期間の末日までに完了したもの）。番号は細目番号で、マウスを乗せると細目の内容、✓に乗せると完了日が出ます。「修了」「授与」は手動で記録した課程の修了
      </p>
    </div>
  );
}

function ChallengeMatrix({ report }: { report: CurriculumReport }) {
  const section = report.sections[0];
  if (!section || section.rows.length === 0) return <Notice tone="warn">表示するスカウトがいません。</Notice>;
  if (section.columns.length === 0) return <Notice tone="warn">履修マスタがありません。</Notice>;
  return (
    <>
      <SectionMatrix section={section} unitHeader={(c) => c.unit.item.name} />
      <p className="text-xs text-gray-500">✓ 取得（期間の末日までに取得したもの）。✓にマウスを乗せると取得日が出ます</p>
    </>
  );
}

/** スカウト × 項目（カブブックは細目、チャレンジ章は課目）。見出しは2段（親 → 項目） */
function SectionMatrix({
  section,
  unitHeader,
  award,
}: {
  section: CurriculumSection;
  unitHeader: (c: CurriculumColumn) => string;
  award?: boolean;
}) {
  const span = (group: TreeNode) => section.columns.filter((c) => c.group === group).length;
  return (
    <MatrixFrame>
      <thead className="sticky top-0 z-[2]">
        <tr>
          <th rowSpan={2} className={`${th} ${stickyCol} bg-gray-100`}>
            氏名
          </th>
          <th rowSpan={2} className={th}>
            合計
          </th>
          {section.groups.map((g) => (
            <th key={g.item.id} colSpan={span(g)} className={`${th} whitespace-nowrap`} title={itemLabel(g.item)}>
              {itemLabel(g.item)}
            </th>
          ))}
        </tr>
        <tr>
          {section.columns.map((c) => (
            <th key={c.unit.item.id} className={`${th} max-w-24 font-normal`} title={pathOf(c.unit).map(itemLabel).join(' › ')}>
              <span className="line-clamp-3">{unitHeader(c)}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {section.rows.map((row) => (
          <tr key={row.scout.id}>
            <NameCell name={row.scout.name} kana={row.scout.name_kana} den={row.den?.name ?? null} />
            <td className={`${td} whitespace-nowrap font-medium`}>
              {row.done}/{row.total}
              <span className="block text-xs text-gray-500">{formatRate(row.rate)}</span>
              {award && row.award && <AwardBadge award={row.award} />}
            </td>
            {section.columns.map((c) => {
              const comp = row.completions.get(c.unit.item.id);
              return (
                <td
                  key={c.unit.item.id}
                  className={`${td} ${comp ? 'bg-green-50 text-green-700' : ''}`}
                  title={comp ? formatDateJa(comp.completed_on) : undefined}
                >
                  {comp ? '✓' : ''}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
      {section.columns.length > 0 && (
        <tfoot>
          <tr>
            <th className={`${th} ${stickyCol} bg-gray-100`}>人数</th>
            <td className={`${td} bg-gray-100`} />
            {section.columns.map((c) => (
              <td key={c.unit.item.id} className={`${td} bg-gray-100`}>
                {section.doneByUnit.get(c.unit.item.id) ?? 0}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </MatrixFrame>
  );
}

function AwardBadge({ award }: { award: { completed_on: string | null; awarded_on: string | null } }) {
  const label = award.awarded_on ? '授与' : award.completed_on ? '修了' : null;
  if (!label) return null;
  const date = award.awarded_on ?? award.completed_on!;
  return (
    <span className="mt-0.5 block rounded bg-brand-700 px-1 text-xs text-white" title={`${label} ${formatDateJa(date)}`}>
      {label}
    </span>
  );
}
