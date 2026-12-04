# データモデル

DDLの正本は `supabase/migrations/` にある。この文書はその概要。

- `20261204000000_init.sql` … 初期スキーマ
- `20261204000100_harden_privileges.sql` … 権限の補強（TRUNCATE等の剥奪、今後作るテーブルの DELETE を既定で剥奪、RLSヘルパーを anon から呼べなくする）
- `20261205000000_grant_table_privileges.sql` … `authenticated` へのテーブル権限の付与（最近の Supabase は自動で付けないため。anon には付与しない、DELETE は付与しない）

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
| completions | ブック履修（細目の完了） | ○ | 全リーダー | (scout_id, item_id) 一意 |
| awards | 修了記録（章・課程） | ○ | 全リーダー | (scout_id, item_id) 一意 |

## 各テーブルの主な項目

**scouts**：name, name_kana, gender(male/female/other), birth_date, joined_on(登録日), registration_no(登録番号), school(小学校), status(active=在籍 / advanced=上進 / left=退団), left_on, note

**scout_private**：guardian_name(保護者氏名), address(住所)

**dens**：fiscal_year, name(例: 1組), leader_member_id(デンリーダー), sort_order

**enrollments**：fiscal_year, scout_id, den_id, grade(学年 1〜6), rank(課程 usagi/shika/kuma), role_term1〜3(前期・中期・後期の役割)

**activities**：held_on, kind(troop_meeting=隊集会 / den_meeting=組集会 / camp / event / other), title, place, target_den_id(null=隊全体), note

**attendances**：activity_id, scout_id, status(present=出席 / absent_notified=欠席・連絡あり / absent=欠席・連絡なし), note

**curriculum_items**（ツリー構造）
- book_type: cubbook / challenge
- parent_id / level(1=大分類, 2=中分類, 3=小分類)。レベル1のときだけ parent_id が null
- code: 表示とCSV取り込みの突き合わせに使う番号
- required_count: 修了に必要な子ノードの完了数（null の場合は全部必要）
- valid_from / valid_to: 教育規定の改定に対応するための有効期間

**completions**：scout_id, item_id(通常は末端ノード), completed_on, note。認定したリーダーは updated_by で表す

**awards**：scout_id, item_id(章・課程などの上位ノード), completed_on(修了日), awarded_on(授与日), note

## 未確定・要確認

- [ ] 年度の開始月（`troops.fiscal_year_start_month`、デフォルトは4）
- [ ] 学年と課程（うさぎ・しか・くま）の対応関係
- [ ] 役割の選択肢（デンコーチ等）を固定値にするか自由入力にするか
- [ ] 履修マスタの初期データ（カブブック・チャレンジ章の細目）。CSVフォーマットは下記で確定。今は**仮データ**（名前が【仮】、code が T で始まる）が入っている
- [x] 修了の自動判定 → 入れない。修了・授与は手動で記録する（required_count は目安として表示するだけ）
- [ ] scout_private を一般リーダーにもPCで見せるか（現状はadminのみ）

## 履修マスタCSV

```
book_type,code,parent_code,level,name,sort_order,required_count,valid_from,valid_to
cubbook,U,,1,うさぎ,1,,,
cubbook,U-1,U,2,（分類の名前）,1,,,
cubbook,U-1-1,U-1,3,（細目の名前）,1,,,
challenge,C01,,1,（章の名前）,1,2,,
challenge,C01-1,C01,2,（細目の名前）,1,,,
```

- 文字コードは UTF-8（BOM があってもよい）。セルにカンマや改行を含めるときは `"` で囲む
- `valid_from` / `valid_to` の列は省略できる（空欄は無期限、`YYYY-MM-DD`）
- `level` は 1〜3。level 1 は `parent_code` を空に、level 2・3 は同じ `book_type` の level が1つ上の項目を `parent_code` に書く
- `code` は `book_type` の中で一意。**id は (book_type, code) から UUIDv5 で決まる**（`curriculumItemId`）ので、同じ CSV を何度取り込んでも重複せず、変わった行だけ更新される
- CSV から消した項目は削除されない。廃止するときは `valid_to` を設定する（完了記録が残っている項目を消さないため）。`code` を変えると別の項目になる
- 完了（completions）を付けるのは末端の項目、修了（awards）を付けるのは level 1（課程・章）

取り込み手順（画面からは書き込まない：CLAUDE.md 方針2）

```
npx vite-node scripts/gen-curriculum.ts <CSVファイル> > <SQLファイル>
npx supabase db query --remote --yes -f <SQLファイル>
```

CSV に誤りがあればスクリプトは行番号付きでエラーを出し、SQL を作らない。仮データは `supabase/dev/curriculum_test.csv`（生成済み SQL は同じ名前の `.sql`）。
