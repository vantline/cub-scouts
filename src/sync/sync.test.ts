/**
 * 同期ロジックのテスト（docs/sync.md「テストすべきケース」）。
 * サーバーは本物の migration を適用した PGlite、端末は fake-indexeddb 上の Dexie。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createTestDb } from '../../supabase/tests/pglite';
import { createPgliteRemote, fakeAuth, type TestRemote } from '../test/pgliteRemote';
import { createDb, PULL_TABLES, type AppDb } from '../db/db';
import { patchRow, saveRow, softDelete } from '../db/write';
import { attendanceId } from '../lib/uuid';
import { SYNC_TIMEOUT_MESSAGE, SyncEngine } from './engine';
import { pullAll } from './pull';
import { countPending, listRejected } from './queries';
import { pushAll } from './push';
import { RemoteError } from './remote';

const TROOP = '00000000-0000-4000-8000-000000000001';
const ADMIN = '10000000-0000-4000-8000-000000000001';
const LEADER = '10000000-0000-4000-8000-000000000002';
const SCOUT = '20000000-0000-4000-8000-000000000001';
const ACTIVITY = '30000000-0000-4000-8000-000000000001';
const ATT = attendanceId(ACTIVITY, SCOUT);

type Device = { db: AppDb; remote: TestRemote; auth: ReturnType<typeof fakeAuth>; engine: SyncEngine };

let pg: PGlite;
let seq = 0;

function device(userId: string): Device {
  const db = createDb(`test-${++seq}`);
  const remote = createPgliteRemote(pg, userId);
  const auth = fakeAuth(userId);
  const engine = new SyncEngine({ db, remote, auth, isOnline: () => remote.online });
  return { db, remote, auth, engine };
}

/** 端末の時計を固定する（Date だけを差し替える。Dexie のタイマーは本物のまま） */
function setClock(iso: string) {
  vi.setSystemTime(new Date(iso));
}

const attendance = (status: 'present' | 'excused' | 'absent') => ({
  id: ATT,
  troop_id: TROOP,
  activity_id: ACTIVITY,
  scout_id: SCOUT,
  status,
  note: null,
});

