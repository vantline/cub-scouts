import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { z } from 'zod';
import { db, type Scout } from '../../db/db';
import { saveRow, softDelete } from '../../db/write';
import { newId } from '../../lib/uuid';
import { todayLocal } from '../../lib/dates';
import { Button, Card, Field, Input, Notice, Segmented, Select, Textarea } from '../../app/ui';
import { useSyncStatus } from '../../sync';
import { RANK_LABELS } from '../curriculum/tree';
import { useFiscalYear } from '../fiscalYear/useFiscalYear';
import { useMyMember } from '../members/useMyMember';
import {
  gradeLabel,
  normalizeScoutStatus,
  rankForGrade,
  schoolGrade,
  SCOUT_STATUS_LABELS,
  SCOUT_STATUSES,
  type ScoutStatus,
} from './eligibility';
import { ScoutCommendations } from '../commendations/ScoutCommendations';
import { fetchScoutPrivate, saveScoutPrivate, type ScoutPrivate } from './scoutPrivate';

const GENDER_LABELS: Record<NonNullable<Scout['gender']>, string> = { male: '男', female: '女', other: 'その他' };

const optionalDate = z.union([z.literal(''), z.iso.date('日付の形式が正しくありません')]);
const text = (max: number) => z.string().trim().max(max, `${max}文字以内にしてください`);

const schema = z
  .object({
    name: text(50).min(1, '氏名を入力してください'),
    name_kana: text(50).min(1, 'ふりがなを入力してください'),
    gender: z.enum(['', 'male', 'female', 'other']),
    birth_date: z.iso.date('生年月日を入力してください（学年・年次の計算に使います）'),
    joined_on: optionalDate,
    registration_no: text(30),
    school: text(50),
    status: z.enum(SCOUT_STATUSES as [ScoutStatus, ...ScoutStatus[]]),
    left_on: optionalDate,
    note: text(1000),
  })
  .superRefine((v, ctx) => {
    if (v.status !== 'active' && !v.left_on) {
      ctx.addIssue({ code: 'custom', path: ['left_on'], message: `${SCOUT_STATUS_LABELS[v.status]}日を入力してください` });
    }
  });
type FormValues = z.input<typeof schema>;
type Errors = Partial<Record<keyof FormValues, string>>;

/** スカウトの登録（/admin/scouts/new）・詳細と編集（/admin/scouts/:id）。一般リーダーは閲覧だけ */
export function ScoutFormPage() {
  const { id } = useParams();
  const me = useMyMember();
  const existing = useLiveQuery(async () => (id ? ((await db.scouts.get(id)) ?? null) : null), [id]);

  if (me.state !== 'ok' || existing === undefined) return <p className="text-gray-500">読み込み中…</p>;
  if (id && (!existing || existing.deleted_at)) return <Notice tone="warn">このスカウトは見つかりません（削除された可能性があります）。</Notice>;
  if (!id && !me.isAdmin) return <Notice tone="warn">スカウトの登録は管理者（隊長など）が行います。</Notice>;
  return <ScoutDetail key={id ?? 'new'} existing={existing} troopId={me.member.troop_id} canEdit={me.isAdmin} />;
}

function ScoutDetail({ existing, troopId, canEdit }: { existing: Scout | null; troopId: string; canEdit: boolean }) {
  const [tab, setTab] = useState<'basic' | 'private'>('basic');
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{existing ? existing.name : 'スカウトを登録'}</h1>
      {existing && canEdit && (
        <Segmented
          value={tab}
          options={[
            ['basic', '基本情報'],
            ['private', '保護者・住所'],
          ]}
          onChange={setTab}
        />
      )}
      {tab === 'basic' || !existing ? (
        <>
          <ScoutForm existing={existing} troopId={troopId} canEdit={canEdit} />
          {existing && <ScoutCommendations scoutId={existing.id} troopId={troopId} />}
        </>
      ) : (
        <PrivatePanel scout={existing} troopId={troopId} />
      )}
    </div>
  );
}

