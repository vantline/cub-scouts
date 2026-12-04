/**
 * Service Worker の登録と更新（docs/setup.md「7.」）。
 *
 * 新しい版の Service Worker は有効になるときに古い版のファイルをキャッシュから消す。
 * ページの読み込み中にそれが起きると、古い index.html が消えた古い JS を読みに行って画面が真っ白になる。
 * そこで新しい版はいったん待機させ（vite.config.ts で registerType: 'prompt'、skipWaiting なし）、
 * このアプリの JS が読み込み終わってから切り替えて、自動で1回読み込み直す。
 * 出欠などの入力はタップのたびに IndexedDB に保存しているので、読み込み直しても消えない。
 */
import { registerSW } from 'virtual:pwa-register';

/** 開いたとき、前面に戻ったとき、開きっぱなしならこの間隔で更新を確認する */
const UPDATE_CHECK_INTERVAL_MS = 60 * 60_000;

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const updateSW = registerSW({
    immediate: true,
    // 新しい版が待機している：切り替えて（SKIP_WAITING）、有効になったら読み込み直す
    onNeedRefresh() {
      void updateSW(true);
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      const check = () => {
        if (navigator.onLine) void registration.update().catch(() => undefined);
      };
      // 開いたときにも確認する（ブラウザ任せだと、開いてもすぐには確認されないことがある）
      check();
      setInterval(check, UPDATE_CHECK_INTERVAL_MS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
    },
  });
}
