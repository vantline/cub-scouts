import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb, upsert } from './pglite';

const TROOP = '00000000-0000-4000-8000-000000000001';
const OTHER_TROOP = '00000000-0000-4000-8000-000000000002';
const ADMIN = '10000000-0000-4000-8000-000000000001';
const LEADER = '10000000-0000-4000-8000-000000000002';
const OUTSIDER = '10000000-0000-4000-8000-000000000003';
const SCOUT = '20000000-0000-4000-8000-000000000001';
const ACTIVITY = '30000000-0000-4000-8000-000000000001';
const ATT = '40000000-0000-4000-8000-000000000001';

const admin = { role: 'authenticated', uid: ADMIN } as const;
const leader = { role: 'authenticated', uid: LEADER } as const;
const outsider = { role: 'authenticated', uid: OUTSIDER } as const;

let db: PGlite;

beforeEach(async () => {
  db = await createTestDb();
  // 初期セットアップ（service role 相当＝スーパーユーザーで実行）
  await db.exec(`
    insert into auth.users (id) values ('${ADMIN}'), ('${LEADER}'), ('${OUTSIDER}');
    insert into troops (id, name) values ('${TROOP}', 'テスト隊'), ('${OTHER_TROOP}', '別の隊');
    insert into members (troop_id, user_id, display_name, role) values
      ('${TROOP}', '${ADMIN}', '隊長', 'admin'),
      ('${TROOP}', '${LEADER}', '副長', 'leader'),
      ('${OTHER_TROOP}', '${OUTSIDER}', '他隊', 'admin');
  `);
  await asUser(db, admin, (tx) =>
    upsert(tx, 'scouts', {
      id: SCOUT, troop_id: TROOP, name: '山田太郎', name_kana: 'やまだたろう',
      client_updated_at: '2026-12-01T00:00:00Z',
    }),
  );
  await asUser(db, leader, (tx) =>
    upsert(tx, 'activities', {
      id: ACTIVITY, troop_id: TROOP, held_on: '2026-12-06', kind: 'troop_meeting', title: '隊集会',
      client_updated_at: '2026-12-01T00:00:00Z',
    }),
  );
});

const attendance = (status: string, clientUpdatedAt: string) => ({
  id: ATT, troop_id: TROOP, activity_id: ACTIVITY, scout_id: SCOUT, status,
  client_updated_at: clientUpdatedAt,
});

async function readAttendance() {
  const res = await db.query<Record<string, unknown>>(`select * from attendances where id = $1`, [ATT]);
  return res.rows[0];
}

describe('tg_sync_row（LWW）', () => {
  it('新しい client_updated_at の upsert は反映され、server_updated_at と updated_by が付く', async () => {
    await asUser(db, leader, (tx) => upsert(tx, 'attendances', attendance('present', '2026-12-06T01:00:00Z')));
    const before = await readAttendance();
    expect(before.updated_by).toBe(LEADER);

    const rows = await asUser(db, admin, (tx) =>
      upsert(tx, 'attendances', attendance('absent', '2026-12-06T02:00:00Z')),
    );
    expect(rows).toHaveLength(1);
    const after = await readAttendance();
    expect(after.status).toBe('absent');
    expect(after.updated_by).toBe(ADMIN);
    expect((after.server_updated_at as Date).getTime()).toBeGreaterThan((before.server_updated_at as Date).getTime());
  });

  it('古い（または同一の）client_updated_at の upsert は黙って捨てられ、returning も空になる', async () => {
    await asUser(db, leader, (tx) => upsert(tx, 'attendances', attendance('present', '2026-12-06T02:00:00Z')));
    const older = await asUser(db, admin, (tx) =>
      upsert(tx, 'attendances', attendance('absent', '2026-12-06T01:00:00Z')),
    );
    const same = await asUser(db, admin, (tx) =>
      upsert(tx, 'attendances', attendance('excused', '2026-12-06T02:00:00Z')),
    );
    expect(older).toHaveLength(0);
    expect(same).toHaveLength(0);
    expect((await readAttendance()).status).toBe('present');
  });

  it('updated_by はクライアントから偽装できない', async () => {
    await asUser(db, leader, (tx) =>
      upsert(tx, 'attendances', { ...attendance('present', '2026-12-06T01:00:00Z'), updated_by: ADMIN }),
    );
    expect((await readAttendance()).updated_by).toBe(LEADER);
  });

  it('troop_id は更新で付け替えられない', async () => {
    await asUser(db, admin, (tx) =>
      upsert(tx, 'scouts', {
        id: SCOUT, troop_id: TROOP, name: '山田太郎', name_kana: 'やまだたろう', note: '更新',
        client_updated_at: '2026-12-02T00:00:00Z',
      }),
    );
    // スーパーユーザーで直接 update しても troop_id は戻される
    await db.query(`update scouts set troop_id = $1, client_updated_at = '2026-12-03T00:00:00Z' where id = $2`, [OTHER_TROOP, SCOUT]);
    const res = await db.query<{ troop_id: string; note: string }>(`select troop_id, note from scouts where id = $1`, [SCOUT]);
    expect(res.rows[0]).toEqual({ troop_id: TROOP, note: '更新' });
  });

  it('論理削除は通常の upsert で伝わる', async () => {
    await asUser(db, leader, (tx) => upsert(tx, 'attendances', attendance('present', '2026-12-06T01:00:00Z')));
    await asUser(db, leader, (tx) =>
      upsert(tx, 'attendances', { ...attendance('present', '2026-12-06T02:00:00Z'), deleted_at: '2026-12-06T02:00:00Z' }),
    );
    expect((await readAttendance()).deleted_at).not.toBeNull();
  });
});

