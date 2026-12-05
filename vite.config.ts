import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  define: {
    // 同期画面に表示するアプリの版（ビルド日時）。デプロイのたびに変わるので、更新の確認にも使える
    __APP_BUILD__: JSON.stringify(new Date().toISOString()),
    // 「このアプリについて」に出すバージョン（package.json の version）
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // 'prompt'：新しい版は待機させ、アプリが読み込み終わってから切り替える（src/app/pwa.ts）
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'icon.svg'],
      manifest: {
        name: 'カブ隊管理アプリ',
        short_name: 'カブ隊',
        lang: 'ja',
        start_url: '/',
        display: 'standalone',
        theme_color: '#faf7ee',
        background_color: '#faf7ee',
        // Android の「インストール」には 192px と 512px のアイコンが必須（無いと「インストールできません」になる）。
        // 画像は public/icon.svg から `npm run icons` で生成する
        icons: [
          { src: '/pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: '/maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // skipWaiting は付けない。ページの読み込み中に新しい版が有効になると、古い JS がキャッシュから
        // 消されて画面が真っ白になるため。切り替えは src/app/pwa.ts が読み込み完了後に行う
        navigateFallback: '/index.html',
        // ExcelJS は動的 import の別チャンクなので、初回プリキャッシュから外す
        globIgnores: ['**/exceljs*.js'],
        // 一度 Excel 出力した端末では、オフラインでも出力できるようにキャッシュしておく
        // （ファイル名にハッシュが付くので CacheFirst で古い版が残る心配はない）
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/assets/exceljs'),
            handler: 'CacheFirst',
            options: { cacheName: 'exceljs', expiration: { maxEntries: 2 } },
          },
        ],
      },
    }),
  ],
});
