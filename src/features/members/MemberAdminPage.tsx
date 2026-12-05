import { useCallback, useEffect, useState } from 'react';
import { syncEngine, useSyncStatus } from '../../sync';
import { Button, Card, Field, Input, Notice, Select } from '../../app/ui';
import { useMyMember } from './useMyMember';
import {
  addMember,
  generateTempPassword,
  listMembers,
  MEMBER_ROLE_LABELS,
  setMemberActive,
  setTempPassword,
  updateMember,
  wouldLeaveNoAdmin,
  type AdminMember,
  type MemberRole,
} from './memberAdmin';

const ROLES = Object.keys(MEMBER_ROLE_LABELS) as MemberRole[];

/** リーダー管理（admin だけ・オンラインのときだけ）。アカウントの作成だけは Supabase ダッシュボードで行う */
export function MemberAdminPage() {
  const me = useMyMember();
  const sync = useSyncStatus();
  if (me.state !== 'ok') return <p className="text-gray-500">読み込み中…</p>;
  if (!me.isAdmin) return <Notice tone="warn">リーダーの管理は管理者（隊長など）が行います。</Notice>;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">リーダー</h1>
      {sync.online ? (
        <MemberAdmin troopId={me.member.troop_id} myUserId={me.member.user_id} />
      ) : (
        <Notice tone="warn">リーダーの管理はサーバーで直接行うため、オンラインのときだけ使えます。</Notice>
      )}
    </div>
  );
}

function MemberAdmin({ troopId, myUserId }: { troopId: string; myUserId: string }) {
  const [members, setMembers] = useState<AdminMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setMembers(await listMembers(troopId));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [troopId]);
  useEffect(() => {
    void reload();
  }, [reload]);

  /** 変更を実行して一覧を取り直し、各端末の members にも届くよう同期を走らせる */
  const run = async (action: () => Promise<void>, done: string) => {
    setMessage(null);
    try {
      await action();
      setError(null);
      setMessage(done);
      await reload();
      void syncEngine.sync();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  return (
    <>
      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice>{message}</Notice>}
      {!members ? (
        !error && <p className="text-gray-500">読み込み中…</p>
      ) : (
        <ul className="space-y-2">
          {members.map((m) => (
            <MemberRow key={m.member_id} member={m} members={members} isMe={m.user_id === myUserId} run={run} />
          ))}
        </ul>
      )}
      <AddMemberForm troopId={troopId} run={run} />
    </>
  );
}

type Run = (action: () => Promise<void>, done: string) => Promise<boolean>;