describe('RLS と権限', () => {
  it('一般リーダーは scouts に書き込めない', async () => {
    await expect(
      asUser(db, leader, (tx) =>
        upsert(tx, 'scouts', {
          id: '20000000-0000-4000-8000-000000000099', troop_id: TROOP, name: 'x', name_kana: 'x',
          client_updated_at: '2026-12-06T00:00:00Z',
        }),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('他の隊のデータは読めず、書き込めない', async () => {
    const rows = await asUser(db, outsider, (tx) => tx.query(`select * from scouts`));
    expect(rows.rows).toHaveLength(0);
    await expect(
      asUser(db, outsider, (tx) => upsert(tx, 'attendances', attendance('present', '2026-12-06T01:00:00Z'))),
    ).rejects.toThrow(/row-level security/);
  });

  it('authenticated でも物理削除・TRUNCATE はできない', async () => {
    await expect(asUser(db, admin, (tx) => tx.query(`delete from scouts`))).rejects.toThrow(/permission denied/);
    await expect(asUser(db, admin, (tx) => tx.query(`truncate attendances`))).rejects.toThrow(/permission denied/);
  });

  it('authenticated は同期に必要なテーブルを読める（GRANT 漏れで permission denied にならない）', async () => {
    for (const table of ['troops', 'members', 'curriculum_items', 'scouts', 'dens', 'enrollments',
      'activities', 'attendances', 'completions', 'awards', 'commendations', 'sign_checks']) {
      await expect(asUser(db, leader, (tx) => tx.query(`select * from ${table}`)), table).resolves.toBeDefined();
    }
    const troops = await asUser(db, leader, (tx) => tx.query(`select id from troops`));
    expect(troops.rows).toEqual([{ id: TROOP }]);
  });

  it('anon は何も読めない', async () => {
    await expect(asUser(db, { role: 'anon' }, (tx) => tx.query(`select * from troops`))).rejects.toThrow(/permission denied/);
  });

  it('scout_private は admin だけが読める', async () => {
    await db.query(`insert into scout_private (scout_id, troop_id, address) values ($1, $2, '東京都')`, [SCOUT, TROOP]);
    const asLeader = await asUser(db, leader, (tx) => tx.query(`select * from scout_private`));
    const asAdmin = await asUser(db, admin, (tx) => tx.query(`select * from scout_private`));
    expect(asLeader.rows).toHaveLength(0);
    expect(asAdmin.rows).toHaveLength(1);
  });

  it('migration 適用後に作るテーブルも authenticated から DELETE が剥奪される', async () => {
    await db.exec(`create table public.future_table (id int primary key)`);
    await expect(asUser(db, admin, (tx) => tx.query(`delete from future_table`))).rejects.toThrow(/permission denied/);
  });
});

describe('2026-12 の仕様見直し（制約）', () => {
  it('出欠は5種類だけ、活動の種別は4種類だけ受け付ける', async () => {
    await asUser(db, leader, (tx) => upsert(tx, 'attendances', attendance('early_leave', '2026-12-06T01:00:00Z')));
    expect((await readAttendance()).status).toBe('early_leave');
    await expect(
      asUser(db, leader, (tx) => upsert(tx, 'attendances', attendance('absent_notified', '2026-12-06T02:00:00Z'))),
    ).rejects.toThrow(/attendances_status_check/);
    await expect(
      asUser(db, leader, (tx) =>
        upsert(tx, 'activities', {
          id: ACTIVITY, troop_id: TROOP, held_on: '2026-12-06', kind: 'camp', title: 'x',
          client_updated_at: '2026-12-02T00:00:00Z',
        }),
      ),
    ).rejects.toThrow(/activities_kind_check/);
  });

  it('履修マスタはカブブックだけ4段まで', async () => {
    const ins = (book: string, code: string, parent: string | null, level: number) =>
      db.query(
        `insert into curriculum_items (id, book_type, parent_id, level, code, name)
         values (gen_random_uuid(), $1, (select id from curriculum_items where book_type = $1 and code = $2), $3, $4, $4)`,
        [book, parent, level, code],
      );
    await ins('cubbook', 'U', null, 1);
    await ins('cubbook', 'U-1', 'U', 2);
    await ins('cubbook', 'U-1-1', 'U-1', 3);
    await ins('cubbook', 'U-1-1-1', 'U-1-1', 4);
    await ins('challenge', '1', null, 1);
    await ins('challenge', '1-1', '1', 2);
    await ins('challenge', '1-1-1', '1-1', 3);
    await expect(ins('challenge', '1-1-1-1', '1-1-1', 4)).rejects.toThrow(/curriculum_items_level_check/);
  });
});

describe('2026-12 管理画面（スカウトの状態・組の役割）', () => {
  const scoutRow = (status: string, at: string) => ({
    id: SCOUT, troop_id: TROOP, name: '山田太郎', name_kana: 'やまだたろう', status, left_on: '2026-12-01',
    client_updated_at: at,
  });

  it('スカウトの状態は 在籍・休隊・退団 だけ受け付ける（上進はない）', async () => {
    await asUser(db, admin, (tx) => upsert(tx, 'scouts', scoutRow('suspended', '2026-12-02T00:00:00Z')));
    const res = await db.query<{ status: string }>(`select status from scouts where id = $1`, [SCOUT]);
    expect(res.rows[0].status).toBe('suspended');
    await expect(
      asUser(db, admin, (tx) => upsert(tx, 'scouts', scoutRow('advanced', '2026-12-03T00:00:00Z'))),
    ).rejects.toThrow(/scouts_status_check/);
  });

  it('役割は 組長（leader）・次長（sub_leader）・なし だけ。年度所属の書込は admin だけ', async () => {
    const enrollment = (role: string | null, at: string) => ({
      id: '50000000-0000-4000-8000-000000000001', troop_id: TROOP, fiscal_year: 2026, scout_id: SCOUT,
      role_term1: role, role_term2: null, role_term3: 'sub_leader', client_updated_at: at,
    });
    await asUser(db, admin, (tx) => upsert(tx, 'enrollments', enrollment('leader', '2026-12-02T00:00:00Z')));
    await expect(
      asUser(db, admin, (tx) => upsert(tx, 'enrollments', enrollment('den_coach', '2026-12-03T00:00:00Z'))),
    ).rejects.toThrow(/enrollments_role_term1_check/);
    await expect(
      asUser(db, leader, (tx) => upsert(tx, 'enrollments', enrollment(null, '2026-12-04T00:00:00Z'))),
    ).rejects.toThrow(/row-level security/);
  });
});

describe('2026-12 表彰', () => {
  const row = (extra: Record<string, unknown>) => ({
    id: '60000000-0000-4000-8000-000000000001', troop_id: TROOP, activity_id: ACTIVITY, kind: 'individual', title: 'がんばった賞',
    scout_id: SCOUT, den_id: null, client_updated_at: '2026-12-02T00:00:00Z', ...extra,
  });

  it('全リーダーが登録でき、個人賞はスカウト・組賞は組のどちらか一方だけ', async () => {
    await asUser(db, leader, (tx) => upsert(tx, 'commendations', row({})));
    const res = await db.query<{ updated_by: string }>(`select updated_by from commendations`);
    expect(res.rows[0].updated_by).toBe(LEADER);
    await expect(
      asUser(db, leader, (tx) => upsert(tx, 'commendations', row({ id: '60000000-0000-4000-8000-000000000002', kind: 'den' }))),
    ).rejects.toThrow(/commendations_target_check/);
    await expect(
      asUser(db, leader, (tx) => upsert(tx, 'commendations', row({ id: '60000000-0000-4000-8000-000000000003', title: '  ' }))),
    ).rejects.toThrow(/commendations_title_check/);
    await expect(
      asUser(db, outsider, (tx) => upsert(tx, 'commendations', row({ id: '60000000-0000-4000-8000-000000000004' }))),
    ).rejects.toThrow(/row-level security/);
  });
});

describe('2026-12 サインの確認', () => {
  const ITEM = '70000000-0000-4000-8000-000000000001';
  const COMPLETION = '71000000-0000-4000-8000-000000000001';
  const check = (extra: Record<string, unknown>) => ({
    id: '72000000-0000-4000-8000-000000000001', troop_id: TROOP, completion_id: COMPLETION, completed_on: '2026-12-06',
    client_updated_at: '2026-12-06T01:00:00Z', ...extra,
  });

  beforeEach(async () => {
    await db.query(`insert into curriculum_items (id, book_type, level, code, name, sort_order) values ($1, 'cubbook', 1, 'K', 'くま', 1)`, [ITEM]);
    await asUser(db, admin, (tx) =>
      upsert(tx, 'completions', {
        id: COMPLETION, troop_id: TROOP, scout_id: SCOUT, item_id: ITEM, completed_on: '2026-12-06', client_updated_at: '2026-12-06T00:00:00Z',
      }),
    );
  });

  it('全リーダーがチェックでき、チェックした人が残る。完了記録の認定者は変わらない', async () => {
    await asUser(db, leader, (tx) => upsert(tx, 'sign_checks', check({})));
    const res = await db.query(`select updated_by, deleted_at from sign_checks`);
    expect(res.rows).toEqual([{ updated_by: LEADER, deleted_at: null }]);
    const c = await db.query(`select updated_by from completions where id = $1`, [COMPLETION]);
    expect(c.rows).toEqual([{ updated_by: ADMIN }]);
  });

  it('チェックを外す（論理削除）と、ほかのリーダーの新しい操作が勝つ（LWW）', async () => {
    await asUser(db, leader, (tx) => upsert(tx, 'sign_checks', check({})));
    await asUser(db, admin, (tx) => upsert(tx, 'sign_checks', check({ deleted_at: '2026-12-06T02:00:00Z', client_updated_at: '2026-12-06T02:00:00Z' })));
    await asUser(db, leader, (tx) => upsert(tx, 'sign_checks', check({ client_updated_at: '2026-12-06T01:30:00Z' })));
    const res = await db.query<{ deleted_at: unknown }>(`select deleted_at from sign_checks`);
    expect(res.rows[0].deleted_at).not.toBeNull();
  });

  it('別の隊のリーダーはチェックできない。1つの完了記録に1行だけ', async () => {
    await expect(asUser(db, outsider, (tx) => upsert(tx, 'sign_checks', check({})))).rejects.toThrow(/row-level security/);
    await asUser(db, leader, (tx) => upsert(tx, 'sign_checks', check({})));
    await expect(
      asUser(db, leader, (tx) => upsert(tx, 'sign_checks', check({ id: '72000000-0000-4000-8000-000000000002' }))),
    ).rejects.toThrow(/sign_checks_completion_id_key/);
  });
});

describe('2026-12 隊の設定', () => {
  it('判定日数は既定 45 日。admin だけが変えられ、7〜180 日に限る', async () => {
    expect((await db.query(`select stall_days from troops where id = $1`, [TROOP])).rows).toEqual([{ stall_days: 45 }]);
    await asUser(db, admin, (tx) => tx.query(`update troops set stall_days = 30 where id = $1`, [TROOP]));
    const after = await db.query<{ stall_days: number; updated_by: string }>(`select stall_days, updated_by from troops where id = $1`, [TROOP]);
    expect(after.rows[0]).toEqual({ stall_days: 30, updated_by: ADMIN });

    // admin でないリーダーの更新は RLS で 0 件になる
    const res = await asUser(db, leader, (tx) => tx.query(`update troops set stall_days = 60 where id = $1`, [TROOP]));
    expect(res.affectedRows).toBe(0);
    await expect(asUser(db, admin, (tx) => tx.query(`update troops set stall_days = 3 where id = $1`, [TROOP]))).rejects.toThrow(
      /troops_stall_days_check/,
    );
  });
});
