/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

/** ビルド日時（vite.config.ts の define） */
declare const __APP_BUILD__: string;
/** アプリのバージョン（package.json の version。vite.config.ts の define） */
declare const __APP_VERSION__: string;