function formatDateTime(ts: string | null): string {
  if (!ts) return 'まだログインしていません';
  return new Date(ts).toLocaleString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function MemberRow({ member: m, members, isMe, run }: { member: AdminMember; members: AdminMember[]; isMe: boolean; run: Run }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'password'>('view');
  const [name, setName] = useState(m.display_name);
  const [role, setRole] = useState<MemberRole>(m.role);
  const [password, setPassword] = useState('');
  const stopped = !m.active;

  const save = async () => {
    if (wouldLeaveNoAdmin(members, m.member_id, { role, active: m.active })) {
      window.alert('有効な管理者が1人もいなくなるため、変更できません。');
      return;
    }
    if (await run(() => updateMember(m.member_id, name, role), `${name.trim()}さんを更新しました。`)) setMode('view');
  };

  const toggleActive = async () => {
    const next = !m.active;
    if (!next && wouldLeaveNoAdmin(members, m.member_id, { role: m.role, active: false })) {
      window.alert('有効な管理者が1人もいなくなるため、停止できません。');
      return;
    }
    const text = next
      ? `${m.display_name}さんを再開しますか？\nまたログインしてアプリを使えるようになります。`
      : `${m.display_name}さんを停止しますか？\nログインできなくなり、隊のデータも見られなくなります。記録した内容は残ります。`;
    if (!window.confirm(text)) return;
    await run(() => setMemberActive(m.member_id, next), `${m.display_name}さんを${next ? '再開' : '停止'}しました。`);
  };

  const savePassword = async () => {
    if (!window.confirm(`${m.display_name}さんのパスワードを仮パスワードに置き換えますか？\n今のパスワードではログインできなくなります。`)) return;
    const ok = await run(
      () => setTempPassword(m.member_id, password),
      `${m.display_name}さんに仮パスワードを設定しました。メール以外（LINE・口頭など）で伝えてください。次にログインしたとき、パスワードの変更を求められます。`,
    );
    if (ok) setMode('view');
  };

  return (
    <li>
      <Card className={`space-y-2 p-3 ${stopped ? 'bg-gray-100' : ''}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`font-bold ${stopped ? 'text-gray-500' : ''}`}>{m.display_name}</span>
              {isMe && <span className="text-xs text-gray-500">（自分）</span>}
              <span className={`rounded px-1.5 text-xs ${m.role === 'admin' ? 'bg-brand-100 text-brand-800' : 'bg-gray-100 text-gray-700'}`}>
                {MEMBER_ROLE_LABELS[m.role]}
              </span>
              {stopped && <span className="rounded bg-red-100 px-1.5 text-xs text-red-800">停止中</span>}
              {!stopped && m.banned && <span className="rounded bg-red-100 px-1.5 text-xs text-red-800">ログイン停止中</span>}
            </div>
            <div className="truncate text-sm text-gray-600">{m.email ?? '（メールアドレスなし）'}</div>
            <div className="text-xs text-gray-500">最後のログイン：{formatDateTime(m.last_sign_in_at)}</div>
          </div>
          {mode === 'view' && (
            <div className="flex flex-wrap gap-1">
              <Button variant="secondary" className="text-sm" onClick={() => setMode('edit')}>
                編集
              </Button>
              {!isMe && (
                <>
                  <Button variant="secondary" className="text-sm" onClick={() => { setPassword(generateTempPassword()); setMode('password'); }}>
                    仮パスワード
                  </Button>
                  <Button variant={stopped ? 'secondary' : 'danger'} className="text-sm" onClick={() => void toggleActive()}>
                    {stopped ? '再開' : '停止'}
                  </Button>
                </>
              )}
            </div>
          )}
        </div>

        {mode === 'edit' && (
          <div className="space-y-2 rounded-lg bg-gray-50 p-2">
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="表示名">
                <Input value={name} maxLength={50} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label={isMe ? '権限（自分の権限は変えられません）' : '権限'}>
                <Select value={role} disabled={isMe} onChange={(e) => setRole(e.target.value as MemberRole)}>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {MEMBER_ROLE_LABELS[r]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="flex gap-2">
              <Button onClick={() => void save()} disabled={!name.trim()}>
                保存
              </Button>
              <Button variant="secondary" onClick={() => { setName(m.display_name); setRole(m.role); setMode('view'); }}>
                やめる
              </Button>
            </div>
          </div>
        )}

        {mode === 'password' && (
          <div className="space-y-2 rounded-lg bg-gray-50 p-2">
            <Field label="仮パスワード（10文字以上。メール以外で本人に伝える）">
              <div className="flex gap-2">
                <Input value={password} autoComplete="off" spellCheck={false} onChange={(e) => setPassword(e.target.value)} />
                <Button variant="secondary" className="shrink-0 text-sm" onClick={() => setPassword(generateTempPassword())}>
                  作り直す
                </Button>
              </div>
            </Field>
            <div className="flex gap-2">
              <Button onClick={() => void savePassword()} disabled={password.length < 10}>
                設定する
              </Button>
              <Button variant="secondary" onClick={() => setMode('view')}>
                やめる
              </Button>
            </div>
          </div>
        )}
      </Card>
    </li>
  );
}

function AddMemberForm({ troopId, run }: { troopId: string; run: Run }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<MemberRole>('leader');

  const add = async () => {
    const ok = await run(
      () => addMember(troopId, email, name, role),
      `${name.trim()}さんを追加しました。ダッシュボードで設定した仮パスワードを、メール以外で伝えてください。最初のログインでパスワードの変更を求められます。`,
    );
    if (ok) {
      setEmail('');
      setName('');
      setRole('leader');
    }
  };

  return (
    <Card className="space-y-3">
      <h2 className="font-bold">リーダーを追加</h2>
      <Notice>
        先に Supabase のダッシュボード（Authentication → Users → Add user → Create new user）で、メールアドレスと仮パスワードのアカウントを作ってください（Auto
        Confirm User にチェック）。ここではそのアカウントを隊のリーダーとして登録します。
      </Notice>
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label="メールアドレス">
          <Input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="表示名">
          <Input value={name} maxLength={50} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="権限">
          <Select value={role} onChange={(e) => setRole(e.target.value as MemberRole)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {MEMBER_ROLE_LABELS[r]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Button onClick={() => void add()} disabled={!email.trim() || !name.trim()}>
        追加
      </Button>
    </Card>
  );
}
