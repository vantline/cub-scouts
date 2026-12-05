import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { db } from '../../db/db';
import { supabase } from '../../lib/supabase';
import { countPending } from '../../sync/queries';
import { Button, Card, Field, Input, Notice } from '../../app/ui';
import { useAuth } from './AuthProvider';
import { loadLastUser } from './lastUser';
import { authErrorMessage, loginSchema } from './password';

export function LoginPage() {
  const auth = useAuth();
  const [email, setEmail] = useState(() => loadLastUser()?.email ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (auth.status === 'signed-in') return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const parsed = loginSchema.safeParse({ email: email.trim(), password });
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    // 別のユーザーでログインすると、この端末のデータは消える（未送信があれば確認する）
    const last = loadLastUser();
    if (last?.email && last.email.toLowerCase() !== parsed.data.email.toLowerCase()) {
      const pending = await countPending(db);
      const message =
        `前にログインしていた ${last.email} の未送信の変更が ${pending} 件あります。\n` +
        '別のユーザーでログインすると、これらは消えます。続けますか？';
      if (pending > 0 && !window.confirm(message)) return;
    }
    setBusy(true);
    const { error: err } = await supabase.auth.signInWithPassword(parsed.data);
    setBusy(false);
    if (err) setError(authErrorMessage(err));
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-4">
      <h1 className="text-center text-2xl font-bold text-brand-900">カブ隊管理アプリ</h1>
      <Card>
        <form className="space-y-4" onSubmit={submit} noValidate>
          <Field label="メールアドレス">
            <Input
              type="email"
              autoComplete="username"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="パスワード">
            <Input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? 'ログイン中…' : 'ログイン'}
          </Button>
        </form>
      </Card>
      <p className="text-center text-sm text-gray-600">
        アカウントは隊長が発行します。パスワードを忘れたら隊長に連絡してください。
      </p>
    </main>
  );
}
