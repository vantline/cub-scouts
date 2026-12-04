import { useEffect } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthProvider';
import { startSync, useSyncStatus } from '../sync';

/** ログイン済みの画面の共通レイアウト。未ログインならログイン画面へ、初回はパスワード変更へ */
export function RequireAuth() {
  const auth = useAuth();
  const location = useLocation();
  if (auth.status === 'loading') {
    return <p className="p-6 text-center text-gray-500">読み込み中…</p>;
  }
  if (auth.status === 'signed-out') return <Navigate to="/login" replace />;
  if (auth.mustChangePassword && location.pathname !== '/password') return <Navigate to="/password" replace />;
  return <SignedInLayout />;
}

function SignedInLayout() {
  // ログイン中だけ同期する（起動時・online・フォーカス復帰・3分ごと・書き込み後）
  useEffect(() => startSync(), []);
  // 照会（マトリクス表示）は PC の広い画面を使い切る
  const wide = useLocation().pathname.startsWith('/reports');
  const width = wide ? 'max-w-none' : 'max-w-3xl';

  return (
    <div className="min-h-dvh bg-gray-50 pb-[env(safe-area-inset-bottom)]">
      <header className="sticky top-0 z-10 border-b border-gray-200 bg-white/95 backdrop-blur">
        <div className={`mx-auto flex ${width} items-center justify-between gap-2 px-4 py-2`}>
          <Link to="/" className="text-lg font-bold text-blue-900">
            カブ隊 管理
          </Link>
          <SyncBadge />
        </div>
      </header>
      <main className={`mx-auto ${width} p-4`}>
        <Outlet />
      </main>
    </div>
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
    tone = 'bg-blue-100 text-blue-800';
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
