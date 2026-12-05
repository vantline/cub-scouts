# データモデル

DDLの正本は `supabase/migrations/` にある。この文書はその概要。

- `20261204000000_init.sql` … 初期スキーマ
- `20261204000100_harden_privileges.sql` … 権限の補強（TRUNCATE等の剥奪、今後作るテーブルの DELETE を既定で剥奪、RLSヘルパーを anon から呼べなくする）
- `20261205000000_grant_table_privileges.sql` … `authenticated` へのテーブル権限の付与（最近の Supabase は自動で付けないため。anon には付与しない、DELETE は付与しない）
- `20261206000000_spec_revision.sql` … 仕様の見直し（活動の種別を4種に、出欠を5種に、履修マスタを 分類→課目→細目 に。既存の行も書き換える）
- `20261207000000_scout_status_and_roles.sql` … 管理画面（スカウトの状態を 在籍／休隊／退団 に。上進は在籍に戻す。役割を 組長／次長 に限る）
- `20261208000000_commendations.sql` … 表彰（commendations）
- `20261209000000_member_admin.sql` … リーダー管理の DB 関数（`admin_list_members` / `admin_add_member` / `admin_update_member` / `admin_set_member_active` / `admin_set_temp_password`。security definer で、最初に呼んだ人がその隊の admin か確かめる。anon からは呼べない）と、有効な管理者を最低1人残すトリガー（`trg_keep_one_admin`）
- `20261210000000_sign_checks.sql` … サインの確認（sign_checks）
- `20261211000000_troop_settings.sql` … 隊の設定（`troops.stall_days`：カブブックが進んでいないと判定する日数。7〜180、既定45）

トリガー・RLS・権限のテストは `supabase/tests/`（PGlite 上で migration を適用して実行する。`pnpm test`）。

## 共通カラム（同期対象テーブル）

| カラム | 型 | 説明 |
|---|---|---|
| id | uuid | 主キー。クライアントで生成（自然キーがあるテーブルはUUIDv5） |
| troop_id | uuid | 隊。RLSの単位 |
| client_updated_at | timestamptz | 端末で編集した時刻。**競合判定に使う** |
| server_updated_at | timestamptz | サーバーで更新された時刻（トリガーで設定）。**差分取得に使う** |
| updated_by | uuid | 更新したユーザー（トリガーで `auth.uid()` を設定。偽装できない） |
| deleted_at | timestamptz | 論理削除 |

## テーブル一覧

| テーブル | 和名 | 同期 | 書込権限 | 主な制約 |
|---|---|---|---|---|
| troops | 隊 | pullのみ | admin | — |
| members | リーダー | pullのみ | admin | (troop_id, user_id) 一意 |
| scouts | スカウト | ○ | admin | (troop_id, registration_no) 一意 |
| scout_private | スカウト個人情報 | **×（端末に保存しない）** | admin（読取もadminのみ） | scout_id 主キー |
| dens | 組（年度ごと） | ○ | admin | — |
| enrollments | 年度所属 | ○ | admin | (scout_id, fiscal_year) 一意 |
| activities | 活動 | ○ | 全リーダー | — |
| attendances | 出欠 | ○ | 全リーダー | (activity_id, scout_id) 一意 |
| curriculum_items | 履修マスタ | pullのみ | いずれかの隊のadmin | (book_type, code) 一意 |
| completions | 履修の完了（カブブックの細目・チャレンジ章の課目） | ○ | 全リーダー | (scout_id, item_id) 一意 |
| awards | カブブックの課程（年次）の修了 | ○ | 全リーダー | (scout_id, item_id) 一意 |
| commendations | 表彰（個人賞・組賞） | ○ | 全リーダー | kind に応じて scout_id / den_id のどちらか一方 |
| sign_checks | サインの確認のチェック | ○ | 全リーダー | completion_id 一意 |

## 各テーブルの主な項目

