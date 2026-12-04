# 認証の実装と運用手順

## Supabase の設定

- Authentication > Providers > Email：有効
- **Allow new users to sign up：OFF**
- パスワードの最小文字数：10〜12文字
- プロジェクトのリージョン：Tokyo（ap-northeast-1）

## 実装

- `createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } })`
- 起動時は `getSession()` でローカルのセッションを使う。**ネットワークが必要な `getUser()` の結果を待ってUIを止めない**
- オフラインでトークンが期限切れになっても、ローカルの読み書きはそのまま続けられるようにする（`docs/sync.md` 参照）
- 初回のパスワード変更
  - ログイン後、`session.user.user_metadata.must_change_password === true` であればパスワード変更画面へ強制的に遷移させる
  - `supabase.auth.updateUser({ password, data: { must_change_password: false } })` で変更とフラグ解除を同時に行う
  - user_metadata は本人が書き換えられる領域なので、これはUX上の誘導にとどまる（セキュリティを担保するものではない）
- 権限の判定は、`members` から自分の行（user_id = 自分）を取得し、その `role` で行う。UIで出し分けるのは利便性のためで、**実際の制御はRLSが行う**
- ログアウト時は `supabase.auth.signOut()` を呼んだあと `Dexie.delete()` でローカルDBを削除する。未送信のデータがある場合は警告を出す

## 初期セットアップ（一度だけ）

1. migrationを適用する（`supabase db push`）
2. SQL Editorで隊を作成する
   ```sql
   insert into troops (name, fiscal_year_start_month) values ('○○第○団 カブ隊', 4) returning id;
   ```
3. 自分（隊長）のユーザーを作成する（下の「リーダーの追加」と同じ手順）
4. 自分をadminとして登録する（SQL Editorはservice roleで実行されるのでRLSは適用されない）
   ```sql
   insert into members (troop_id, user_id, display_name, role)
   values ('<troop_id>', '<auth.usersのid>', '山本', 'admin');
   ```
5. 履修マスタの初期データを取り込む

## 運用手順

### リーダーの追加

1. Supabaseダッシュボード > Authentication > Users > **Add user > Create new user**
   - Email と 仮パスワード を入力する
   - **Auto Confirm User にチェックを入れる**
2. 作成したユーザーの user_metadata に `{"must_change_password": true}` を設定する（SQL Editorで以下を実行）
   ```sql
   update auth.users
   set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"must_change_password": true}'
   where email = 'xxx@example.com';
   ```
3. アプリのリーダー管理画面、またはSQLで `members` に登録する
4. **仮パスワードはメール以外の経路（LINE、口頭など）で伝える**

### パスワードを忘れた場合

1. ダッシュボードでそのユーザーのパスワードを再設定する
2. 上の手順2と同じSQLで `must_change_password` を true に戻す
3. 新しい仮パスワードをメール以外の経路で伝える

### リーダーが退任した場合

1. `members.active = false` にする（ここでRLSによりデータにアクセスできなくなる）
2. ダッシュボードでユーザーをBANする（または削除する）
3. 本人の端末に残っているローカルDBは、次に同期したときに認証エラーになる。退任時に本人にログアウトしてもらうよう依頼する

## 将来の拡張

- パスワードリセットをセルフサービスにしたくなったら、Resendなどのカスタム SMTP を設定し、`resetPasswordForEmail` を使う
