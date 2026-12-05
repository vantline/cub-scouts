import { v4, v5 } from 'uuid';

/**
 * UUIDv5 の namespace（アプリ固有の固定値）。
 * ⚠ 一度でもデータを作ったら絶対に変更しないこと。同じ自然キーから別のIDが生成され、重複行になる。
 */
export const APP_UUID_NAMESPACE = '9fe5032d-9067-45aa-948f-da239ebfe08a';

/** 自然キーを持たない行のID */
export const newId = (): string => v4();

/** 自然キーを持つテーブルの決定的ID（docs/sync.md「決定的なID」） */
export const attendanceId = (activityId: string, scoutId: string) =>
  v5(`attendance:${activityId}:${scoutId}`, APP_UUID_NAMESPACE);
export const completionId = (scoutId: string, itemId: string) =>
  v5(`completion:${scoutId}:${itemId}`, APP_UUID_NAMESPACE);
/** サインの確認のチェック（完了記録1件に1行） */
export const signCheckId = (completionId: string) => v5(`sign_check:${completionId}`, APP_UUID_NAMESPACE);
export const awardId = (scoutId: string, itemId: string) =>
  v5(`award:${scoutId}:${itemId}`, APP_UUID_NAMESPACE);
export const enrollmentId = (scoutId: string, fiscalYear: number) =>
  v5(`enrollment:${scoutId}:${fiscalYear}`, APP_UUID_NAMESPACE);

/**
 * 履修マスタの決定的ID。CSV の (book_type, code) から作るので、同じ CSV を何度取り込んでも同じ行になる。
 * （curriculum_items はサーバー側で作るが、CSV の再取り込みで更新できるようにクライアントと同じ方式にする）
 */
export const curriculumItemId = (bookType: string, code: string) =>
  v5(`curriculum:${bookType}:${code}`, APP_UUID_NAMESPACE);