**scouts**：name, name_kana, gender(male/female/other), birth_date, joined_on(登録日), registration_no(登録番号), school(小学校), status(active=在籍 / suspended=休隊 / left=退団), left_on(休隊日・退団日), note
  - birth_date はアプリで必須（学年・年次の計算に使う。DB は null を許す）。上進は記録しない（小6 になると自動で名簿から外れる）

**scout_private**：guardian_name(保護者氏名), address(住所)

**dens**：fiscal_year, name(例: 1組), leader_member_id(デンリーダー), sort_order

**enrollments**：fiscal_year, scout_id, den_id, grade(学年 1〜6), rank(課程 usagi/shika/kuma), role_term1〜3(前期・中期・後期の役割)
  - 組（den_id）と役割だけを使う。grade・rank は使わない（生年月日から計算する。`docs/screens.md`「名簿に入るスカウト」）。role_term1〜3 は leader=組長 / sub_leader=次長 / null に限る（中期 role_term2 はくまが3人以上の組だけ使う）。enrollments の行がない人は「組が未設定」

**activities**：held_on(活動日), kind(troop_meeting=隊集会 / den_meeting=組集会 / group_event=団行事 / district_event=地区行事), title, place, note。target_den_id は使わない（「対象」は廃止。活動は全員が対象）

**attendances**：activity_id, scout_id, status(present=出席 / absent=欠席 / excused=公休 / late=遅刻 / early_leave=早退), note。出席率は（出席・遅刻・早退・公休）÷（対象だった活動の数）。入隊前・休隊／退団後の活動は、出欠がなければ対象外

**curriculum_items**（ツリー構造。1テーブルで両方のブックを持つ）

| book_type | level 1 | level 2 | level 3 | level 4 | 完了を付ける段 | 修了記録 |
|---|---|---|---|---|---|---|
| cubbook | 年次（うさぎ・しか・くま） | 分類 | 課目 | 細目 | 細目（level 4） | 年次（level 1）に awards |
| challenge | 分類 | 課目（＝章） | 細目 | — | 課目（level 2）。細目は表示だけ | なし（取得日＝完了日） |

- parent_id：level 1 のときだけ null
- code：表示とCSV取り込みの突き合わせに使う番号（下記「履修マスタCSV」）。画面には最後の番号だけを出す
- 年次ノードの code は U（うさぎ）/ S（しか）/ K（くま）。enrollments.rank と対応させる（`src/features/curriculum/tree.ts` の `RANK_ROOT_CODES`）
- required_count：使わない（修了は手動で記録する）
- valid_from / valid_to：教育規定の改定に対応するための有効期間

**completions**：scout_id, item_id(カブブックは細目、チャレンジ章は課目), completed_on(完了日・取得日), note。認定したリーダーは updated_by で表す

**awards**：scout_id, item_id(カブブックの年次ノード), completed_on(修了日), awarded_on(授与日), note

**commendations**（表彰。`docs/screens.md`「表彰の仕様」）：activity_id(紐づく活動), kind(individual=個人賞 / den=組賞), title(賞の名前。自由入力), scout_id(個人賞の受賞者), den_id(組賞の組), note
- kind = individual なら scout_id 必須・den_id は null、kind = den なら den_id 必須・scout_id は null（check 制約）
- id は UUIDv4（同じ活動で同じ賞を2回出すこともあるので、自然キーから作らない）
- 組賞を受けたスカウトは保存しない。出欠から毎回計算する（下記の画面の仕様）
- 賞にポイントや優劣は持たせない
- 賞の名前は空白だけ・100文字超を受け付けない（`commendations_title_check`）

**sign_checks**（サインの確認。`docs/screens.md`「サインの確認」）：completion_id(完了記録。1件に1行。id は UUIDv5), completed_on(チェックしたときの完了日)。チェックを外すと論理削除、付け直すと復活。updated_by がチェックしたリーダー
- 完了記録の completed_on と違えば（別の日に付け直した）チェックは無効として扱う（`checkedCompletionIds`）
- completions の updated_by（認定したリーダー）を上書きしないよう、completions の列にせず別テーブルにした