async function serverAttendance() {
  const res = await pg.query<{ status: string; deleted_at: string | null }>(
    `select status, deleted_at from attendances where id = $1`,
    [ATT],
  );
  return res.rows[0];
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setClock('2026-12-06T09:00:00Z');
  pg = await createTestDb();
  await pg.exec(`
    insert into auth.users (id) values ('${ADMIN}'), ('${LEADER}');
    insert into troops (id, name) values ('${TROOP}', 'テスト隊');
    insert into members (troop_id, user_id, display_name, role) values
      ('${TROOP}', '${ADMIN}', '隊長', 'admin'),
      ('${TROOP}', '${LEADER}', '副長', 'leader');
    insert into scouts (id, troop_id, name, name_kana, client_updated_at)
      values ('${SCOUT}', '${TROOP}', '山田太郎', 'やまだたろう', '2026-12-01T00:00:00Z');
    insert into activities (id, troop_id, held_on, kind, title, client_updated_at)
      values ('${ACTIVITY}', '${TROOP}', '2026-12-06', 'troop_meeting', '隊集会', '2026-12-01T00:00:00Z');
  `);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('初回同期', () => {
  it('マスタと隊のデータを取り込み、cursor を保存する', async () => {
    const a = device(LEADER);
    const outcome = await a.engine.sync();
    expect(outcome.ok).toBe(true);
    expect(await a.db.troops.count()).toBe(1);
    expect(await a.db.members.count()).toBe(2);
    expect((await a.db.scouts.get(SCOUT))?._dirty).toBe(0);
    expect((await a.db.sync_state.get('scouts'))?.cursor).toMatch(/^2\d{3}-/);
    expect((await a.db.sync_state.get('*'))?.last_synced_at).toBe('2026-12-06T09:00:00.000Z');
  });

  it('隊のメンバーでなければ隊のデータは取らない', async () => {
    await pg.exec(`update members set active = false where user_id = '${LEADER}'`);
    const a = device(LEADER);
    await a.engine.sync();
    expect(await a.db.scouts.count()).toBe(0);
    expect(a.engine.status.get().noMembership).toBe(true);
  });
});

describe('オフラインで編集 → オンラインで送信', () => {
  it('送信後に _dirty が解除され、サーバーの値（server_updated_at 等）が入る', async () => {
    const a = device(LEADER);
    await a.engine.sync();
    a.remote.online = false;

    await saveRow('attendances', attendance('present'), a.db);
    expect(await countPending(a.db)).toBe(1);
    expect(await a.engine.sync()).toEqual({ ok: false, reason: 'offline' });
    expect(a.engine.status.get().online).toBe(false);
    expect(await countPending(a.db)).toBe(1);

    a.remote.online = true;
    expect((await a.engine.sync()).ok).toBe(true);
    expect(await countPending(a.db)).toBe(0);
    const local = await a.db.attendances.get(ATT);
    expect(local?._dirty).toBe(0);
    expect(local?.server_updated_at).toBeTruthy();
    expect(local?.updated_by).toBe(LEADER);
    expect((await serverAttendance()).status).toBe('present');
  });

  it('通信が途中で切れても未送信データは残り、次回送られる', async () => {
    const a = device(LEADER);
    await a.engine.sync();
    await saveRow('attendances', attendance('present'), a.db);
    a.remote.beforeUpsert = async () => {
      throw new RemoteError('network', 'Failed to fetch');
    };
    expect((await a.engine.sync()).ok).toBe(false);
    expect(await countPending(a.db)).toBe(1);
    a.remote.beforeUpsert = undefined;
    expect((await a.engine.sync()).ok).toBe(true);
    expect(await countPending(a.db)).toBe(0);
  });
});

describe('2端末が同じ出欠を編集した場合', () => {
  it('古い編集を後から push しても捨てられ、新しい値に揃う', async () => {
    const a = device(LEADER);
    const b = device(ADMIN);
    await a.engine.sync();
    await b.engine.sync();
    a.remote.online = false;

    setClock('2026-12-06T10:00:00Z');
    await saveRow('attendances', attendance('absent'), a.db); // A：古い編集（オフライン）
    setClock('2026-12-06T10:05:00Z');
    await saveRow('attendances', attendance('present'), b.db); // B：新しい編集
    await b.engine.sync();

    a.remote.online = true;
    await a.engine.sync();

    expect((await serverAttendance()).status).toBe('present');
    expect((await a.db.attendances.get(ATT))?.status).toBe('present');
    expect((await a.db.attendances.get(ATT))?._dirty).toBe(0);
  });

  it('新しい編集が後から push されれば、それが残り他端末にも伝わる', async () => {
    const a = device(LEADER);
    const b = device(ADMIN);
    await a.engine.sync();
    await b.engine.sync();

    setClock('2026-12-06T10:00:00Z');
    await saveRow('attendances', attendance('absent'), b.db);
    await b.engine.sync();
    setClock('2026-12-06T10:05:00Z');
    await saveRow('attendances', attendance('excused'), a.db);
    await a.engine.sync();
    await b.engine.sync();

    expect((await serverAttendance()).status).toBe('excused');
    expect((await b.db.attendances.get(ATT))?.status).toBe('excused');
  });

  it('端末の時計が遅れていて古い扱いになった編集も、push 直後にサーバーの値へ揃う', async () => {
    const a = device(LEADER);
    const b = device(ADMIN);
    setClock('2026-12-06T10:00:00Z');
    await saveRow('attendances', attendance('present'), b.db);
    await b.engine.sync();
    await a.engine.sync(); // A は B の行を取り込み済み（cursor が進んでいる）

    // A の時計が大きく遅れている：前回の値より 1ms だけ新しい時刻になる
    setClock('2026-12-06T09:00:00Z');
    await patchRow('attendances', ATT, { status: 'absent' }, a.db);
    // その前に B がさらに新しい編集を送っている
    setClock('2026-12-06T11:00:00Z');
    await patchRow('attendances', ATT, { status: 'excused' }, b.db);
    await b.engine.sync();

    await a.engine.sync();
    expect((await a.db.attendances.get(ATT))?.status).toBe('excused');
    expect(await countPending(a.db)).toBe(0);
  });
});

describe('push 中の再編集', () => {
  it('push 中に同じ行を再編集した場合は dirty のまま残り、次の同期で送られる', async () => {
    const a = device(LEADER);
    await a.engine.sync();
    setClock('2026-12-06T10:00:00Z');
    await saveRow('attendances', attendance('present'), a.db);

    let edited = false;
    a.remote.beforeUpsert = async () => {
      if (edited) return;
      edited = true;
      setClock('2026-12-06T10:00:01Z');
      await patchRow('attendances', ATT, { status: 'absent' }, a.db);
    };
    await pushAll(a.db, a.remote); // push だけを1回実行する
    expect((await serverAttendance()).status).toBe('present');
    const local = await a.db.attendances.get(ATT);
    expect(local?.status).toBe('absent');
    expect(local?._dirty).toBe(1);

    a.remote.beforeUpsert = undefined;
    await a.engine.sync();
    expect((await serverAttendance()).status).toBe('absent');
    expect((await a.db.attendances.get(ATT))?._dirty).toBe(0);
  });
});

describe('pull のマージ', () => {
  it('ローカルにある未送信の新しい編集は、サーバーの古い値で上書きされない', async () => {
    const a = device(LEADER);
    const b = device(ADMIN);
    await a.engine.sync();
    setClock('2026-12-06T10:00:00Z');
    await saveRow('attendances', attendance('absent'), b.db);
    await b.engine.sync();
    setClock('2026-12-06T10:05:00Z');
    await saveRow('attendances', attendance('present'), a.db);

    await pullAll(a.db, a.remote, LEADER); // push せずに pull だけ
    const local = await a.db.attendances.get(ATT);
    expect(local?.status).toBe('present');
    expect(local?._dirty).toBe(1);
  });

  it('ローカルの未送信編集よりサーバーが新しければ上書きして dirty を解除する', async () => {
    const a = device(LEADER);
    const b = device(ADMIN);
    await a.engine.sync();
    setClock('2026-12-06T10:00:00Z');
    await saveRow('attendances', attendance('present'), a.db);
    setClock('2026-12-06T10:05:00Z');
    await saveRow('attendances', attendance('absent'), b.db);
    await b.engine.sync();

    await pullAll(a.db, a.remote, LEADER);
    const local = await a.db.attendances.get(ATT);
    expect(local?.status).toBe('absent');
    expect(local?._dirty).toBe(0);
  });

  it('1ページに収まらない件数でも全件取り込み、終了する', async () => {
    await pg.exec(`
      insert into activities (id, troop_id, held_on, kind, title, client_updated_at)
      select gen_random_uuid(), '${TROOP}', '2026-12-06', 'group_event', 'bulk ' || g, now()
      from generate_series(1, 2500) g;
    `);
    const a = device(LEADER);
    await a.engine.sync();
    expect(await a.db.activities.count()).toBe(2501);
    // 2回目は lookback 分だけ再取得するが、件数は増えない
    await a.engine.sync();
    expect(await a.db.activities.count()).toBe(2501);
  });
});

describe('論理削除', () => {
  it('論理削除した行が他の端末に伝わる（行は消えない）', async () => {
    const a = device(LEADER);
    const b = device(ADMIN);
    await saveRow('attendances', attendance('present'), a.db);
    await a.engine.sync();
    await b.engine.sync();
    expect((await b.db.attendances.get(ATT))?.deleted_at).toBeNull();

    setClock('2026-12-06T10:00:00Z');
    await softDelete('attendances', ATT, a.db);
    await a.engine.sync();
    await b.engine.sync();

    expect((await serverAttendance()).deleted_at).not.toBeNull();
    const onB = await b.db.attendances.get(ATT);
    expect(onB?.deleted_at).not.toBeNull();
    expect(await b.db.attendances.count()).toBe(1);
  });

  it('削除後に同じスカウト×活動で作り直すと、同じIDの行が復活する', async () => {
    const a = device(LEADER);
    await saveRow('attendances', attendance('present'), a.db);
    await a.engine.sync();
    setClock('2026-12-06T10:00:00Z');
    await softDelete('attendances', ATT, a.db);
    await a.engine.sync();
    setClock('2026-12-06T10:01:00Z');
    await saveRow('attendances', attendance('absent'), a.db);
    await a.engine.sync();
    expect(await serverAttendance()).toEqual({ status: 'absent', deleted_at: null });
  });
});

describe('送信できない変更', () => {
  it('RLS で拒否された行だけを特定して記録し、同じバッチの他の行は送る', async () => {
    const a = device(LEADER); // 一般リーダーは scouts に書けない
    await a.engine.sync();
    setClock('2026-12-06T10:00:00Z');
    await patchRow('scouts', SCOUT, { note: 'リーダーが編集' }, a.db);
    const OTHER = '20000000-0000-4000-8000-000000000002';
    await saveRow(
      'scouts',
      { id: OTHER, troop_id: TROOP, name: '新人', name_kana: 'しんじん', gender: null, birth_date: null, joined_on: null,
        registration_no: null, school: null, status: 'active', left_on: null, note: null },
      a.db,
    );
    await saveRow('attendances', attendance('present'), a.db);

    expect((await a.engine.sync()).ok).toBe(true);
    const rejected = await listRejected(a.db);
    expect(rejected.map((r) => r.id).sort()).toEqual([SCOUT, OTHER].sort());
    expect(rejected[0].code).toBe('42501');
    expect((await serverAttendance()).status).toBe('present');
    expect(await countPending(a.db)).toBe(2);

    // 拒否済みの行は、再編集されるまで送り直さない
    a.remote.upsertCalls = 0;
    await a.engine.sync();
    expect(a.remote.upsertCalls).toBe(0);

    // 再編集すると再送の対象に戻る
    setClock('2026-12-06T10:10:00Z');
    await patchRow('scouts', SCOUT, { note: 'もう一度' }, a.db);
    expect((await listRejected(a.db)).map((r) => r.id)).toEqual([OTHER]);
  });
});

describe('認証', () => {
  it('再ログインが必要なときは同期を中断し、未送信データは消さない', async () => {
    const a = device(LEADER);
    await a.engine.sync();
    await saveRow('attendances', attendance('present'), a.db);
    a.auth.state = 'needs-login';
    expect(await a.engine.sync()).toEqual({ ok: false, reason: 'needs-login' });
    expect(a.engine.status.get().needsLogin).toBe(true);
    expect(await countPending(a.db)).toBe(1);

    a.auth.state = 'ok';
    expect((await a.engine.sync()).ok).toBe(true);
    expect(a.engine.status.get().needsLogin).toBe(false);
    expect(await countPending(a.db)).toBe(0);
  });

  it('トークン更新が通信エラーなら「再ログインが必要」にしない', async () => {
    const a = device(LEADER);
    a.auth.state = 'offline';
    expect(await a.engine.sync()).toEqual({ ok: false, reason: 'offline' });
    expect(a.engine.status.get().needsLogin).toBe(false);
  });
});

describe('排他', () => {
  it('同期中に呼ばれても多重実行せず、終わった後にもう1回だけ実行する', async () => {
    const a = device(LEADER);
    await a.engine.sync();
    let active = 0;
    let maxActive = 0;
    const original = a.remote.fetchChanges;
    let calls = 0;
    a.remote.fetchChanges = async (...args) => {
      active++;
      calls++;
      maxActive = Math.max(maxActive, active);
      try {
        return await original(...args);
      } finally {
        active--;
      }
    };
    const runs = [a.engine.sync(), a.engine.sync(), a.engine.sync()];
    expect(runs[0]).toBe(runs[1]);
    await Promise.all(runs);
    expect(maxActive).toBe(1);
    expect(calls).toBe(2 * PULL_TABLES.length); // 1回目 + まとめた再実行1回 × pull するテーブルの数
  });
});

describe('返ってこない通信', () => {
  it('制限時間を過ぎたら失敗として終わり、「同期中」のまま固まらない。次の同期は新しく実行される', async () => {
    const a = device(LEADER);
    await a.engine.sync();
    await saveRow('attendances', attendance('present'), a.db);

    // 通信が返ってこない（スマホで裏に回したときなど）
    const original = a.remote.fetchChanges;
    a.remote.fetchChanges = () => new Promise(() => {});
    const stuck = new SyncEngine({ db: a.db, remote: a.remote, auth: a.auth, isOnline: () => true, runTimeoutMs: 50 });
    const steps: (string | null)[] = [];
    stuck.status.subscribe(() => steps.push(stuck.status.get().step));

    expect(await stuck.sync()).toEqual({ ok: false, reason: 'error', message: SYNC_TIMEOUT_MESSAGE });
    expect(stuck.status.get()).toMatchObject({ phase: 'idle', step: null, lastError: SYNC_TIMEOUT_MESSAGE });
    // どこで止まったかが分かる
    expect(steps).toContain('受信：隊');
    // 送信は済んでいる
    expect(await countPending(a.db)).toBe(0);

    // 通信が戻れば、次の同期は前の（止まった）同期を待たずに成功する
    a.remote.fetchChanges = original;
    expect((await stuck.sync()).ok).toBe(true);
    expect(stuck.status.get()).toMatchObject({ phase: 'idle', lastError: null });
  });

  it('取り残された同期が後から終わっても、同期状態の表示を書き換えない', async () => {
    const a = device(LEADER);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const original = a.remote.fetchChanges;
    a.remote.fetchChanges = async (...args) => {
      await gate;
      return original(...args);
    };
    const engine = new SyncEngine({ db: a.db, remote: a.remote, auth: a.auth, isOnline: () => true, runTimeoutMs: 50 });
    expect((await engine.sync()).ok).toBe(false);

    release();
    await new Promise((r) => setTimeout(r, 200));
    expect(engine.status.get()).toMatchObject({ phase: 'idle', step: null, lastError: SYNC_TIMEOUT_MESSAGE });
  });
});
