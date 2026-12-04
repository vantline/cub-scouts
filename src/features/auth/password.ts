import { z } from 'zod';

/** Supabase の「Minimum password length」と合わせる（docs/setup.md「3.」） */
export const PASSWORD_MIN_LENGTH = 10;

export const passwordChangeSchema = z
  .object({
    password: z.string().min(PASSWORD_MIN_LENGTH, `${PASSWORD_MIN_LENGTH}文字以上にしてください`),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { message: '確認用のパスワードが一致しません', path: ['confirm'] });

export const loginSchema = z.object({
  email: z.email('メールアドレスの形式が正しくありません'),
  password: z.string().min(1, 'パスワードを入力してください'),
});

/** Supabase Auth のエラーを日本語にする */
export function authErrorMessage(error: { code?: string; message: string; name?: string } | null): string {
  if (!error) return '';
  if (error.name === 'AuthRetryableFetchError' || /fetch/i.test(error.message)) {
    return '通信できません。電波の良い場所でもう一度試してください';
  }
  switch (error.code) {
    case 'invalid_credentials':
      return 'メールアドレスかパスワードが違います';
    case 'same_password':
      return '今と違うパスワードにしてください';
    case 'weak_password':
      return 'パスワードが簡単すぎます。もっと長く、推測されにくいものにしてください';
    case 'user_banned':
      return 'このアカウントは利用停止されています。隊長に連絡してください';
    case 'over_request_rate_limit':
      return '試行回数が多すぎます。しばらく待ってから試してください';
    default:
      return `エラーが発生しました（${error.message}）`;
  }
}
