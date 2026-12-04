import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'カブ隊 管理',
        short_name: 'カブ隊',
        lang: 'ja',
        start_url: '/',
        display: 'standalone',
        theme_color: '#1e3a8a',
        background_color: '#ffffff',
        icons: [],
      },
      workbox: {
        navigateFallback: '/index.html',
        // ExcelJS は動的 import の別チャンクなので、初回プリキャッシュから外す
        globIgnores: ['**/exceljs*.js'],
      },
    }),
  ],
});
