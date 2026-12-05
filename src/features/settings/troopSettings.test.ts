import { describe, expect, it, vi } from 'vitest';

// supabase クライアントは環境変数がないと作れないので、検証だけをテストする
vi.mock('../../lib/supabase', () => ({ supabase: {} }));
const { parseStallDays } = await import('./troopSettings');

describe('parseStallDays', () => {
  it('7〜180 の整数だけ受け付ける', () => {
    expect(parseStallDays(' 45 ')).toBe(45);
    expect(parseStallDays('7')).toBe(7);
    expect(parseStallDays('180')).toBe(180);
    expect(parseStallDays('6')).toMatch(/7〜180日/);
    expect(parseStallDays('181')).toMatch(/7〜180日/);
    expect(parseStallDays('4.5')).toMatch(/数字/);
    expect(parseStallDays('')).toMatch(/数字/);
  });
});
