# 認証の実装と運用手順

## Supabase の設定

設定の手順は [`setup.md`](setup.md) にまとめてある。要点だけ：

- Authentication > Providers > Email：有効
- **Allow new users to sign up：OFF**
- Secure password change：OFF（オンだとパスワード変更に確認メールが要る）
- パスワードの最小文字数：10文字（アプリの入力チェックと合わせる）
- プロジェクトのリージョン：Tokyo（ap-northeast-1）

## 実装

- `createClient(url, publishableKey, { auth: { persistSession: true, autoRefreshToken: true } })`（`src/lib/supabase.ts`。旧 anon key は予備としてだけ読む。secret key は使わない）
- 起動時は `getSession()` でローカルのセッションを使う。**ネットワークが必要な `getUser()` の結果を待ってUIを止めない**
- オフラインでトークンが期限切れになっても、ローカルの読み書きはそのまま続けられるようにする（`docs/sync.md` 参照）
- 初回のパスワード変更
  - ログイン後、`session.user.user_metadata.must_change_password === true` であればパスワード変更画面へ強制的に遷移させる
  - `supabase.auth.updateUser({ password, data: { must_change_password: false } })` で変更とフラグ解除を同時に行う
  - user_metadata は本人が書き換えられる領域なので、これはUX上の誘導にとどまる（セキュリティを担保するものではない）
- 権限の判定は、`members` から自分の行（user_id = 自分）を取得し、その `role` で行う。UIで出し分けるのは利便性のためで、**実際の制御はRLSが行う**
- ログアウト時は `supabase.auth.signOut()` を呼んだあと `Dexie.delete()` でローカルDBを削除する。未送信のデータがある場合は警告を出す
  - オフラインで `signOut` が失敗しても、端末に保存されたセッション（`sb-*-auth-token`）は必ず消す
- 端末で最後にログインしたユーザーを localStorage（`cub-scouts.lastUser`）に覚える
  - セッションが取れなくても**オフラインなら**、そのユーザーとしてローカルのデータを使える（同期はオンラインに戻ってから）
  - オンラインでセッションがない（期限切れでリフレッシュにも失敗した）ときはログイン画面へ。**ローカルDBは消さない**ので、同じユーザーでログインし直せば未送信のデータはそのまま送られる
  - **別のユーザー**でログインしたときは、前のユーザーのローカルDBを削除してから使う。前のユーザーに未送信のデータがあれば、ログイン前に確認する
- 実装：`src/features/auth/`（`AuthProvider.tsx`、`LoginPage.tsx`、`PasswordPage.tsx`）、ガードは `src/app/Layout.tsx` の `RequireAuth`

## 初期セットアップ（一度だけ）

[`setup.md`](setup.md) を参照（migration の適用、認証の設定、隊と最初の管理者の登録、公開）。

## 運用手順

### リーダーの追加

1. Supabaseダッシュボード > Authentication > Users > **Add user > Create new user**
   - Email と 仮パスワード（10文字以上）を入力する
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

1. **SQL Editor** で、仮パスワードの設定と `must_change_password` の再設定を同時に行う（メールアドレスと仮パスワードを書き換えて実行）
   ```sql
   update auth.users
   set encrypted_password = extensions.crypt('新しい仮パスワード', extensions.gen_salt('bf')),
       raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"must_change_password": true}',
       updated_at = now()
   where email = 'xxx@example.com';
   ```
2. 新しい仮パスワードをメール以外の経路で伝える

（パスワード再設定メールは使わない。無料プランでは独自の SMTP なしでメールを送れる相手が限られるため）

### リーダーが退任した場合

1. `members.active = false` にする（ここでRLSによりデータにアクセスできなくなる）
2. ログインもできないように、SQL Editor でユーザーを停止する
   ```sql
   update auth.users set banned_until = 'infinity' where email = 'xxx@example.com';
   ```
   - **ユーザーは削除しない。** 削除すると `members` の行が連動して物理削除され、デンリーダー（`dens.leader_member_id`）として参照されていると削除自体が失敗する。また誰が記録したか（`updated_by`）がたどれなくなる
3. 本人の端末に残っているローカルDBは、次に同期したときに認証エラーになる。退任時に本人にログアウトしてもらうよう依頼する

## 将来の拡張

- パスワードリセットをセルフサービスにしたくなったら、Resendなどのカスタム SMTP を設定し、`resetPasswordForEmail` を使う
