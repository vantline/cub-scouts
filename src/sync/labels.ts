/** 同期するテーブルの日本語名（同期画面の表示用） */
export const TABLE_LABELS: Record<string, string> = {
  troops: '隊',
  members: 'メンバー',
  curriculum_items: '履修マスタ',
  scouts: 'スカウト',
  dens: '組',
  enrollments: '年度所属',
  activities: '活動',
  attendances: '出欠',
  completions: 'ブック履修',
  awards: '修了記録',
  commendations: '表彰',
  sign_checks: 'サインの確認',
};

export const tableLabel = (table: string) => TABLE_LABELS[table] ?? table;
