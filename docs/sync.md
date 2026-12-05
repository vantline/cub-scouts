# オフライン同期仕様

## 基本原則

- UIは **Dexie（IndexedDB）だけ** を読み書きする。Supabaseに直接書き込むのは `src/sync/` の処理だけ
- 競合は **行単位のLWW**。`client_updated_at` が新しい方を採用する
- LWWの判定は **サーバーのトリガー（`tg_sync_row`）** が行う。古い編集のupdateは黙って捨てられる
- 差分取得には **`server_updated_at`** を使う。端末の時計は信用しない

## ローカル（Dexie）のスキーマ

- サーバーの同期対象テーブルを同じ名前、同じカラムで持つ
- 各行にローカル専用のフラグ `_dirty: 0 | 1` を追加する（1＝未送信）。booleanはインデックスに使えないので数値にする
- サーバーに拒否された編集にはローカル専用の `_rejected: { client_updated_at, code, message }` を付ける（インデックスなし）。`_` で始まるカラムはサーバーへ送らない
- `sync_state` テーブルを用意し、テーブルごとに `{ table, cursor: string(ISO), last_synced_at }` を保存する
- `scout_private` は保存しない

```ts
db.version(1).stores({
  scouts:       'id, troop_id, _dirty, status',
  dens:         'id, troop_id, _dirty, fiscal_year',
  enrollments:  'id, troop_id, _dirty, [scout_id+fiscal_year], fiscal_year',
  activities:   'id, troop_id, _dirty, held_on',
  attendances:  'id, troop_id, _dirty, [activity_id+scout_id], activity_id, scout_id',
  completions:  'id, troop_id, _dirty, [scout_id+item_id], scout_id, item_id',
  awards:       'id, troop_id, _dirty, [scout_id+item_id], scout_id',
  curriculum_items: 'id, parent_id, book_type',
  members:      'id, user_id',
  troops:       'id',
  sync_state:   'table',
});
// v2：表彰を追加
db.version(2).stores({
  commendations: 'id, troop_id, _dirty, activity_id, scout_id',
});
// v3：サインの確認を追加
db.version(3).stores({
  sign_checks: 'id, troop_id, _dirty, completed_on',
});
```

## 書き込み（ローカル）

1. 行を作成または更新する際に `client_updated_at = new Date().toISOString()` と `_dirty = 1` を設定する
   - ただし前回の `client_updated_at` 以下になる場合（端末の時計が戻った、同じミリ秒に2回編集した）は **前回 + 1ms** にする。古い値だとトリガーに捨てられ、push 中の再編集の検出もできなくなるため
2. 削除するときは `deleted_at = now` と `_dirty = 1` を設定する（行は消さない）
3. 書き込んだら同期処理に「変更あり」を通知する（オンラインならデバウンスしてpushする）

実装は `src/db/write.ts`（`saveRow` / `patchRow` / `softDelete`）。**UIはDexieのテーブルへ直接 put しない。**

## 決定的なID（UUIDv5）

別々の端末で同じ「スカウト×活動」の出欠を新規作成しても同じIDになるように、自然キーを持つテーブルは UUIDv5 でIDを生成する。

| テーブル | name（v5の入力） |
|---|---|
| attendances | `attendance:${activity_id}:${scout_id}` |
| completions | `completion:${scout_id}:${item_id}` |
| awards | `award:${scout_id}:${item_id}` |
| enrollments | `enrollment:${scout_id}:${fiscal_year}` |
| sign_checks | `sign_check:${completion_id}` |

namespaceにはアプリ固有の固定UUIDを1つ決めて `src/lib/uuid.ts` に定数として置く。サーバー側にも自然キーのunique制約があり、トリガーで `id` を変更できないようにしているので、二重に守られる。

## push

1. テーブルを**親から子の順**に処理する：scouts → dens → enrollments → activities → attendances → completions → sign_checks → awards → commendations
2. 各テーブルについて `_dirty = 1` の行（拒否済みで再編集されていない行は除く）を最大500件ずつ取り出し、ローカル専用のカラムと `server_updated_at` / `updated_by` を除いて `supabase.from(t).upsert(rows, { onConflict: 'id', defaultToNull: false }).select()` を送る
3. 成功したら、**送信時点の client_updated_at から変わっていない行だけ** を更新する（push中に再編集された行はdirtyのまま残す）
   - 返ってきた行（＝書き込まれた行）は、サーバーの値（`server_updated_at`、`updated_by` を含む）で置き換えて `_dirty = 0` にする
4. サーバー側で古い編集として捨てられた行はエラーにならず、`select()` の結果に含まれない。その行は **id で取り直してローカルをサーバーの値に揃え、`_dirty = 0` にする**（cursor より前に取り込み済みの行は次の pull では戻ってこないため）
5. 拒否（RLS違反 42501/403、制約違反 23xxx、不正な値 22xxx）はリトライしても失敗する
   - 500件のバッチで拒否されたら、1件ずつ送り直してどの行が原因かを特定する（他の行は通常どおり送られる）
   - 原因の行には `_rejected` を付けて「送信できない変更」として画面に表示する。dirty のまま残し、**再編集されるまでは送らない**
6. 通信エラー・認証エラー・5xx は同期全体を中断する（未送信のデータはそのまま残る）

## pull

