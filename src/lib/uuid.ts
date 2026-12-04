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
export const awardId = (scoutId: string, itemId: string) =>
  v5(`award:${scoutId}:${itemId}`, APP_UUID_NAMESPACE);
export const enrollmentId = (scoutId: string, fiscalYear: number) =>
  v5(`enrollment:${scoutId}:${fiscalYear}`, APP_UUID_NAMESPACE);
