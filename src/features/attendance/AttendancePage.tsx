import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Activity } from '../../db/db';
import { saveRow, saveRows } from '../../db/write';
import { fiscalYearOf, formatDateJa, todayLocal } from '../../lib/dates';
import { attendanceId } from '../../lib/uuid';
import { Button, Notice } from '../../app/ui';
import { activityKindLabel } from '../activities/labels';
import { useMyMember } from '../members/useMyMember';
import { CommendationSection } from '../commendations/CommendationSection';
import { MissingBirthDateNotice } from '../scouts/MissingBirthDateNotice';
import { ATTENDANCE_LABELS, buildRoster, type AttendanceStatus, type RosterRow } from './roster';

/** 選ばれているときの色 */
const STATUS_STYLE: Record<AttendanceStatus | 'none', string> = {
  present: 'bg-green-600 text-white border-green-600',
  late: 'bg-teal-500 text-white border-teal-500',
  early_leave: 'bg-sky-500 text-white border-sky-500',
  excused: 'bg-amber-400 text-amber-950 border-amber-400',
  absent: 'bg-red-600 text-white border-red-600',
  none: 'bg-white text-gray-500 border-gray-300 border-dashed',
};

/** ボタンの並び：出席・欠席・遅刻・早退・公休 */
const BUTTON_ORDER: readonly AttendanceStatus[] = ['present', 'absent', 'late', 'early_leave', 'excused'];
const BUTTON_LABEL: Record<AttendanceStatus, string> = {
  present: '出',
  absent: '欠',
  excused: '公',
  late: '遅',
  early_leave: '早',
};

/** 出欠登録（スマホ）。1人ごとに 出・欠・遅・早・公 のボタンを並べ、1回のタップで決める */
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
  // 過去の活動で記録済みの出欠を変えるときは、この画面に入ってから最初の1回だけ確認する
  // （別の画面へ行って戻ると、画面が作り直されるのでまた確認する）
  const [changeConfirmed, setChangeConfirmed] = useState(false);
  const isPast = activity.held_on < todayLocal();

  const change = (row: RosterRow, status: AttendanceStatus) => {
    if (row.status === status) return;
    if (isPast && row.status !== null && !changeConfirmed) {
      const ok = window.confirm(
        `${formatDateJa(activity.held_on)}の活動の出欠を変更しますか？
${row.scout.name}：${ATTENDANCE_LABELS[row.status]} → ${ATTENDANCE_LABELS[status]}
（この画面にいる間は、2人目からは確認しません）`,
      );
      if (!ok) return;
      setChangeConfirmed(true);
    }
    void record(row, status);
  };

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
            {formatDateJa(activity.held_on)}・{activityKindLabel(activity.kind)}
          </div>
          <h1 className="text-xl font-bold">{activity.title}</h1>
        </div>
        <Link to={`/activities/${activity.id}/edit`} className="inline-flex min-h-10 shrink-0 items-center rounded-full border border-brand-700 bg-white px-4 text-sm font-medium text-brand-700 active:bg-brand-50">
          編集
        </Link>
      </div>

      {!roster ? (
        <p className="text-gray-500">読み込み中…</p>
      ) : (
        <>
          <div className="sticky top-[49px] z-[5] -mx-4 space-y-2 border-b border-gray-200 bg-gray-50/95 px-4 py-2 backdrop-blur">
            <div className="grid grid-cols-6 gap-1 text-center text-xs">
              {([...BUTTON_ORDER, 'none'] as const).map((k) => (
                <div key={k} className={`rounded-md border px-0.5 py-1 ${STATUS_STYLE[k]}`}>
                  <div className="font-bold">{roster.counts[k]}</div>
                  <div>{k === 'none' ? '未入力' : ATTENDANCE_LABELS[k]}</div>
                </div>
              ))}
            </div>
            <Button className="w-full" onClick={markAllPresent} disabled={bulkBusy || roster.counts.none === 0}>
              {roster.counts.none === 0 ? '全員入力済み' : `未入力の ${roster.counts.none} 人を出席にする`}
            </Button>
          </div>

          <MissingBirthDateNotice count={roster.missingBirthDate} />
          {roster.rows.length === 0 && (
            <Notice tone="warn">表示するスカウトがいません（活動日に小学3〜5年で在籍しているスカウトが対象です）。</Notice>
          )}

          {roster.groups.map((g) => (
            <section key={g.den?.id ?? 'none'} className="space-y-1">
              {(roster.groups.length > 1 || g.den) && (
                <h2 className="pt-2 text-sm font-bold text-gray-600">{g.den?.name ?? '組未設定'}</h2>
              )}
              <ul className="space-y-1">
                {g.rows.map((row) => (
                  <li
                    key={row.scout.id}
                    className="flex min-h-14 items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-base font-medium">{row.scout.name}</span>
                      <span className="block truncate text-xs text-gray-500">{row.scout.name_kana}</span>
                    </span>
                    <span role="group" aria-label={`${row.scout.name}の出欠`} className="flex shrink-0 gap-1">
                      {BUTTON_ORDER.map((k) => {
                        const selected = row.status === k;
                        return (
                          <button
                            key={k}
                            type="button"
                            aria-pressed={selected}
                            aria-label={ATTENDANCE_LABELS[k]}
                            onClick={() => change(row, k)}
                            className={`h-10 w-10 rounded-lg border text-sm font-bold ${
                              selected ? STATUS_STYLE[k] : 'border-gray-300 bg-white text-gray-500 active:bg-gray-100'
                            }`}
                          >
                            {BUTTON_LABEL[k]}
                          </button>
                        );
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <CommendationSection
            activity={activity}
            fiscalYear={fiscalYear}
            startMonth={startMonth}
            scouts={roster.groups.flatMap((g) => g.rows.map((r) => r.scout))}
          />
        </>
      )}
    </div>
  );
}