0. 順序は troops → members → curriculum_items → 同期対象テーブル（push と同じ順）。members を取り込んだ後、自分の行（`user_id` = 自分、`active`）から隊を決め、同期対象テーブルは `troop_id` で絞り込む（`(troop_id, server_updated_at)` インデックスを使うため）。所属がなければ隊のデータは取らない
1. テーブルごとに `cursor` を読む（初回は `1970-01-01`）
2. `server_updated_at > cursor - 5秒` を条件に、`order by server_updated_at, id` で1000件ずつ取得する。5秒さかのぼるのは、同時にコミットされた行を取りこぼさないため（重複して取得しても冪等なので問題ない）
   - 2ページ目以降は `(server_updated_at, id) > (前ページの最後の行)` のキーセットで取る。5秒の範囲に1000件以上あっても無限ループにならないようにするため
   - タイムスタンプの比較は必ず `Date.parse` した数値で行う（端末は `...Z`、PostgREST は `...+00:00` 形式で返す）
3. 取得した行をマージする
   - ローカルに同じIDの行がない → 追加する
   - ローカルの行が `_dirty = 0` → 上書きする
   - ローカルの行が `_dirty = 1` → `client_updated_at` を比べて、サーバーの方が新しければ上書きして `_dirty = 0` にし、そうでなければローカルを残す
4. 取得した中で最大の `server_updated_at` を新しい `cursor` として保存する。**ページごとに**マージと同じトランザクションで保存する（cursor は戻さない。サーバーの文字列をそのまま保存してマイクロ秒を落とさない）

## 同期のタイミング

- 起動時（ログイン済みの場合）
- `online` イベントが起きたとき
- `visibilitychange` でフォーカスが戻ったとき
- オンラインの間は3分ごと
- ローカルに書き込んだ後（デバウンス5秒）
- 手動の「同期」ボタン

同期は多重に実行しない（実行中フラグで排他する）。実行中に呼ばれた場合は、終わった後にもう1回だけ実行する（実行中の書き込みを取りこぼさないため）。順序は **push → pull** とする。

### 時間制限（返ってこない通信で固まらないように）

- **通信ごと**：Supabase クライアントのすべての通信（API・認証）に30秒の時間制限を付ける（`src/lib/fetchWithTimeout.ts`）。時間切れは通信エラー（再試行できる失敗）として扱う。スマホでアプリを裏に回したときに送りかけていた通信が、前面に戻っても返ってこないことがあるため。トークンの更新が返ってこないと、supabase-js は後続の通信もすべて待たせる
- **同期1回ごと**：push → pull の全体に3分の制限時間を付ける（`SYNC_RUN_TIMEOUT_MS`）。過ぎたら終わっていない処理を待たずに失敗として返し、「同期中」を解除する。次の同期は新しく実行される
  - 取り残された処理が後から進んでも、同期状態の表示は書き換えない
  - データは行ごとに `client_updated_at` を比べて書くので壊れない。cursor が古い値に戻ることはあるが、次回その分を受信し直すだけ

## 同期状態の表示

- 未送信の件数（全テーブルの `_dirty = 1` の件数の合計）
- 最終同期時刻
- オフライン、再ログインが必要、送信できない変更あり、の各状態
- 同期中は、いま何をしているか（「ログインの確認」「送信：出欠」「受信：履修マスタ」など）。止まったときにどこで止まったかを見るため
- 直近の同期のエラー。初回の同期が終わっていないときは、ホームにもエラーと同期画面への案内を出す

## 認証との関係

- 同期の前に `supabase.auth.getSession()` を呼び、期限が切れていれば `refreshSession()` を呼ぶ。失敗したら「再ログインが必要」の状態にして同期を中断する。ただし通信できずに失敗した場合（`getSession()` 内部の更新を含む）は「オフライン」として扱い、再ログインを求めない。**未送信のデータは消さない**
- オフラインのときは認証エラーを出さない

## 実装の配置

| ファイル | 役割 |
|---|---|
| `src/sync/remote.ts` | サーバー通信の抽象（`Remote` / `AuthGate`）とエラー分類 |
| `src/sync/supabaseRemote.ts` | supabase-js による実装 |
| `src/sync/push.ts` / `pull.ts` / `merge.ts` | push、pull、マージ判定 |
| `src/sync/engine.ts` | 認証確認 → push → pull、排他、状態更新 |
| `src/sync/scheduler.ts` | 同期のタイミング |
| `src/sync/status.ts` / `queries.ts` | 同期状態（一時的な状態はストア、件数・最終同期時刻は Dexie から） |
| `src/sync/index.ts` | アプリ用の組み立てと `useSyncStatus()` |

テストは本物の migration を適用した PGlite（WASM版Postgres）をサーバーとして使う（`src/test/pgliteRemote.ts`）。トリガー・RLS・制約が本番と同じように効く。

## テストすべきケース（Vitest）

- オフラインで編集 → オンラインで送信 → `_dirty` が解除される
- 2端末が同じ出欠を編集した場合、新しい方が残る（古い方のpushは捨てられ、pullで正しい値に揃う）
- push中に同じ行を再編集した場合、dirtyのまま残る
- pullのマージで、ローカルにある未送信の新しい編集が守られる
- 論理削除した行が他の端末に伝わる
