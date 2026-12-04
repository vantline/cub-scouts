/**
 * この端末で最後にログインしたユーザー。
 * - オフラインでセッションを確認できないときも、このユーザーとして UI を使えるようにする（docs/auth-ops.md）
 * - 別のユーザーでログインしたときに、前のユーザーのローカルDBを消すために使う
 */
const KEY = 'cub-scouts.lastUser';

export type LastUser = { id: string; email: string | null };

export function loadLastUser(): LastUser | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as LastUser) : null;
  } catch {
    return null;
  }
}

export function saveLastUser(user: LastUser): void {
  localStorage.setItem(KEY, JSON.stringify(user));
}

export function clearLastUser(): void {
  localStorage.removeItem(KEY);
}
