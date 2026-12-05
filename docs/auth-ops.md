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
2. アプリの **リーダー**画面（ホーム > 名簿・管理 > リーダー。admin・オンラインのときだけ）で、メールアドレス・表示名・権限を入れて「追加」
   - 隊への登録（`members`）と、初回ログインでのパスワード変更（`must_change_password`）の設定を同時に行う（`admin_add_member`）
3. **仮パスワードはメール以外の経路（LINE、口頭など）で伝える**

### パスワードを忘れた場合

1. アプリの **リーダー**画面で、その人の「仮パスワード」から設定する（12文字の候補が出る。`admin_set_temp_password`）
   - 次にログインしたとき、パスワードの変更を求められる
   - 自分のパスワードは設定できない。admin 自身が忘れたときは、ほかの admin に頼むか、SQL Editor で次を実行する
     ```sql
     update auth.users
     set encrypted_password = extensions.crypt('新しい仮パスワード', extensions.gen_salt('bf')),
         raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"must_change_password": true}',
         updated_at = now()
     where email = 'xxx@example.com';
     ```
2. 新しい仮パスワードをメール以外の経路で伝える

（パスワード再設定メールは使わない。メールを送るには Resend などのカスタム SMTP と、送信元の独自ドメインが必要なため。下記「将来の拡張」）

### リーダーが退任した場合

1. アプリの **リーダー**画面で「停止」する（`admin_set_member_active`）
   - `members.active = false`（RLS でデータにアクセスできなくなる）と、ログインの停止（`auth.users.banned_until = 'infinity'`）を同時に行う
   - 「再開」で両方とも元に戻る
   - **ユーザーは削除しない。** 削除すると `members` の行が連動して物理削除され、デンリーダー（`dens.leader_member_id`）として参照されていると削除自体が失敗する。また誰が記録したか（`updated_by`）がたどれなくなる
2. 本人の端末に残っているローカルDBは、次に同期したときに認証エラーになる。退任時に本人にログアウトしてもらうよう依頼する

### 管理者について

- 有効な管理者は最低1人残る（最後の管理者の降格・停止は、アプリでも SQL でも `trg_keep_one_admin` が止める）
- 自分の権限の変更・停止・仮パスワードの設定はできない（ほかの admin に頼む）

## 将来の拡張

- パスワードリセットのセルフサービス化（2026-12 検討・**保留**）：Resend のアカウントはあるが、送信元に使う独自ドメインの認証が必要なため保留にした（`workers.dev` は送信元にできず、Resend のテスト用アドレスはアカウント本人にしか届かない）。進めるときの方針：
  - Supabase Auth の SMTP を Resend にし、メールの文面を日本語に、リダイレクト URL を許可リストに入れる
  - ログイン画面の「パスワードを忘れた」→ `resetPasswordForEmail`。登録の有無に関係なく同じメッセージを出す
  - iPhone のホーム画面アプリはメールのリンク（Safari）とログイン状態が別なので、メールのリンクは `token_hash` 方式にし、ボタンを押したときに `verifyOtp` する（メールのセキュリティチェックがリンクを先に開いても無効にならない）。設定後は「ホーム画面のアプリから新しいパスワードでログインしてください」と案内する
  - 同じ仕組みで、リーダーの追加を招待メールにもできる（Edge Function で `inviteUserByEmail`）
