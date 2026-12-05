/**
 * 各画面の「戻る」リンクの行き先（画面の親）。ブラウザの戻るは誤操作が多いので、行き先を画面ごとに決めておく。
 * 履歴ではなく画面の階層で戻るので、どこから来ても同じ所へ戻る。null はリンクを出さない（ホーム）。
 */
export type BackLink = { to: string; label: string };

const HOME: BackLink = { to: '/', label: 'ホーム' };

export function backLinkFor(pathname: string): BackLink | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return null;

  // 活動の編集は、その活動の出欠画面から開く
  const edit = /^\/activities\/([^/]+)\/edit$/.exec(path);
  if (edit) return { to: `/activities/${edit[1]}/attendance`, label: '出欠' };
  if (/^\/curriculum\/scouts\/[^/]+$/.test(path) || path === '/curriculum/check') return { to: '/curriculum', label: 'ブックの記録' };
  if (path === '/password') return { to: '/sync', label: '同期' };
  if (/^\/admin\/scouts\/[^/]+$/.test(path)) return { to: '/admin/scouts', label: 'スカウト一覧' };

  // /sync /reports /curriculum /activities/new /activities/:id/attendance /admin/scouts /admin/dens など
  return HOME;
}
