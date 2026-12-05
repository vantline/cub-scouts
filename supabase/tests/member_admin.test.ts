import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb, type Who } from './pglite';

const TROOP = '00000000-0000-4000-8000-000000000001';
const OTHER_TROOP = '00000000-0000-4000-8000-000000000002';
const ADMIN = '10000000-0000-4000-8000-000000000001';
const LEADER = '10000000-0000-4000-8000-000000000002';
const OUTSIDER = '10000000-0000-4000-8000-000000000003';
const NEWBIE = '10000000-0000-4000-8000-000000000004';

const admin: Who = { role: 'authenticated', uid: ADMIN };
const leader: Who = { role: 'authenticated', uid: LEADER };
const outsider: Who = { role: 'authenticated', uid: OUTSIDER };

let db: PGlite;
const memberId = async (uid: string) =>
  (await db.query<{ id: string }>(`select id from members where user_id = $1`, [uid])).rows[0].id;
const call = (who: Who, sql: string, params: unknown[] = []) => asUser(db, who, (tx) => tx.query<Record<string, unknown>>(sql, params));

beforeEach(async () => {
  db = await createTestDb();
  await db.exec(`
    insert into auth.users (id, email, raw_user_meta_data, last_sign_in_at) values
      ('${ADMIN}', 'admin@example.test', '{}', '2026-12-01T10:00:00Z'),
      ('${LEADER}', 'leader@example.test', '{}', null),
      ('${OUTSIDER}', 'other@example.test', '{}', null),
      ('${NEWBIE}', 'New@Example.test', null, null);
    insert into troops (id, name) values ('${TROOP}', 'テスト隊'), ('${OTHER_TROOP}', '別の隊');
    insert into members (troop_id, user_id, display_name, role) values
      ('${TROOP}', '${ADMIN}', '隊長', 'admin'),
      ('${TROOP}', '${LEADER}', '副長', 'leader'),
      ('${OTHER_TROOP}', '${OUTSIDER}', '他隊', 'admin');
  `);
});

describe('admin_list_members', () => {
  it('admin は自分の隊のリーダーをメール・最後のログイン付きで見られる', async () => {
    const r = await call(admin, `select * from admin_list_members($1)`, [TROOP]);
    expect(r.rows.map((x) => [x.display_name, x.role, x.email, x.banned])).toEqual([
      ['隊長', 'admin', 'admin@example.test', false],
      ['副長', 'leader', 'leader@example.test', false],
    ]);
    expect(r.rows[0].last_sign_in_at).not.toBeNull();
  });

  it('admin でない人・別の隊の admin・anon は使えない', async () => {
    await expect(call(leader, `select * from admin_list_members($1)`, [TROOP])).rejects.toThrow(/管理者だけ/);
    await expect(call(outsider, `select * from admin_list_members($1)`, [TROOP])).rejects.toThrow(/管理者だけ/);
    await expect(call({ role: 'anon' }, `select * from admin_list_members($1)`, [TROOP])).rejects.toThrow(/permission denied/);
  });

  it('内部用の関数は直接呼べない', async () => {
    await expect(call(admin, `select assert_troop_admin($1)`, [TROOP])).rejects.toThrow(/permission denied/);
  });
});

describe('admin_add_member', () => {
  it('メールアドレス（大文字小文字・前後の空白は無視）でアカウントを探して登録し、初回のパスワード変更を求める', async () => {
    await call(admin, `select admin_add_member($1, $2, $3, $4)`, [TROOP, '  new@example.TEST ', ' 新人 ', 'leader']);
    const m = await db.query(`select display_name, role, active, updated_by from members where user_id = $1`, [NEWBIE]);
    expect(m.rows[0]).toEqual({ display_name: '新人', role: 'leader', active: true, updated_by: ADMIN });
    const u = await db.query<{ raw_user_meta_data: Record<string, unknown> }>(`select raw_user_meta_data from auth.users where id = $1`, [NEWBIE]);
    expect(u.rows[0].raw_user_meta_data).toEqual({ must_change_password: true });
  });

  it('アカウントがない・登録済み・表示名が空・権限が不正ならエラー', async () => {
    await expect(call(admin, `select admin_add_member($1, $2, $3, $4)`, [TROOP, 'none@example.test', 'x', 'leader'])).rejects.toThrow(/アカウントがありません/);
    await expect(call(admin, `select admin_add_member($1, $2, $3, $4)`, [TROOP, 'leader@example.test', 'x', 'leader'])).rejects.toThrow(/すでに/);
    await expect(call(admin, `select admin_add_member($1, $2, $3, $4)`, [TROOP, 'new@example.test', '  ', 'leader'])).rejects.toThrow(/表示名/);
    await expect(call(admin, `select admin_add_member($1, $2, $3, $4)`, [TROOP, 'new@example.test', 'x', 'owner'])).rejects.toThrow(/権限/);
    await expect(call(leader, `select admin_add_member($1, $2, $3, $4)`, [TROOP, 'new@example.test', 'x', 'leader'])).rejects.toThrow(/管理者だけ/);
  });
});

