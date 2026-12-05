import type { ReactNode } from 'react';

/** 制作者（「このアプリについて」に出す） */
export const APP_AUTHOR = '横浜第79団 カブ隊 T山本';

/** ビルド日時（ISO）を日本時間の「2026年12月6日」にする */
export function formatBuildDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '―';
  return d.toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric' });
}

/** このアプリについて（リーダー全員が見られる） */
export function AboutPage() {
  return (
    <div className="mx-auto max-w-md space-y-6 pt-2 text-center">
      <h1 className="text-lg font-bold">このアプリについて</h1>
      <img src="/pwa-192x192.png" alt="" width={112} height={112} className="mx-auto h-28 w-28 rounded-[28%] shadow-lg" />
      <div className="space-y-3">
        <div className="text-2xl font-bold text-brand-900">カブ隊管理アプリ</div>
        <p className="leading-relaxed text-gray-600">
          カブ隊のリーダー向けに、
          <br />
          スカウト名簿・活動の出欠・
          <br />
          ブックの記録をまとめて管理するアプリ。
          <br />
          一度開けば、電波がないところでも使える。
        </p>
      </div>
      <dl className="rounded-2xl border border-gray-300 bg-white px-4 text-left">
        <Row label="バージョン">{__APP_VERSION__}</Row>
        <Row label="最終更新日">{formatBuildDate(__APP_BUILD__)}</Row>
        <Row label="制作者">{APP_AUTHOR}</Row>
      </dl>
      <p className="text-sm text-gray-600">
        このアプリは、ボーイスカウト日本連盟の
        <br />
        公式アプリではありません。
      </p>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-dashed border-gray-300 py-3 last:border-b-0">
      <dt className="shrink-0 text-gray-600">{label}</dt>
      <dd className="text-right font-bold">{children}</dd>
    </div>
  );
}
