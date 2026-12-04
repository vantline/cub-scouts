import { describe, expect, it } from 'vitest';
import { authErrorMessage, loginSchema, passwordChangeSchema } from './password';

describe('passwordChangeSchema', () => {
  it('10文字未満は不可', () => {
    expect(passwordChangeSchema.safeParse({ password: '123456789', confirm: '123456789' }).success).toBe(false);
  });
  it('確認用と一致しなければ不可', () => {
    const r = passwordChangeSchema.safeParse({ password: '1234567890', confirm: '1234567891' });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path).toEqual(['confirm']);
  });
  it('10文字以上で一致すれば可', () => {
    expect(passwordChangeSchema.safeParse({ password: '1234567890', confirm: '1234567890' }).success).toBe(true);
  });
});

describe('loginSchema', () => {
  it('メールアドレスの形式を確かめる', () => {
    expect(loginSchema.safeParse({ email: 'x', password: 'p' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'a@example.com', password: 'p' }).success).toBe(true);
  });
});

describe('authErrorMessage', () => {
  it('主なエラーを日本語にする', () => {
    expect(authErrorMessage({ code: 'invalid_credentials', message: 'Invalid login credentials' })).toBe(
      'メールアドレスかパスワードが違います',
    );
    expect(authErrorMessage({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' })).toMatch(/通信できません/);
  });
});
