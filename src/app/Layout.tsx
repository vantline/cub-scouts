import { useEffect } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthProvider';
import { startSync, useSyncStatus } from '../sync';
import { useFiscalYear } from '../features/fiscalYear/useFiscalYear';
import { backLinkFor } from './backLink';

/** ログイン済みの画面の共通レイアウト。未ログインならログイン画面へ、初回はパスワード変更へ */
export function RequireAuth() {
  const auth = useAuth();
  const location = useLocation();
  if (auth.status === 'loading') {
    return <p className="p-6 text-center text-gray-500">読み込み中…</p>;
  }
  if (auth.status === 'signed-out') return <Navigate to="/login" replace />;
  if (auth.mustChangePassword && location.pathname !== '/password') return <Navigate to="/password" replace />;
  return <SignedInLayout forcedPassword={auth.mustChangePassword} />;
}

function SignedInLayout({ forcedPassword }: { forcedPassword: boolean }) {
  // ログイン中だけ同期する（起動時・online・フォーカス復帰・3分ごと・書き込み後）
  useEffect(() => startSync(), []);
  // 照会（マトリクス表示）は PC の広い画面を使い切る
  const { pathname } = useLocation();
  const wide = pathname.startsWith('/reports');
  // 初回のパスワード変更中は、変更が終わるまで他の画面へ行かせない
  const back = forcedPassword ? null : backLinkFor(pathname);
  const width = wide ? 'max-w-none' : 'max-w-3xl';

  return (
    <div className="min-h-dvh bg-gray-50 pb-[env(safe-area-inset-bottom)]">
      <header className="sticky top-0 z-10 border-b border-gray-200 bg-gray-50/95 backdrop-blur">
        <div className={`mx-auto flex ${width} items-center justify-between gap-2 px-4 py-2`}>
          <div className="flex items-center gap-2">
            <Link to="/" className="text-lg font-bold text-brand-900">
              カブ隊管理アプリ
            </Link>
            <YearBadge />
          </div>
          <SyncBadge />
        </div>
      </header>
      <main className={`mx-auto ${width} p-4`}>
        {back && (
          <Link
            to={back.to}
            className="-ml-2 -mt-2 mb-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 font-medium text-brand-700 active:bg-brand-50"
          >
            <span aria-hidden>‹</span>
            {back.label}に戻る
          </Link>
        )}
        <Outlet />
      </main>
    </div>
  );
}

/** 今年度以外を選んでいるときだけ、どの年度で表示しているかを出す（年度はトップ画面で選ぶ） */
function YearBadge() {
  const { fiscalYear, isCurrent } = useFiscalYear();
  if (isCurrent) return null;
  return (
    <Link to="/" className="rounded-full bg-amber-100 px-2 py-0.5 text-sm font-medium text-amber-900">
      {fiscalYear}年度
    </Link>
  );
}

function SyncBadge() {
  const s = useSyncStatus();
  let label: string;
  let tone: string;
  if (s.needsLogin) {
    label = '再ログインが必要';
    tone = 'bg-red-100 text-red-800';
  } else if (s.rejected.length > 0) {
    label = `送信できない変更 ${s.rejected.length}`;
    tone = 'bg-red-100 text-red-800';
  } else if (!s.online) {
    label = s.pending > 0 ? `オフライン・未送信 ${s.pending}` : 'オフライン';
    tone = 'bg-gray-200 text-gray-800';
  } else if (s.phase === 'syncing') {
    label = '同期中…';
    tone = 'bg-brand-100 text-brand-800';
  } else if (s.pending > 0) {
    label = `未送信 ${s.pending}`;
    tone = 'bg-amber-100 text-amber-900';
  } else {
    label = '同期済み';
    tone = 'bg-green-100 text-green-800';
  }
  return (
    <Link to="/sync" className={`rounded-full px-3 py-1 text-sm font-medium ${tone}`}>
      {label}
    </Link>
  );
}
