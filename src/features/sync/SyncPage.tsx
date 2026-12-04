import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Notice } from '../../app/ui';
import { syncEngine, useSyncStatus } from '../../sync';
import { tableLabel } from '../../sync/labels';
import { signOut, useAuth } from '../auth/AuthProvider';

const formatDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'まだ同期していません';

/** 同期状態：未送信の件数、最終同期時刻、手動同期、送信できない変更の一覧、ログアウト */
export function SyncPage() {
  const s = useSyncStatus();
  const auth = useAuth();
  const [busy, setBusy] = useState(false);

  const syncNow = async () => {
    setBusy(true);
    await syncEngine.sync();
    setBusy(false);
  };

  const logout = async () => {
    const message =
      s.pending > 0
        ? `未送信の変更が ${s.pending} 件あります。ログアウトすると消えます。\nログアウトしますか？`
        : 'ログアウトしますか？（この端末のデータは消え、次にログインしたときにサーバーから取り直します）';
    if (window.confirm(message)) await signOut();
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">同期</h1>
      {s.needsLogin && (
        <Notice tone="error">
          ログインの有効期限が切れました。未送信のデータは残っています。<Link className="underline" to="/login">ログインし直してください</Link>。
        </Notice>
      )}
      {s.noMembership && <Notice tone="warn">隊のメンバーとして登録されていません。隊長に連絡してください。</Notice>}
      {!s.online && <Notice tone="warn">オフラインです。入力はこの端末に保存され、電波が戻ると自動で送信されます。</Notice>}
      {s.lastError && s.online && <Notice tone="error">前回の同期でエラーが起きました：{s.lastError}</Notice>}

      <Card className="space-y-3">
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-gray-600">未送信</dt>
          <dd className="text-right font-medium">{s.pending} 件</dd>
          <dt className="text-gray-600">最終同期</dt>
          <dd className="text-right font-medium">{formatDateTime(s.lastSyncedAt)}</dd>
          {s.phase === 'syncing' && s.step && (
            <>
              <dt className="text-gray-600">処理中</dt>
              <dd className="text-right font-medium">{s.step}</dd>
            </>
          )}
        </dl>
        <Button className="w-full" onClick={syncNow} disabled={busy || s.phase === 'syncing' || !s.online}>
          {busy || s.phase === 'syncing' ? '同期中…' : '今すぐ同期'}
        </Button>
      </Card>

      {s.rejected.length > 0 && (
        <Card className="space-y-2">
          <h2 className="font-bold text-red-800">送信できない変更（{s.rejected.length} 件）</h2>
          <p className="text-sm text-gray-600">
            権限がないか、内容に問題があるためサーバーが受け付けませんでした。内容を直すと再送します。
          </p>
          <ul className="divide-y divide-gray-100 text-sm">
            {s.rejected.map((r) => (
              <li key={`${r.table}:${r.id}`} className="py-2">
                <div className="font-medium">
                  {tableLabel(r.table)}：{String(r.row.name ?? r.row.title ?? r.id)}
                </div>
                <div className="text-gray-600">
                  {r.code === '42501' ? 'この変更をする権限がありません' : r.message}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="space-y-3">
        <h2 className="font-bold">アカウント</h2>
        {auth.status === 'signed-in' && <p className="text-sm text-gray-700">{auth.email}</p>}
        <p className="text-xs text-gray-500">アプリの版：{formatDateTime(__APP_BUILD__)}</p>
        <div className="flex flex-wrap gap-2">
          <Link to="/password" className="min-h-11 rounded-lg border border-gray-300 bg-white px-4 py-2 font-medium">
            パスワード変更
          </Link>
          <Button variant="danger" onClick={logout}>
            ログアウト
          </Button>
        </div>
      </Card>
    </div>
  );
}
