import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Activity } from '../../db/db';
import { fiscalYearOf, fiscalYearRange, todayLocal } from '../../lib/dates';
import { useSyncStatus } from '../../sync';
import { Card, Notice } from '../../app/ui';
import { useFiscalYear } from '../fiscalYear/useFiscalYear';
import { activityKindLabel } from '../activities/labels';
import { useMyMember } from '../members/useMyMember';
import { useStalledScouts } from '../curriculum/useCurriculumData';

export function HomePage() {
  const me = useMyMember();
  const sync = useSyncStatus();

  if (me.state === 'loading') return <p className="text-gray-500">読み込み中…</p>;
  if (me.state === 'none') {
    return (
      <div className="space-y-4">
        <InstallGuide />
        {sync.noMembership ? (
          <Notice tone="warn">隊のメンバーとして登録されていません。隊長に連絡してください。</Notice>
        ) : !sync.online && !sync.lastSyncedAt ? (
          <Notice tone="warn">最初の1回はオンラインで同期する必要があります。電波の良い場所で開いてください。</Notice>
        ) : sync.phase === 'syncing' ? (
          <Notice>
            初回の同期をしています…{sync.step && <span className="ml-1 text-gray-500">（{sync.step}）</span>}
          </Notice>
        ) : (
          <Notice tone="warn">
            初回の同期が終わっていません。{sync.lastError && <>（{sync.lastError}）</>}
            <Link to="/sync" className="ml-1 underline">
              同期画面からもう一度同期してください
            </Link>
          </Notice>
        )}
      </div>
    );
  }
  return <ActivityList troopId={me.member.troop_id} troopName={me.troop?.name ?? ''} isAdmin={me.isAdmin} />;
}

function ActivityList({ troopId, troopName, isAdmin }: { troopId: string; troopName: string; isAdmin: boolean }) {
  const today = todayLocal();
  const { fiscalYear, currentYear, isCurrent, startMonth, setFiscalYear } = useFiscalYear();
  const data = useLiveQuery(async () => {
    const [activities, dens] = await Promise.all([
      db.activities.where('troop_id').equals(troopId).toArray(),
      db.dens.where('troop_id').equals(troopId).toArray(),
    ]);
    return { activities: activities.filter((a) => a.deleted_at === null), dens: dens.filter((d) => d.deleted_at === null) };
  }, [troopId]);

  if (!data) return null;
  // 選べる年度：今年度・来年度と、活動や組が登録されている年度
  const years = new Set([currentYear, currentYear + 1, fiscalYear]);
  for (const a of data.activities) years.add(fiscalYearOf(a.held_on, startMonth));
  for (const d of data.dens) years.add(d.fiscal_year);
  const [yearStart, yearEnd] = fiscalYearRange(fiscalYear, startMonth);
  const inYear = data.activities.filter((a) => a.held_on >= yearStart && a.held_on <= yearEnd);
  const upcoming = inYear.filter((a) => a.held_on >= today).sort((a, b) => a.held_on.localeCompare(b.held_on));
  const past = inYear.filter((a) => a.held_on < today).sort((a, b) => b.held_on.localeCompare(a.held_on));

  const yearOptions = [...years].sort((a, b) => b - a);
  return (
    <div className="space-y-5">
      <InstallGuide />
      <div className="space-y-2">
        <h1 className="text-xl font-bold text-brand-900">{troopName || '活動'}</h1>
        <label className="relative inline-block">
          <span className="sr-only">表示する年度</span>
          <select
            value={fiscalYear}
            onChange={(e) => setFiscalYear(Number(e.target.value))}
            className="min-h-10 appearance-none rounded-full border border-gray-300 bg-white py-1.5 pl-4 pr-8 font-medium text-brand-700 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}年度{y === currentYear ? '（今年度）' : ''}
              </option>
            ))}
          </select>
          <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-brand-700">
            ▼
          </span>
        </label>
      </div>
      {!isCurrent && (
        <Notice tone="warn">
          {fiscalYear}年度を表示しています。ブックの記録と一覧も{fiscalYear}年度の組・年次になります。
          <button type="button" className="ml-1 font-medium underline" onClick={() => setFiscalYear(currentYear)}>
            今年度に戻す
          </button>
        </Notice>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-bold text-gray-500">記録・確認</h2>
        <div className="grid grid-cols-2 gap-3">
          <MenuTile to="/curriculum" icon={<BookIcon />} label="ブックの記録" sub="カブブック・チャレンジ章" />
          <MenuTile to="/reports" icon={<TableIcon />} label="一覧・Excel" sub="出欠・履修の状況" />
        </div>
        {isCurrent && <StalledNotice />}
      </section>

      <Section
        title={isCurrent ? '活動の予定' : `${fiscalYear}年度の活動`}
        action={
          <Link
            to="/activities/new"
            className="inline-flex min-h-10 items-center rounded-full border border-brand-700 bg-white px-4 font-medium text-brand-700 active:bg-brand-50"
          >
            ＋ 活動を追加
          </Link>
        }
        activities={isCurrent ? upcoming : [...past].reverse().concat(upcoming)}
        today={today}
        empty={isCurrent ? '予定されている活動はありません' : 'この年度の活動はありません'}
      />
      {isCurrent && <Section title="これまでの活動" activities={past} today={today} empty="まだ活動がありません" />}

      <section className="space-y-2">
        <h2 className="text-sm font-bold text-gray-500">名簿・管理</h2>
        <div className="grid grid-cols-2 gap-3">
          <AdminTile to="/admin/scouts" label="スカウト" sub={isAdmin ? '登録・状態・生年月日' : '一覧（閲覧）'} />
          {isAdmin && <AdminTile to="/admin/dens" label="組と役割" sub={`${fiscalYear}年度の組長・次長`} />}
          {isAdmin && <AdminTile to="/admin/members" label="リーダー" sub="追加・権限・停止・仮パスワード" />}
          {isAdmin && <AdminTile to="/admin/settings" label="設定" sub="ブックの進捗の判定日数" />}
        </div>
      </section>

      <div className="pb-2 text-center">
        <Link to="/about" className="text-sm text-gray-500 underline">
          このアプリについて
        </Link>
      </div>
    </div>
  );
}

