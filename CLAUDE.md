# CLAUDE.md

カブスカウト隊のリーダー向け管理アプリ。スカウト名簿・活動の出欠・カブブック／チャレンジ章の履修状況を管理する。
利用者はリーダー約10名（同時利用は2〜3名）。活動中はスマホ（オフラインあり）、自宅ではPCで使う。

## 言語ルール

- ユーザーへの説明、回答、進捗報告は必ず日本語で行う。
- 作業内容や実装結果の報告も日本語にする。
- 英語のドキュメントやエラーメッセージを扱う場合も、説明は日本語にする。
- 技術用語、API名、コード、識別子は原文を維持してよい。
- コンテキスト圧縮後も、この言語ルールを維持する。

## 必ず守る設計方針（変更する場合は先にユーザーに確認すること）

1. **PWA 1本でスマホとPCを両対応**する。Tauri やネイティブアプリは作らない。PCは広い画面向けのレイアウトをレスポンシブで出し分ける。
2. **オフラインファースト**。UIは常に IndexedDB（Dexie）を読み書きし、Supabase へ直接書き込まない。サーバーとの通信は同期処理（`src/sync/`）だけが行う。
3. **同期は自前実装（Dexie + Supabase）**。詳細は `docs/sync.md`。競合は `client_updated_at` が新しい方を採用し、判定はDBトリガーで行う。
4. **物理削除はしない**。削除は `deleted_at` を立てる。UI側で `deleted_at == null` を条件に絞り込む。
5. **IDはクライアントで生成するUUID**。自然キーを持つテーブル（attendances / completions / awards / enrollments）は **UUIDv5で決定的に生成**する（`docs/sync.md` 参照）。
6. **`scout_private`（住所・保護者氏名）は IndexedDB に保存しない**。admin がオンラインのときだけ取得して表示する。
7. **Excel出力はブラウザ側で ExcelJS を使って生成**する。`import('exceljs')` で動的に読み込み、スマホ用のバンドルに含めない。集計関数は画面表示とExcelで共有する。
8. **認証はメールとパスワード（招待制）**。サインアップは無効。初回ログイン時はパスワード変更を強制する。オフライン時に認証でUIを止めない（`docs/auth-ops.md`）。

## 技術スタック

- React + TypeScript + Vite / pnpm
- vite-plugin-pwa（Workbox）
- Dexie.js + dexie-react-hooks（`useLiveQuery`）
- @supabase/supabase-js（Postgres + Auth + RLS、東京リージョン）
- ExcelJS
- React Router / Tailwind CSS / Zod
- Vitest（同期ロジックと集計関数は必ずテストを書く）
- ホスティングは Cloudflare Workers の静的アセット（旧 Cloudflare Pages。`wrangler.jsonc`、`pnpm run deploy`）

## ディレクトリ構成（目安）

```
src/
  app/            ルーティング、レイアウト、認証ガード
  db/             Dexieスキーマ、型（Supabase生成型から派生）
  sync/           push / pull / スケジューラ / 同期状態ストア
  features/
    scouts/ dens/ activities/ attendance/ curriculum/ reports/ members/ auth/
  lib/            uuid(v5)、日付・年度ユーティリティ
supabase/
  migrations/     DDLは必ずmigrationで管理する（ダッシュボードで直接変更しない）
docs/             設計書
```

## ドキュメント

- `docs/architecture.md` … 全体構成と採用理由
- `docs/data-model.md` … テーブル定義
- `docs/sync.md` … オフライン同期の仕様（**同期まわりを触る前に必ず読む**）
- `docs/screens.md` … 画面一覧
- `docs/auth-ops.md` … 認証の実装と運用手順
- `docs/setup.md` … Supabase・Cloudflare のセットアップと公開手順

## 開発時のルール

- テーブルを追加・変更したら、migration → `supabase gen types typescript` → Dexieスキーマ → `docs/data-model.md` の順に更新する。
- 同期対象のテーブルを新しく作るときは、共通カラム、`trg_sync` トリガー、RLS、`(troop_id, server_updated_at)` インデックスを必ず付ける。
- **テーブルを追加したら、migration で `authenticated` に必要な権限を明示的に `grant` する**（同期対象なら `select, insert, update`）。最近の Supabase は public のテーブルに権限を自動で付けないので、付け忘れると `permission denied for table ...` になる。**anon には付与しない。`delete` は誰にも付与しない**（論理削除のみ）。
- `client_updated_at` には、ユーザーが編集した時点の端末時刻を入れる（push する時刻ではない）。
- UIの文言は日本語。コード上の識別子は英語。
- 実装は縦に1機能ずつ進める：①DB ②同期基盤 ③出欠（スマホ） ④ブック履修 ⑤PCの照会とExcel出力。
