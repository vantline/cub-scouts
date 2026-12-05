import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { Button, Card, Field, Input, Notice } from '../../app/ui';
import { useAuth } from './AuthProvider';
import { authErrorMessage, PASSWORD_MIN_LENGTH, passwordChangeSchema } from './password';

type Errors = { password?: string; confirm?: string; form?: string };

export function PasswordPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const signedIn = auth.status === 'signed-in' ? auth : null;
  const forced = signedIn?.mustChangePassword ?? false;
  const offline = signedIn?.offline ?? false;
  const [password, setPassword] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = passwordChangeSchema.safeParse({ password, confirm: confirmText });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) next[issue.path[0] as 'password' | 'confirm'] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    // パスワードの変更と初回フラグの解除を同時に行う（docs/auth-ops.md）
    const { error } = await supabase.auth.updateUser({ password, data: { must_change_password: false } });
    setBusy(false);
    if (error) {
      setErrors({ form: authErrorMessage(error) });
      return;
    }
    setDone(true);
    setTimeout(() => navigate('/', { replace: true }), 1200);
  };

  return (
    <main className="mx-auto max-w-sm space-y-4 p-4">
      <h1 className="text-xl font-bold">パスワード変更</h1>
      {forced && <Notice tone="warn">仮のパスワードでログインしています。自分のパスワードに変更してください。</Notice>}
      {offline && <Notice tone="warn">オフラインのため変更できません。電波の良い場所で開いてください。</Notice>}
      <Card>
        <form className="space-y-4" onSubmit={submit} noValidate>
          {signedIn?.email && (
            // パスワードマネージャーが正しいアカウントに保存できるように
            <input type="email" autoComplete="username" value={signedIn.email} readOnly hidden />
          )}
          <Field label={`新しいパスワード（${PASSWORD_MIN_LENGTH}文字以上）`} error={errors.password}>
            <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field label="新しいパスワード（確認）" error={errors.confirm}>
            <Input
              type="password"
              autoComplete="new-password"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
            />
          </Field>
          {errors.form && <Notice tone="error">{errors.form}</Notice>}
          {done && <Notice>変更しました。</Notice>}
          <Button type="submit" className="w-full" disabled={busy || done || offline}>
            {busy ? '変更中…' : '変更する'}
          </Button>
          {!forced && (
            <Button variant="secondary" className="w-full" onClick={() => navigate('/sync')}>
              戻る
            </Button>
          )}
        </form>
      </Card>
    </main>
  );
}
