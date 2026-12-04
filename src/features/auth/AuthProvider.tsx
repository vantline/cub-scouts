import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { db } from '../../db/db';
import { supabase } from '../../lib/supabase';
import { clearLastUser, loadLastUser, saveLastUser } from './lastUser';

export type AuthState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | {
      status: 'signed-in';
      userId: string;
      email: string | null;
      mustChangePassword: boolean;
      /** セッションは確認できていないが、オフラインなので前回のユーザーとして使っている */
      offline: boolean;
    };

const AuthContext = createContext<AuthState>({ status: 'loading' });

export const useAuth = () => useContext(AuthContext);

/** ログイン中のユーザーID（RequireAuth の内側でだけ使う） */
export function useUserId(): string {
  const auth = useAuth();
  if (auth.status !== 'signed-in') throw new Error('ログインしていません');
  return auth.userId;
}

/**
 * 認証状態を管理する。
 * getSession() はローカルに保存されたセッションを読むだけなので、起動時にネットワークを待たない。
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;

    const apply = async (session: Session | null) => {
      if (session) {
        const previous = loadLastUser();
        if (previous && previous.id !== session.user.id) {
          // 別のユーザーでログインした：前のユーザーのデータを残さない
          await resetLocalDb();
        }
        saveLastUser({ id: session.user.id, email: session.user.email ?? null });
        if (cancelled) return;
        setState({
          status: 'signed-in',
          userId: session.user.id,
          email: session.user.email ?? null,
          mustChangePassword: session.user.user_metadata?.must_change_password === true,
          offline: false,
        });
        return;
      }
      const last = loadLastUser();
      if (last && !navigator.onLine) {
        // オフラインでは認証で UI を止めない。同期はオンラインに戻ってから
        if (!cancelled) setState({ status: 'signed-in', userId: last.id, email: last.email, mustChangePassword: false, offline: true });
        return;
      }
      if (!cancelled) setState({ status: 'signed-out' });
    };

    supabase.auth
      .getSession()
      .then(({ data }) => apply(data.session))
      .catch(() => apply(null));
    // コールバック内で supabase の他のメソッドを await しないこと（supabase-js の制約）
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return;
      void apply(session);
    });
    const onOnline = () => {
      void supabase.auth.getSession().then(({ data: d }) => apply(d.session));
    };
    window.addEventListener('online', onOnline);
    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
      window.removeEventListener('online', onOnline);
    };
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

async function resetLocalDb() {
  await db.delete();
  await db.open();
}

/**
 * ログアウト：セッションを消し、ローカルDBを削除して再読み込みする。
 * 未送信の確認は呼び出し側で行う。
 */
export async function signOut() {
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) {
    // オフラインなどで失敗しても、この端末のセッションは必ず消す
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('sb-') && key.endsWith('-auth-token')) localStorage.removeItem(key);
    }
  }
  clearLastUser();
  await db.delete();
  location.replace('/login');
}
