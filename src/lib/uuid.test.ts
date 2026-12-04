import { describe, expect, it } from 'vitest';
import { attendanceId, completionId, enrollmentId, newId } from './uuid';

describe('決定的なID', () => {
  it('同じ自然キーからは端末が違っても同じIDになる', () => {
    expect(attendanceId('a', 's')).toBe(attendanceId('a', 's'));
    expect(enrollmentId('s', 2026)).toBe(enrollmentId('s', 2026));
  });
  it('自然キーやテーブルが違えば別のIDになる', () => {
    expect(attendanceId('a', 's1')).not.toBe(attendanceId('a', 's2'));
    expect(completionId('s', 'i')).not.toBe(attendanceId('s', 'i'));
  });
  it('既存データとの互換のため、生成結果は固定（namespace を変えると壊れる）', () => {
    expect(attendanceId('a', 's')).toMatchInlineSnapshot(`"b742fcfd-fb22-5cad-bf90-0153eb42de18"`);
    expect(newId()).toMatch(/^[0-9a-f-]{36}$/);
  });
});
