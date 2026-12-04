import { describe, expect, it } from 'vitest';
import { nextClientUpdatedAt } from './write';

describe('nextClientUpdatedAt', () => {
  it('通常は現在時刻', () => {
    expect(nextClientUpdatedAt('2026-12-06T10:00:00Z', new Date('2026-12-06T11:00:00Z'))).toBe('2026-12-06T11:00:00.000Z');
  });
  it('時計が戻っても前回より1ms新しくなる（サーバー形式の文字列でも比較できる）', () => {
    expect(nextClientUpdatedAt('2026-12-06T10:00:00+00:00', new Date('2026-12-06T09:00:00Z'))).toBe('2026-12-06T10:00:00.001Z');
  });
  it('新規作成時は現在時刻', () => {
    expect(nextClientUpdatedAt(undefined, new Date('2026-12-06T09:00:00Z'))).toBe('2026-12-06T09:00:00.000Z');
  });
});