/** カブブックが進んでいないスカウトがいれば知らせ、ブックの記録の入口（その人だけの表示）へ案内する。0人なら出さない */
function StalledNotice() {
  const { stalled, stallDays } = useStalledScouts();
  if (!stalled || stalled.size === 0) return null;
  return (
    <Link
      to="/curriculum?stalled=1"
      className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 active:bg-amber-100"
    >
      <span>
        カブブックが{stallDays}日以上進んでいないスカウト：<strong>{stalled.size}人</strong>
      </span>
      <span aria-hidden className="text-amber-700">
        ›
      </span>
    </Link>
  );
}

/** 機能の入口（活動の一覧と見分けがつくよう、塗りのタイルにする） */
function MenuTile({ to, icon, label, sub }: { to: string; icon: ReactNode; label: string; sub: string }) {
  return (
    <Link
      to={to}
      className="flex min-h-24 flex-col justify-between gap-2 rounded-2xl bg-brand-700 p-3 text-white active:bg-brand-800"
    >
      <span className="text-brand-100">{icon}</span>
      <span>
        <span className="block font-bold">{label}</span>
        <span className="block text-xs text-brand-100">{sub}</span>
      </span>
    </Link>
  );
}

/** 管理の入口（ふだんの機能と区別するため、白地の控えめなタイルにする） */
function AdminTile({ to, label, sub }: { to: string; label: string; sub: string }) {
  return (
    <Link to={to} className="flex min-h-16 items-center gap-2 rounded-2xl border border-gray-200 bg-white p-3 active:bg-gray-50">
      <span className="min-w-0 flex-1">
        <span className="block font-bold text-brand-900">{label}</span>
        <span className="block truncate text-xs text-gray-500">{sub}</span>
      </span>
      <span aria-hidden className="text-gray-400">
        ›
      </span>
    </Link>
  );
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** 日付ブロック用：'2026-12-06' → { md: '12/6', wd: '日', year: 2026 } */
function dateParts(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return { year: y, md: `${m}/${d}`, wd: WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] };
}

function Section(props: { title: string; action?: ReactNode; activities: Activity[]; today: string; empty: string }) {
  const thisYear = Number(props.today.slice(0, 4));
  return (
    <section className="space-y-2">
      <div className="flex min-h-10 items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-gray-500">{props.title}</h2>
        {props.action}
      </div>
      {props.activities.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 px-3 py-4 text-center text-sm text-gray-500">{props.empty}</p>
      ) : (
        <ul className="space-y-2">
          {props.activities.map((a) => {
            const { year, md, wd } = dateParts(a.held_on);
            const isToday = a.held_on === props.today;
            const isPast = a.held_on < props.today;
            return (
              <li key={a.id}>
                <Link
                  to={`/activities/${a.id}/attendance`}
                  className={`flex items-stretch gap-3 rounded-xl border bg-white p-2.5 active:bg-gray-50 ${isToday ? 'border-brand-600' : 'border-gray-200'}`}
                >
                  <span
                    className={`flex w-14 shrink-0 flex-col items-center justify-center rounded-lg py-1 leading-tight ${
                      isToday ? 'bg-brand-700 text-white' : isPast ? 'bg-gray-100 text-gray-600' : 'bg-brand-100 text-brand-800'
                    }`}
                  >
                    {year !== thisYear && <span className="text-[10px]">{year}</span>}
                    <span className="font-bold">{md}</span>
                    <span className="text-xs">{isToday ? '今日' : wd}</span>
                  </span>
                  <span className="min-w-0 flex-1 py-0.5">
                    <span className="inline-block rounded bg-bark-100 px-1.5 text-xs text-bark-900">{activityKindLabel(a.kind)}</span>
                    <span className="mt-0.5 block font-medium">{a.title}</span>
                    {a.place && <span className="block truncate text-sm text-gray-500">{a.place}</span>}
                  </span>
                  <span aria-hidden className="self-center text-gray-400">
                    ›
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function BookIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" />
      <path d="M4 21V5M8 7h7M8 11h5" />
    </svg>
  );
}

function TableIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 10h18M3 15h18M9 4v16" />
    </svg>
  );
}

const INSTALL_DISMISSED_KEY = 'cub-scouts.installGuideDismissed';

/** iPhone でホーム画面に追加せずに使っているときの案内（追加しないとデータが消えることがある） */
function InstallGuide() {
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(INSTALL_DISMISSED_KEY) === '1');
  const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  if (dismissed || !isIos || standalone) return null;
  return (
    <Card className="border-amber-300 bg-amber-50 text-sm text-amber-900">
      <p className="font-bold">ホーム画面に追加して使ってください</p>
      <p className="mt-1">
        Safari の共有ボタン →「ホーム画面に追加」。追加せずに使うと、しばらく開かないうちに未送信のデータが消えることがあります。
      </p>
      <button
        type="button"
        className="mt-2 underline"
        onClick={() => {
          localStorage.setItem(INSTALL_DISMISSED_KEY, '1');
          setDismissed(true);
        }}
      >
        閉じる
      </button>
    </Card>
  );
}
