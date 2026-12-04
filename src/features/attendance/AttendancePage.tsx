import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Activity } from '../../db/db';
import { saveRow, saveRows } from '../../db/write';
import { fiscalYearOf, formatDateJa } from '../../lib/dates';
import { attendanceId } from '../../lib/uuid';
import { Button, Notice } from '../../app/ui';
import { ACTIVITY_KIND_LABELS } from '../activities/labels';
import { useMyMember } from '../members/useMyMember';
import { ATTENDANCE_LABELS, buildRoster, nextStatus, type AttendanceStatus, type RosterRow } from './roster';

const STATUS_STYLE: Record<AttendanceStatus | 'none', string> = {
  present: 'bg-green-600 text-white border-green-600',
  absent_notified: 'bg-amber-400 text-amber-950 border-amber-400',
  absent: 'bg-red-600 text-white border-red-600',
  none: 'bg-white text-gray-500 border-gray-300 border-dashed',
};

const SHORT_LABEL: Record<AttendanceStatus | 'none', string> = {
  present: '出席',
  absent_notified: '欠席・連絡あり',
  absent: '欠席・連絡なし',
  none: '未入力',
};

/** 出欠登録（スマホ）。タップで 出席 → 欠席（連絡あり） → 欠席（連絡なし） と切り替わる */
export function AttendancePage() {
  const { id = '' } = useParams();
  const me = useMyMember();
  const activity = useLiveQuery(async () => (await db.activities.get(id)) ?? null, [id]);

  if (me.state !== 'ok' || activity === undefined) return <p className="text-gray-500">読み込み中…</p>;
  if (!activity || activity.deleted_at) {
    return <Notice tone="warn">この活動は見つかりません（削除された可能性があります）。</Notice>;
  }
  return <AttendanceSheet activity={activity} startMonth={me.troop?.fiscal_year_start_month ?? 4} />;
}

function AttendanceSheet({ activity, startMonth }: { activity: Activity; startMonth: number }) {
  const fiscalYear = fiscalYearOf(activity.held_on, startMonth);
  const data = useLiveQuery(async () => {
    const [scouts, enrollments, dens, attendances] = await Promise.all([
      db.scouts.where('troop_id').equals(activity.troop_id).toArray(),
      db.enrollments.where('fiscal_year').equals(fiscalYear).toArray(),
      db.dens.where('fiscal_year').equals(fiscalYear).toArray(),
      db.attendances.where('activity_id').equals(activity.id).toArray(),
    ]);
    return {
      scouts,
      enrollments: enrollments.filter((e) => e.troop_id === activity.troop_id),
      dens: dens.filter((d) => d.troop_id === activity.troop_id),
      attendances,
    };
  }, [activity.id, activity.troop_id, fiscalYear]);

  const roster = useMemo(
    () => (data ? buildRoster({ activity, fiscalYear, ...data }) : null),
    [data, activity, fiscalYear],
  );
  const [bulkBusy, setBulkBusy] = useState(false);
  const targetDen = data?.dens.find((d) => d.id === activity.target_den_id);

  const record = (row: RosterRow, status: AttendanceStatus) =>
    saveRow('attendances', {
      id: attendanceId(activity.id, row.scout.id),
      troop_id: activity.troop_id,
      activity_id: activity.id,
      scout_id: row.scout.id,
      status,
      note: row.attendance?.note ?? null,
    });

  const markAllPresent = async () => {
    if (!roster) return;
    const targets = roster.rows.filter((r) => r.status === null);
    setBulkBusy(true);
    await saveRows(
      'attendances',
      targets.map((row) => ({
        id: attendanceId(activity.id, row.scout.id),
        troop_id: activity.troop_id,
        activity_id: activity.id,
        scout_id: row.scout.id,
        status: 'present' as const,
        note: null,
      })),
    );
    setBulkBusy(false);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-sm text-gray-600">
            {formatDateJa(activity.held_on)}・{ACTIVITY_KIND_LABELS[activity.kind]}
            {activity.target_den_id ? `・${targetDen?.name ?? '組'}` : '・隊全体'}
          </div>
          <h1 className="text-xl font-bold">{activity.title}</h1>
        </div>
        <Link to={`/activities/${activity.id}/edit`} className="shrink-0 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm">
          編集
        </Link>
      </div>

      {!roster ? (
        <p className="text-gray-500">読み込み中…</p>
      ) : (
        <>
          <div className="sticky top-[49px] z-[5] -mx-4 space-y-2 border-b border-gray-200 bg-gray-50/95 px-4 py-2 backdrop-blur">
            <div className="grid grid-cols-4 gap-1 text-center text-xs">
              {(['present', 'absent_notified', 'absent', 'none'] as const).map((k) => (
                <div key={k} className={`rounded-md border px-1 py-1 ${STATUS_STYLE[k]}`}>
                  <div className="font-bold">{roster.counts[k]}</div>
                  <div>{SHORT_LABEL[k]}</div>
                </div>
              ))}
            </div>
            <Button className="w-full" onClick={markAllPresent} disabled={bulkBusy || roster.counts.none === 0}>
              {roster.counts.none === 0 ? '全員入力済み' : `未入力の ${roster.counts.none} 人を出席にする`}
            </Button>
          </div>

          {roster.usedFallback && roster.rows.length > 0 && (
            <Notice tone="warn">
              {fiscalYear}年度の組・所属が登録されていないため、在籍中の全員を表示しています。
            </Notice>
          )}
          {roster.rows.length === 0 && (
            <Notice tone="warn">表示するスカウトがいません。スカウトや年度所属が登録されているか確認してください。</Notice>
          )}

          {roster.groups.map((g) => (
            <section key={g.den?.id ?? 'none'} className="space-y-1">
              {(roster.groups.length > 1 || g.den) && (
                <h2 className="pt-2 text-sm font-bold text-gray-600">{g.den?.name ?? '組未設定'}</h2>
              )}
              <ul className="space-y-1">
                {g.rows.map((row) => (
                  <li key={row.scout.id}>
                    <button
                      type="button"
                      onClick={() => void record(row, nextStatus(row.status))}
                      className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2 text-left active:bg-gray-100"
                      aria-label={`${row.scout.name}：${row.status ? ATTENDANCE_LABELS[row.status] : '未入力'}。タップで切り替え`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-base font-medium">{row.scout.name}</span>
                        <span className="block truncate text-xs text-gray-500">{row.scout.name_kana}</span>
                      </span>
                      <span
                        className={`shrink-0 rounded-lg border px-3 py-1.5 text-sm font-bold ${STATUS_STYLE[row.status ?? 'none']}`}
                      >
                        {SHORT_LABEL[row.status ?? 'none']}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