## 未確定・要確認

- [ ] 年度の開始月（`troops.fiscal_year_start_month`、デフォルトは4）
- [x] 学年と課程（うさぎ・しか・くま）の対応関係 → 生年月日から学年を計算し、小3=うさぎ・小4=しか・小5=くま（4/2〜翌年4/1 生まれが同学年。年度開始月に関係なく4月始まり）
- [x] 役割の選択肢 → 固定値で 組長／次長 だけ。くまが3人以上の組だけ中期がある
- [x] 履修マスタの初期データ → 元表の Excel（分類課目細目.xlsx）から `supabase/master/curriculum.csv` を作って取り込む。以前の仮データ（code が T で始まる）は論理削除した（`supabase/dev/retire_curriculum_test.sql`）
- [x] 修了の自動判定 → 入れない。修了・授与は手動で記録する（required_count は目安として表示するだけ）
- [x] scout_private を一般リーダーにもPCで見せるか → 見せない（admin のみ）。スカウトの基本情報は全リーダーが閲覧できる

## 履修マスタCSV

```
book_type,code,parent_code,level,name,sort_order,required_count,valid_from,valid_to
cubbook,U,,1,うさぎ,1,,,
cubbook,U-1,U,2,信仰とたしなみ,1,,,
cubbook,U-1-1,U-1,3,笑顔,1,,,
cubbook,U-1-1-1,U-1-1,4,食事の時に、感謝を言葉で表す。,1,,,
challenge,1,,1,社会生活,1,,,
challenge,1-1,1,2,国際,1,,,
challenge,1-1-1,1-1,3,国際連合旗の図柄を覚えて、その意味が説明できる。,1,,,
```

code の付け方（元表の番号から作る。**id は (book_type, code) から決まるので、一度取り込んだら変えない**）
- カブブック：年次 `U`/`S`/`K` → 分類 `U-分類番号` → 課目 `U-分類番号-課目番号` → 細目 `U-分類番号-課目番号-細目番号`
- チャレンジ章：分類 `分類番号` → 課目 `分類番号-課目番号` → 細目 `分類番号-課目番号-細目番号`

- 文字コードは UTF-8（BOM があってもよい）。セルにカンマや改行を含めるときは `"` で囲む
- `valid_from` / `valid_to` の列は省略できる（空欄は無期限、`YYYY-MM-DD`）
- `level` は cubbook が 1〜4、challenge が 1〜3。level 1 は `parent_code` を空に、それ以外は同じ `book_type` の level が1つ上の項目を `parent_code` に書く
- `required_count` の列は省略できる（使わない）
- `code` は `book_type` の中で一意。**id は (book_type, code) から UUIDv5 で決まる**（`curriculumItemId`）ので、同じ CSV を何度取り込んでも重複せず、変わった行だけ更新される
- CSV から消した項目は削除されない。廃止するときは `valid_to` を設定する（完了記録が残っている項目を消さないため）。`code` を変えると別の項目になる

取り込み手順（画面からは書き込まない：CLAUDE.md 方針2）。元表の Excel を直したら、上から順に流す

```
npx vite-node scripts/xlsx-to-curriculum-csv.ts <分類課目細目.xlsx> > supabase/master/curriculum.csv
npx vite-node scripts/gen-curriculum.ts supabase/master/curriculum.csv > supabase/master/curriculum.sql
npx supabase db query --remote --yes -f supabase/master/curriculum.sql
```

- 元表はシート「カブブック」（年次,分類番号,分類,課目番号,課目,細目番号,細目）と「チャレンジ章」（分類番号,分類,課目番号,課目,細目番号,細目）。読み方は `src/features/curriculum/masterSheet.ts`
- 誤りがあればスクリプトは行番号付きでエラーを出し、ファイルを作らない
- `supabase/master/curriculum.csv` はテスト（`masterSheet.test.ts`）でも検証し、PGlite に取り込めることを確かめている
