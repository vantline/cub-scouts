import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Activity, type Den } from '../../db/db';
import { formatDateJa, todayLocal } from '../../lib/dates';
import { useSyncStatus } from '../../sync';
import { Card, Notice } from '../../app/ui';
import { ACTIVITY_KIND_LABELS } from '../activities/labels';
import { useMyMember } from '../members/useMyMember';

const PAST_LIMIT = 20;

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
        ) : (
          <Notice>初回の同期をしています…</Notice>
        )}
      </div>
    );
  }
  return <ActivityList troopId={me.member.troop_id} troopName={me.troop?.name ?? ''} />;
}

function ActivityList({ troopId, troopName }: { troopId: string; troopName: string }) {
  const today = todayLocal();
  const data = useLiveQuery(async () => {
    const activities = (await db.activities.where('troop_id').equals(troopId).toArray()).filter((a) => a.deleted_at === null);
    const dens = new Map((await db.dens.where('troop_id').equals(troopId).toArray()).map((d) => [d.id, d]));
    return { activities, dens };
  }, [troopId]);

  if (!data) return null;
  const upcoming = data.activities.filter((a) => a.held_on >= today).sort((a, b) => a.held_on.localeCompare(b.held_on));
  const past = data.activities
    .filter((a) => a.held_on < today)
    .sort((a, b) => b.held_on.localeCompare(a.held_on))
    .slice(0, PAST_LIMIT);

  return (
    <div className="space-y-4">
      <InstallGuide />
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold">{troopName || '活動'}</h1>
        <Link to="/activities/new" className="min-h-11 rounded-lg bg-blue-800 px-4 py-2 font-medium text-white">
          ＋ 活動を登録
        </Link>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {[
          ['/curriculum', 'ブック履修（カブブック・チャレンジ章）'],
          ['/reports', '照会・Excel出力（出欠・履修状況）'],
        ].map(([to, label]) => (
          <Link
            key={to}
            to={to}
            className="flex min-h-12 items-center justify-between rounded-xl border border-gray-200 bg-white px-4 py-2 font-medium active:bg-gray-50"
          >
            <span>{label}</span>
            <span aria-hidden className="text-gray-400">
              ›
            </span>
          </Link>
        ))}
      </div>
      <Section title="今日・これから" activities={upcoming} dens={data.dens} today={today} empty="予定されている活動はありません" />
      <Section title="最近の活動" activities={past} dens={data.dens} today={today} empty="まだ活動がありません" />
    </div>
  );
}

function Section(props: { title: string; activities: Activity[]; dens: Map<string, Den>; today: string; empty: string }) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-bold text-gray-600">{props.title}</h2>
      {props.activities.length === 0 ? (
        <p className="text-sm text-gray-500">{props.empty}</p>
      ) : (
        <ul className="space-y-2">
          {props.activities.map((a) => (
            <li key={a.id}>
              <Link to={`/activities/${a.id}/attendance`} className="block rounded-xl border border-gray-200 bg-white p-3 active:bg-gray-50">
                <div className="flex items-baseline gap-2">
                  <span className={`font-bold ${a.held_on === props.today ? 'text-blue-800' : ''}`}>
                    {formatDateJa(a.held_on, props.today)}
                  </span>
                  <span className="rounded bg-gray-100 px-1.5 text-xs text-gray-700">{ACTIVITY_KIND_LABELS[a.kind]}</span>
                  {a.target_den_id && (
                    <span className="rounded bg-blue-50 px-1.5 text-xs text-blue-800">
                      {props.dens.get(a.target_den_id)?.name ?? '組'}
                    </span>
                  )}
                </div>
                <div className="mt-1">{a.title}</div>
                {a.place && <div className="text-sm text-gray-500">{a.place}</div>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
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
