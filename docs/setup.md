# クラウドのセットアップと公開（管理者が1回だけやること）

Supabase（データと認証）と Cloudflare Workers（アプリの配信）を用意して、リーダーが使える状態にするまでの手順。
リーダーがやることは、受け取った URL をホーム画面に追加し、仮のパスワードでログインして自分のパスワードに変えることだけ。
ログインにメールは使わない（Supabase の無料プランは独自の SMTP なしではメールが届く相手が限られるため。`docs/auth-ops.md` 参照）。

日々の運用（リーダーの追加・パスワード再設定・退任）は [`auth-ops.md`](auth-ops.md) を見る。

## 0. 必要なもの

- Node.js と pnpm（`volta install pnpm` など）
- Supabase のアカウント（https://supabase.com）
- Cloudflare のアカウント（https://dash.cloudflare.com）。どちらも無料プランでよい
- Supabase CLI は `npx supabase` で使う（インストール不要）

## 1. Supabase のプロジェクトを作る

1. Supabase でプロジェクトを1つ作る
   - プラン：Free
   - リージョン：**Tokyo（ap-northeast-1）**。**作った後は変更できない**（変えるにはプロジェクトを作り直す）。作成画面の既定値は Tokyo とは限らないので、必ず選び直す。作った後はダッシュボードの Project Settings → General で確かめる
   - 無料プランで同時に動かせるプロジェクトは2つまで。作り直すときは、先に古いプロジェクトを削除する
   - Database Password は控えておく（3. で使う）
2. ダッシュボードの URL `https://supabase.com/dashboard/project/<ここ>` の部分が **Project ref**。控えておく

## 2. テーブルを作る（migration を適用する）

**SQL Editor に貼って流さない。** DDL は必ず `supabase/migrations/` から適用する（CLAUDE.md のルール。適用履歴がずれると、以後の migration が流せなくなる）。

**リポジトリの直下（`cub-scouts/`）で実行する。** `supabase/migrations` などのサブフォルダで実行すると、そこに `supabase/.temp` が作られ、migration も見つからない。

```
npx supabase login
npx supabase link --project-ref <Project ref>
npx supabase db push --remote --dry-run
npx supabase db push --remote
```

- `login` はブラウザで Supabase にログインする（表示された確認コードを貼る）。`link` では Database Password を聞かれることがある
- **`--remote` を必ず付ける。** CLI v3 は付けないとローカルの Docker（127.0.0.1:54322）に向けて実行し、`ECONNREFUSED` で失敗する
- まず `--dry-run` で、対象のプロジェクト名と、適用される migration（`..._init.sql`、`..._harden_privileges.sql`）を確かめてから本番を実行する。`db push` は未適用の migration だけを順に流す
- 確認：**Table Editor** に scouts / attendances などが並び、どれも「RLS enabled」になっていること

（任意）型を生成して手書きの型と置き換える。生成後に `pnpm typecheck` と `pnpm test` が通ることを確かめる。

```
npx supabase gen types typescript --linked > src/db/database.types.ts
```

## 3. 認証の設定

**Authentication → Sign In / Providers**

1. 「User Signups」の **Allow new users to sign up を オフ**（管理者が作った人だけが使えるように）
2. 一覧から **Email** を開く（パスワードの決まりはここにある。「Policies」はテーブルの RLS の画面なので別物）
   - Email は有効のまま
   - **Secure password change は オフ** のまま（オンだと、パスワード変更のときに確認メールが必要になる）
   - **Minimum password length を 10** にする（アプリのパスワード変更画面の入力チェックと合わせる）
   - 保存する

## 4. 接続先を控える

ダッシュボード上部の **Connect**、または **Project Settings → API Keys** にある。

- Project URL（`https://xxxxxxxx.supabase.co`）
- **publishable key**（`sb_publishable_` で始まる）。以前の「anon public」キーに代わるもの（anon key は2027年初めに廃止予定）。表示されていなければ API Keys の画面で作る
- **secret key（`sb_secret_`）は使わない。** アプリに入れると RLS を飛び越えて全データを読み書きできてしまう（アプリ側でも起動時に弾く）

## 5. 隊と最初の管理者を登録する

SQL Editor は service role で動くので RLS は効かない。以下は初期データの投入なので SQL Editor でよい。