function ScoutForm({ existing, troopId, canEdit }: { existing: Scout | null; troopId: string; canEdit: boolean }) {
  const navigate = useNavigate();
  const { fiscalYear } = useFiscalYear();
  const [values, setValues] = useState<FormValues>(() => ({
    name: existing?.name ?? '',
    name_kana: existing?.name_kana ?? '',
    gender: existing?.gender ?? '',
    birth_date: existing?.birth_date ?? '',
    joined_on: existing?.joined_on ?? '',
    registration_no: existing?.registration_no ?? '',
    school: existing?.school ?? '',
    status: existing ? normalizeScoutStatus(existing.status) : 'active',
    left_on: existing?.left_on ?? '',
    note: existing?.note ?? '',
  }));
  const [errors, setErrors] = useState<Errors>({});
  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  const grade = schoolGrade(values.birth_date || null, fiscalYear);
  const rank = rankForGrade(grade);

  const changeStatus = (status: ScoutStatus) =>
    setValues((v) => ({ ...v, status, left_on: status === 'active' ? '' : v.left_on || todayLocal() }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = schema.safeParse(values);
    const next: Errors = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) next[issue.path[0] as keyof FormValues] ??= issue.message;
    }
    // 登録番号は隊の中で一意（サーバーの制約で拒否される前に知らせる）
    const regNo = values.registration_no.trim();
    if (regNo) {
      const dup = await db.scouts
        .where('troop_id')
        .equals(troopId)
        .filter((s) => s.deleted_at === null && s.id !== existing?.id && s.registration_no === regNo)
        .first();
      if (dup) next.registration_no ??= `この登録番号は ${dup.name} さんが使っています`;
    }
    if (!parsed.success || Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }
    const v = parsed.data;
    await saveRow('scouts', {
      id: existing?.id ?? newId(),
      troop_id: troopId,
      name: v.name,
      name_kana: v.name_kana,
      gender: v.gender || null,
      birth_date: v.birth_date,
      joined_on: v.joined_on || null,
      registration_no: v.registration_no || null,
      school: v.school || null,
      status: v.status,
      left_on: v.status === 'active' ? null : v.left_on || null,
      note: v.note || null,
    });
    navigate('/admin/scouts', { replace: true });
  };

  const remove = async () => {
    if (!existing) return;
    if (
      !window.confirm(
        `「${existing.name}」を削除しますか？\n誤って登録したときだけ削除してください。やめた場合は状態を「退団」にします（記録が残ります）。`,
      )
    )
      return;
    await softDelete('scouts', existing.id);
    navigate('/admin/scouts', { replace: true });
  };

  const statusLabel = SCOUT_STATUS_LABELS[values.status];
  return (
    <>
      <Card>
        <form className="space-y-4" onSubmit={submit} noValidate>
          <fieldset disabled={!canEdit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="氏名" error={errors.name}>
                <Input value={values.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" />
              </Field>
              <Field label="ふりがな" error={errors.name_kana}>
                <Input value={values.name_kana} onChange={(e) => set('name_kana', e.target.value)} autoComplete="off" />
              </Field>
              <Field label="生年月日" error={errors.birth_date}>
                <Input type="date" value={values.birth_date} onChange={(e) => set('birth_date', e.target.value)} />
              </Field>
              <div>
                <span className="mb-1 block text-sm font-medium text-gray-700">{fiscalYear}年度の学年・年次</span>
                <p className="flex min-h-11 items-center rounded-xl bg-gray-100 px-3 text-gray-800">
                  {grade === null ? '生年月日から計算します' : `${gradeLabel(grade)}・${rank ? RANK_LABELS[rank] : '名簿の対象外（小3〜小5 ではない）'}`}
                </p>
              </div>
              <Field label="性別（任意）" error={errors.gender}>
                <Select value={values.gender} onChange={(e) => set('gender', e.target.value as FormValues['gender'])}>
                  <option value="">未選択</option>
                  {Object.entries(GENDER_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="小学校（任意）" error={errors.school}>
                <Input value={values.school} onChange={(e) => set('school', e.target.value)} />
              </Field>
              <Field label="入隊日（任意）" error={errors.joined_on}>
                <Input type="date" value={values.joined_on} onChange={(e) => set('joined_on', e.target.value)} />
              </Field>
              <Field label="登録番号（任意）" error={errors.registration_no}>
                <Input value={values.registration_no} onChange={(e) => set('registration_no', e.target.value)} />
              </Field>
            </div>
            <div className="space-y-2">
              <span className="block text-sm font-medium text-gray-700">状態</span>
              <Segmented value={values.status} options={SCOUT_STATUSES.map((s) => [s, SCOUT_STATUS_LABELS[s]])} onChange={changeStatus} />
              {values.status !== 'active' && (
                <Field label={`${statusLabel}日`} error={errors.left_on}>
                  <Input type="date" value={values.left_on} onChange={(e) => set('left_on', e.target.value)} />
                </Field>
              )}
              {values.status !== 'active' && (
                <p className="text-xs text-gray-500">
                  {statusLabel}日より後の活動・年度の名簿には出ません（それより前の記録は残ります）。
                  {values.status === 'suspended' && '復帰したら状態を「在籍」に戻してください。'}
                </p>
              )}
            </div>
            <Field label="メモ（任意）" error={errors.note}>
              <Textarea value={values.note} onChange={(e) => set('note', e.target.value)} />
            </Field>
          </fieldset>
          {canEdit && (
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => navigate('/admin/scouts')}>
                キャンセル
              </Button>
              <Button type="submit" className="flex-1">
                {existing ? '保存' : '登録'}
              </Button>
            </div>
          )}
        </form>
      </Card>
      {existing && canEdit && (
        <Button variant="danger" className="w-full" onClick={remove}>
          このスカウトを削除（誤って登録したとき）
        </Button>
      )}
    </>
  );
}

/** 保護者氏名・住所。端末に保存せず、オンラインのときだけ直接読み書きする（admin だけ） */
function PrivatePanel({ scout, troopId }: { scout: Scout; troopId: string }) {
  const sync = useSyncStatus();
  const [state, setState] = useState<
    { s: 'loading' } | { s: 'error'; message: string } | { s: 'ready'; value: ScoutPrivate; saved: boolean }
  >({ s: 'loading' });
  const [busy, setBusy] = useState(false);
  // まだサーバーに送っていないスカウトには個人情報を付けられない（scout_private は scouts を参照する）
  const onServer = !!scout.server_updated_at;

  useEffect(() => {
    if (!sync.online || !onServer) return;
    let cancelled = false;
    setState({ s: 'loading' });
    fetchScoutPrivate(scout.id).then(
      (value) => !cancelled && setState({ s: 'ready', value, saved: false }),
      (e: Error) => !cancelled && setState({ s: 'error', message: e.message }),
    );
    return () => {
      cancelled = true;
    };
  }, [scout.id, sync.online, onServer]);

  if (!sync.online) return <Notice tone="warn">保護者・住所は端末に保存しないため、オンラインのときだけ表示できます。</Notice>;
  if (!onServer) return <Notice tone="warn">このスカウトはまだ送信されていません。同期が終わってから入力してください。</Notice>;
  if (state.s === 'loading') return <p className="text-gray-500">読み込み中…</p>;
  if (state.s === 'error') return <Notice tone="error">読み込めませんでした（{state.message}）</Notice>;

  const { value } = state;
  const set = (key: keyof ScoutPrivate, v: string) => setState({ s: 'ready', value: { ...value, [key]: v }, saved: false });
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const clean = { guardian_name: value.guardian_name?.trim() || null, address: value.address?.trim() || null };
      await saveScoutPrivate(scout.id, troopId, clean);
      setState({ s: 'ready', value: clean, saved: true });
    } catch (err) {
      setState({ s: 'error', message: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <form className="space-y-4" onSubmit={save}>
        <Notice>この情報は端末に保存されず、管理者だけが見られます。保存するとすぐにサーバーへ送ります。</Notice>
        <Field label="保護者氏名">
          <Input value={value.guardian_name ?? ''} onChange={(e) => set('guardian_name', e.target.value)} autoComplete="off" />
        </Field>
        <Field label="住所">
          <Textarea value={value.address ?? ''} onChange={(e) => set('address', e.target.value)} autoComplete="off" />
        </Field>
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? '保存中…' : '保存'}
        </Button>
        {state.saved && <p className="text-center text-sm text-green-700">保存しました</p>}
      </form>
    </Card>
  );
}