describe('admin_update_member', () => {
  it('表示名と権限を変えられる。自分の権限は変えられない（表示名は変えられる）', async () => {
    const id = await memberId(LEADER);
    await call(admin, `select admin_update_member($1, $2, $3)`, [id, '副長（新）', 'admin']);
    expect((await db.query(`select display_name, role from members where id = $1`, [id])).rows[0]).toEqual({ display_name: '副長（新）', role: 'admin' });

    const me = await memberId(ADMIN);
    await expect(call(admin, `select admin_update_member($1, $2, $3)`, [me, '隊長', 'leader'])).rejects.toThrow(/自分の権限/);
    await call(admin, `select admin_update_member($1, $2, $3)`, [me, '隊長（山田）', 'admin']);
    expect((await db.query(`select display_name from members where id = $1`, [me])).rows[0]).toEqual({ display_name: '隊長（山田）' });
  });

  it('別の隊のリーダーは変えられない', async () => {
    await expect(call(admin, `select admin_update_member($1, $2, $3)`, [await memberId(OUTSIDER), 'x', 'leader'])).rejects.toThrow(/管理者だけ/);
  });
});

describe('admin_set_member_active', () => {
  it('停止するとログインも止め、再開すると戻す', async () => {
    const id = await memberId(LEADER);
    await call(admin, `select admin_set_member_active($1, false)`, [id]);
    expect((await db.query(`select active from members where id = $1`, [id])).rows[0]).toEqual({ active: false });
    expect((await db.query<{ b: string }>(`select banned_until::text as b from auth.users where id = $1`, [LEADER])).rows[0].b).toBe('infinity');
    expect((await call(admin, `select banned from admin_list_members($1) where user_id = $2`, [TROOP, LEADER])).rows[0]).toEqual({ banned: true });

    await call(admin, `select admin_set_member_active($1, true)`, [id]);
    expect((await db.query(`select active from members where id = $1`, [id])).rows[0]).toEqual({ active: true });
    expect((await db.query(`select banned_until from auth.users where id = $1`, [LEADER])).rows[0]).toEqual({ banned_until: null });
  });

  it('自分は停止できない', async () => {
    await expect(call(admin, `select admin_set_member_active($1, false)`, [await memberId(ADMIN)])).rejects.toThrow(/自分/);
  });
});

describe('有効な管理者を最低1人残す', () => {
  it('最後の admin は降格・停止できない（SQL で直接変えても止める）', async () => {
    await expect(db.query(`update members set role = 'leader' where user_id = $1`, [ADMIN])).rejects.toThrow(/管理者が1人もいなくなる/);
    await expect(db.query(`update members set active = false where user_id = $1`, [ADMIN])).rejects.toThrow(/管理者が1人もいなくなる/);
  });

  it('ほかに有効な admin がいれば変えられる', async () => {
    await call(admin, `select admin_update_member($1, $2, $3)`, [await memberId(LEADER), '副長', 'admin']);
    await db.query(`update members set role = 'leader' where user_id = $1`, [ADMIN]);
    expect((await db.query(`select role from members where user_id = $1`, [ADMIN])).rows[0]).toEqual({ role: 'leader' });
  });
});

describe('admin_set_temp_password', () => {
  it('仮パスワードを設定し、次のログインで変更を求める', async () => {
    await call(admin, `select admin_set_temp_password($1, $2)`, [await memberId(LEADER), 'temporary-pass']);
    const r = await db.query<{ ok: boolean; meta: Record<string, unknown> }>(
      `select encrypted_password = extensions.crypt('temporary-pass', encrypted_password) as ok, raw_user_meta_data as meta
       from auth.users where id = $1`,
      [LEADER],
    );
    expect(r.rows[0]).toEqual({ ok: true, meta: { must_change_password: true } });
  });

  it('10文字未満・自分・admin でない人はエラー', async () => {
    await expect(call(admin, `select admin_set_temp_password($1, $2)`, [await memberId(LEADER), 'short'])).rejects.toThrow(/10文字/);
    await expect(call(admin, `select admin_set_temp_password($1, $2)`, [await memberId(ADMIN), 'temporary-pass'])).rejects.toThrow(/自分/);
    await expect(call(leader, `select admin_set_temp_password($1, $2)`, [await memberId(ADMIN), 'temporary-pass'])).rejects.toThrow(/管理者だけ/);
  });
});
