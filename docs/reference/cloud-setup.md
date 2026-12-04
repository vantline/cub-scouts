# クラウドの用意と配布（提供側が1回だけやること）

クラウドはすべて提供側が用意する。利用者がやることは、アプリを入れて、受け取った仮のパスワードでログインし、自分のパスワードに変えることだけ。
ログインにメールは使わない（Supabase の無料プランは、独自の SMTP なしではメールのテンプレートを変えられず、チームメンバー以外にはメールが届かないため）。
全員が同じ Supabase と同じ PWA の URL を使い、データは RLS で利用者ごとに分かれる。

## 1. Supabase（同期の中継）

1. https://supabase.com でアカウントを作り、プロジェクトを1つ作る（無料プラン。リージョンは Tokyo）
2. **SQL Editor** で [`supabase/schema.sql`](../supabase/schema.sql) の中身を貼って実行する（何度流しても壊れない）
3. **Authentication → Sign In / Providers**
   - 上の「User Signups」にある「Allow new users to sign up」を**オフ**にする（提供側が作った人だけが使えるように）
4. 同じ画面の一覧から **Email** を開く（パスワードの決まりはここにある。「Policies」はテーブルの RLS の画面なので別物）
   - Email は有効のまま（メールアドレスとパスワードでのログインに使う）
   - 「Secure password change」は**オフ**のまま（オンだと、パスワードを変えるときに確認のメールが要る）
   - 「Minimum password length」を **8** にする（アプリの入力チェックと合わせる）
   - 保存する
5. 接続先を控える。ダッシュボード上部の **Connect** ボタン、または **Project Settings → API Keys** にある
   - Project URL（`https://xxxxxxxx.supabase.co`）
   - **publishable key**（`sb_publishable_` で始まる）。以前の「anon public」キーに代わるもの（anon key は2027年初めに廃止予定）
   - publishable key が表示されていなければ、API Keys の画面で作る
   - **secret key（`sb_secret_`）は使わない**。アプリに埋め込むと、RLS を飛び越えて全員のデータを読み書きできてしまう

### 利用者を追加する
**Authentication → Users → Add user → Create new user** で、
- メールアドレス
- 仮のパスワード（8文字以上）
- 「Auto Confirm User」にチェック

を入れて作る。その人に、PWA の URL・インストーラ・仮のパスワードを渡す（パスワードはメールとは別の手段で伝える）。
利用者は仮のパスワードでログインすると「仮のパスワードのまま」と表示されるので、ナビの下の「パスワード変更」から自分のパスワードに変える。

### パスワードを忘れた人がいたら
**SQL Editor** で、仮のパスワードを入れ直す（メールと仮のパスワードを書き換えて実行）。

```sql
update auth.users
set encrypted_password = extensions.crypt('新しい仮のパスワード', extensions.gen_salt('bf')),
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) - 'password_set',
    updated_at = now()
where email = 'その人のメールアドレス';
```

`password_set` を外すので、その人がログインすると、また「仮のパスワードのまま」と表示される。

### 利用者を外す
**Authentication → Users** でその人を削除する。その人の同期データ（`entities`）も一緒に消える。

### 知っておくこと
- 無料プランは、7日間アクセスがないとプロジェクトが一時停止する（毎日使っていれば止まらない。止まったらダッシュボードから再開）
- 提供側はダッシュボードから全員のデータを見られる。招待するときに伝えておく

## 2. 接続先をアプリに埋め込む

`.env.example` を `.env.local` に写し、控えた値を入れる（`.env.local` はコミットしない）。

```
VITE_SUPABASE_URL=https://xxxxxxxx.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxxxxxxx
```

publishable key は公開されても問題ない値（データは RLS で守られる）。
以前の anon key しかない場合は `VITE_SUPABASE_ANON_KEY` に入れても動く。
`.env.local` がないときは、これまでどおり端末の中だけで動く（ログイン画面も出ない）。

## 3. スマホ用（PWA）を公開する（Cloudflare Pages）

1. https://dash.cloudflare.com でアカウントを作る（無料）
2. ビルドして、そのままアップロードする
   ```
   npm run build
   npx wrangler pages deploy dist --project-name gtd
   ```
   初回はブラウザで Cloudflare へのログインを求められる。
3. PWA の URL を確かめる。Cloudflare のダッシュボードの **Workers & Pages → gtd** の上部に出ている `https://<プロジェクトのサブドメイン>.pages.dev`（例：`https://gtd-xxx.pages.dev`）が**固定の URL**で、デプロイしても変わらない。利用者にはこれを渡す
   - デプロイのたびに表示される `https://1a2b3c4d.gtd-xxx.pages.dev` のような URL は、**その回だけの URL**（あとで中身を見比べるためのもの）。新しい版は届かないので、利用者には渡さない
   - 固定の URL がいつも最新の版を指すのは、本番（Production）としてデプロイしたときだけ。プレビューとしてデプロイされると、固定の URL は古い版のまま。ダッシュボードの **Deployments** で、最新が「Production」になっているかを確かめる。「Preview」になっていたら、**Settings → Builds & deployments** の本番ブランチ名（Production branch）を `--branch` に付けてデプロイし直す
     ```
     npx wrangler pages deploy dist --project-name gtd --branch main
     ```
   - 独自ドメイン（例：`gtd.example.com`）にしたいときは、**Custom domains** で設定できる。ただし、URL（ドメイン）を変えると、端末にとっては別のアプリになる（データは URL ごとに保存される）。変えたら、利用者はホーム画面に追加し直してログインし直す（同期済みのデータはクラウドから戻る）。最初に決めた URL を変えないのが楽
4. 利用者はスマホで固定の URL を開き、ホーム画面に追加する
   - iPhone：Safari の共有ボタン →「ホーム画面に追加」
   - Android：Chrome のメニュー →「アプリをインストール」（または「ホーム画面に追加」）

更新するときは、2. の2行（`--branch` を付けたなら、それも付けて）をもう一度実行する。URL は変わらない。

- 利用者の端末は、アプリを開いたときと、裏から前面に戻したとき（と1時間ごと）に新しい版を確かめる。届いていれば画面の上に「新しい版がある。更新」と出るので、「更新」を押すと入れ替わる（明確化の途中で勝手に読み込み直さないよう、押したときだけ入れ替える）
- この仕組みが入る前の版を使っている端末は、一度だけアプリを完全に終了して（アプリの切り替え画面で上にスワイプ）開き直す
- **ホーム画面のアイコンと名前は、iPhone では入れ直さないと変わらない**（Android はしばらくすると変わる）。入れ直すときは、ナビの下が「同期済み」になっていることを確かめてから、ホーム画面のアプリを削除し、Safari で「ホーム画面に追加」し直す。iPhone ではホーム画面のアプリを消すと中のデータも消えるが、同期済みのデータはログインし直せば戻る

## 4. PC 用（インストーラ）を作り直す

`.env.local` を置いたまま、

```
npm run tauri build
```

`src-tauri/target/release/bundle/nsis/GTD_x.y.z_x64-setup.exe` を配る。

## 今までのデータ（v1）を引き継ぐ

PC で初めてログインすると、その PC に入っているデータを全部クラウドに上げる。そのあとスマホでログインすれば、同じデータが届く。
別のアカウントでログインし直した端末は、前のアカウントのデータを消してクラウドから取り直す。