1. 隊を作る
   ```sql
   insert into troops (name, fiscal_year_start_month) values ('○○第○団 カブ隊', 4) returning id;
   ```
2. 自分（隊長）のユーザーを作る：**Authentication → Users → Add user → Create new user**
   - メールアドレス、仮のパスワード（10文字以上）
   - **Auto Confirm User にチェック**
3. 初回ログイン時にパスワード変更を求めるフラグを立てる
   ```sql
   update auth.users
   set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"must_change_password": true}'
   where email = 'xxx@example.com';
   ```
4. 自分を admin として隊に登録する
   ```sql
   insert into members (troop_id, user_id, display_name, role)
   select '<1. の troop_id>', id, '隊長', 'admin' from auth.users where email = 'xxx@example.com';
   ```
5. 他のリーダーは [`auth-ops.md`「リーダーの追加」](auth-ops.md#リーダーの追加) の手順で追加する
6. 履修マスタ（カブブック・チャレンジ章）を CSV から取り込む（[`data-model.md`「履修マスタCSV」](data-model.md#履修マスタcsv)）。生成済みの `supabase/master/curriculum.sql` を流せばよい

## 6. 接続先をアプリに設定する

`.env.example` を `.env.local` に写し、4. で控えた値を入れる（`.env.local` はコミットしない。`.gitignore` 済み）。

```
VITE_SUPABASE_URL=https://xxxxxxxx.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxxxxxxx
```

publishable key はビルド結果に埋め込まれ、公開されても問題ない値（データは RLS で守られる）。
以前の anon key しかない場合は `VITE_SUPABASE_ANON_KEY` に入れても動く。
どちらも未設定だとアプリは起動時にエラーになる。

## 7. アプリを公開する（Cloudflare Workers の静的アセット）

Cloudflare Pages は Workers に統合され、ダッシュボードに「Pages」の作成画面はなくなった。
静的ファイルを配るだけの Worker として公開する（無料プランで使える。使い方は Pages と同じ）。

**ダッシュボードの「Create application → Upload your static files」は使わない。** 名前を指定できず、`sweet-brook-0608` のような名前で作られてしまう。
`wrangler pages deploy` も使わない（Pages プロジェクトを作ろうとして失敗したり、自動設定がリポジトリにファイルを足したりする）。

名前と配るフォルダは、リポジトリにある [`wrangler.jsonc`](../wrangler.jsonc) で決めている（`name: cub-scouts`、`assets.directory: ./dist`、SPA 用のフォールバック）。

1. ビルドしてデプロイする（`.env.local` を置いた状態で、リポジトリの直下で実行する。Cloudflare 側に環境変数の設定は不要）
   ```
   npx wrangler deploy --dry-run
   pnpm run deploy
   ```
   - `pnpm run deploy` は `npm run build && npx wrangler deploy` を実行する
   - 初回はブラウザで Cloudflare へのログインを求められる。Worker `cub-scouts` がなければ作られる
   - `--dry-run` で「Read N files from the assets directory ...\dist」と出ることを確かめてから本番を実行する
2. URL を確かめる。**`https://cub-scouts.<アカウントのサブドメイン>.workers.dev`**（今回は `https://cub-scouts.vantline.workers.dev`）が固定の URL。リーダーにはこれを渡す
   - デプロイしても URL は変わらない。最後に表示される URL がこれになっていることを確かめる
   - デプロイ直後の数十秒は、一部のファイルが 404 になることがある（反映待ち）。少し待ってから開く
   - 独自ドメインは Worker の **Settings → Domains & Routes** で設定できる。ただし **URL を変えると端末にとっては別のアプリになる**（データは URL ごとに保存される）。変えると、**未送信の変更は古い URL 側に取り残される**。変えるなら、全員の「未送信」が 0 になっているのを確かめてからにする。最初に決めた URL を変えないのが楽
3. リーダーはスマホで固定の URL を開き、**ホーム画面に追加**してから使う（iPhone はホーム画面に追加しないと、しばらく使わないうちにデータが消えることがある）
   - iPhone：Safari の共有ボタン →「ホーム画面に追加」
   - Android：Chrome のメニュー →「アプリをインストール」（または「ホーム画面に追加」）
   - PC：Edge / Chrome のアドレスバーのインストールボタン（ブラウザのまま使ってもよい）

**更新するとき**は、`main` に push する。GitHub Actions（[`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)）が型チェックとテストを通してからデプロイする（下の「7-1.」）。テストが落ちたらデプロイされない。手元から `pnpm run deploy` を実行しても同じものが公開される。URL は変わらない。

- **migration は自動では適用されない。** DB を変える変更は、先に本番 DB へ反映（「2.」の `npx supabase db push`）してから push する。逆にすると、新しいアプリが古い DB に書き込もうとして同期が失敗する
- 進み具合と失敗の理由は、GitHub のリポジトリの **Actions** タブで見る。手で動かし直すときは Actions → Deploy → **Run workflow**

- 端末は、アプリを開いたとき・前面に戻したとき・開きっぱなしなら1時間ごとに新しい版を確認する。見つけると、アプリの読み込みが終わってから新しい版に切り替え、**自動で1回読み込み直す**（`src/app/pwa.ts`）。出欠などの入力はタップのたびに保存しているので消えないが、入力途中の活動登録フォームは消えることがある
- 新しい版をすぐ有効にする設定（skipWaiting）は**使わない**。Cloudflare には古い版のファイルが残らないため、読み込み中に切り替わると古い JS が見つからず画面が真っ白になる
- それでも古い JS の読み込みに失敗したときは、`index.html` の保険のスクリプトが1回だけ読み込み直す
- どの版が動いているかは、同期画面の「アプリの版」（ビルド日時）で確かめられる

- iPhone のホーム画面のアイコンと名前は、入れ直さないと変わらない。入れ直すときは、同期状態で **未送信が 0** になっていることを確かめてから、ホーム画面のアプリを削除して追加し直す（iPhone ではアプリを消すと端末内のデータも消える。同期済みのデータはログインし直せば戻る）

### 7-1. push したら自動でデプロイされるようにする（最初に1回だけ）

1. Cloudflare の API トークンを作る：ダッシュボード右上のアイコン → **My Profile → API Tokens → Create Token** → テンプレート **Edit Cloudflare Workers** を選ぶ。Account Resources は自分のアカウントだけ、Zone Resources は **All zones**（ゾーンを使っていなくてもこのままでよい）にして作る。表示されたトークンは一度しか見られないので、すぐ次の手順で登録する
2. Cloudflare のアカウント ID を控える：Workers & Pages の画面の右側（または URL の `dash.cloudflare.com/<ここ>/...`）
3. GitHub のリポジトリ → **Settings → Environments → New environment** で `production` を作る（ワークフローはこの環境の値を使う）
4. `production` 環境に次を登録する
   | 種類 | 名前 | 値 |
   |---|---|---|
   | Environment secrets | `CLOUDFLARE_API_TOKEN` | 1. のトークン |
   | Environment secrets | `CLOUDFLARE_ACCOUNT_ID` | 2. のアカウント ID |
   | Environment variables | `VITE_SUPABASE_URL` | `.env.local` と同じ値 |
   | Environment variables | `VITE_SUPABASE_PUBLISHABLE_KEY` | `.env.local` と同じ値 |
5. `main` に push する（または Actions → Deploy → **Run workflow**）。成功したら固定の URL を開き、同期画面の「アプリの版」が新しいビルド日時になっていることを確かめる

- 接続先を入れ忘れるとワークフローはビルドの前で止まる（起動しないアプリが公開されることはない）
- API トークンは Cloudflare の Workers を書き換えられる。GitHub の Secrets 以外に置かない。漏れたら Cloudflare で **Roll** して登録し直す

## 8. 知っておくこと

- **無料プランは、7日間アクセスがないとプロジェクトが一時停止する。** 夏休みなどで活動が空くと止まる。止まってもアプリは端末内のデータで動き続け、編集は未送信として残る。ダッシュボードから再開（Restore）すれば、次の同期で送られる。長期間止めたままにしない
- **無料プランには自動バックアップがない。** 年度末など節目に、Excel 出力に加えて次のコマンドでデータを手元に保存しておく（Docker Desktop が必要。`.sql` には個人情報が含まれるので取り扱いに注意し、コミットしない）
  ```
  npx supabase db dump --linked --data-only -f backup-YYYYMMDD.sql
  ```
- **Supabase のダッシュボードに入れる人は、全隊のデータ（住所・保護者氏名を含む）を見られる。** Supabase の Organization のメンバーは必要最小限にする
