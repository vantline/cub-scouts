import { describe, expect, it } from 'vitest';
import { formatBuildDate } from './AboutPage';

describe('formatBuildDate', () => {
  it('日本時間の日付にする（UTC の夜は翌日になる）', () => {
    expect(formatBuildDate('2026-12-06T01:00:00Z')).toBe('2026年12月6日');
    expect(formatBuildDate('2026-12-06T16:00:00Z')).toBe('2026年12月7日');
    expect(formatBuildDate('preview')).toBe('―');
  });
});
