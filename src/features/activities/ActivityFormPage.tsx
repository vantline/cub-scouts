import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { z } from 'zod';
import { db, type Activity } from '../../db/db';
import { saveRow, softDelete } from '../../db/write';
import { fiscalYearOf, todayLocal } from '../../lib/dates';
import { newId } from '../../lib/uuid';
import { Button, Card, Field, Input, Notice, Select, Textarea } from '../../app/ui';
import { useMyMember } from '../members/useMyMember';
import { ACTIVITY_KIND_LABELS, ACTIVITY_KINDS, type ActivityKind } from './labels';

const schema = z.object({
  held_on: z.iso.date('日付を入力してください'),
  kind: z.enum(ACTIVITY_KINDS as [ActivityKind, ...ActivityKind[]]),
  title: z.string().trim().min(1, '活動名を入力してください').max(100, '100文字以内にしてください'),
  place: z.string().trim().max(100, '100文字以内にしてください'),
  target_den_id: z.string(),
  note: z.string().trim().max(1000, '1000文字以内にしてください'),
});
type FormValues = z.input<typeof schema>;
type Errors = Partial<Record<keyof FormValues, string>>;

/** 活動登録（新規 /activities/new、編集 /activities/:id/edit） */
export function ActivityFormPage() {
  const { id } = useParams();
  const me = useMyMember();
  const existing = useLiveQuery(async () => (id ? ((await db.activities.get(id)) ?? null) : null), [id]);

  if (me.state !== 'ok' || existing === undefined) return <p className="text-gray-500">読み込み中…</p>;
  if (id && (!existing || existing.deleted_at)) return <Notice tone="warn">この活動は見つかりません（削除された可能性があります）。</Notice>;
  return (
    <ActivityForm
      key={id ?? 'new'}
      existing={existing}
      troopId={me.member.troop_id}
      startMonth={me.troop?.fiscal_year_start_month ?? 4}
    />
  );
}

function ActivityForm({ existing, troopId, startMonth }: { existing: Activity | null; troopId: string; startMonth: number }) {
  const navigate = useNavigate();
  const [values, setValues] = useState<FormValues>(() => ({
    held_on: existing?.held_on ?? todayLocal(),
    kind: existing?.kind ?? 'troop_meeting',
    title: existing?.title ?? ACTIVITY_KIND_LABELS.troop_meeting,
    place: existing?.place ?? '',
    target_den_id: existing?.target_den_id ?? '',
    note: existing?.note ?? '',
  }));
  const [errors, setErrors] = useState<Errors>({});

  const fiscalYear = /^\d{4}-\d{2}-\d{2}$/.test(values.held_on) ? fiscalYearOf(values.held_on, startMonth) : null;
  const dens = useLiveQuery(
    async () =>
      fiscalYear === null
        ? []
        : (await db.dens.where('fiscal_year').equals(fiscalYear).toArray())
            .filter((d) => d.troop_id === troopId && d.deleted_at === null)
            .sort((a, b) => a.sort_order - b.sort_order),
    [fiscalYear, troopId],
  );

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  const changeKind = (kind: ActivityKind) =>
    setValues((v) => ({
      ...v,
      kind,
      // 活動名が空か、種別の名前のままなら新しい種別の名前に合わせる
      title: !v.title.trim() || ACTIVITY_KINDS.some((k) => ACTIVITY_KIND_LABELS[k] === v.title) ? ACTIVITY_KIND_LABELS[kind] : v.title,
    }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) next[issue.path[0] as keyof FormValues] ??= issue.message;
      setErrors(next);
      return;
    }
    const v = parsed.data;
    const activityId = existing?.id ?? newId();
    await saveRow('activities', {
      id: activityId,
      troop_id: troopId,
      held_on: v.held_on,
      kind: v.kind,
      title: v.title,
      place: v.place || null,
      // 年度を変えた結果、選んでいた組がその年度に無ければ隊全体にする
      target_den_id: v.target_den_id && dens?.some((d) => d.id === v.target_den_id) ? v.target_den_id : null,
      note: v.note || null,
    });
    navigate(`/activities/${activityId}/attendance`, { replace: true });
  };

  const remove = async () => {
    if (!existing) return;
    if (!window.confirm(`「${existing.title}」を削除しますか？（記録した出欠も表示されなくなります）`)) return;
    await softDelete('activities', existing.id);
    navigate('/', { replace: true });
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{existing ? '活動を編集' : '活動を登録'}</h1>
      <Card>
        <form className="space-y-4" onSubmit={submit} noValidate>
          <Field label="日付" error={errors.held_on}>
            <Input type="date" value={values.held_on} onChange={(e) => set('held_on', e.target.value)} />
          </Field>
          <Field label="種別" error={errors.kind}>
            <Select value={values.kind} onChange={(e) => changeKind(e.target.value as ActivityKind)}>
              {ACTIVITY_KINDS.map((k) => (
                <option key={k} value={k}>
                  {ACTIVITY_KIND_LABELS[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="活動名" error={errors.title}>
            <Input value={values.title} onChange={(e) => set('title', e.target.value)} />
          </Field>
          <Field label="場所（任意）" error={errors.place}>
            <Input value={values.place} onChange={(e) => set('place', e.target.value)} />
          </Field>
          <Field label="対象" error={errors.target_den_id}>
            <Select value={values.target_den_id} onChange={(e) => set('target_den_id', e.target.value)}>
              <option value="">隊全体</option>
              {dens?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="メモ（任意）" error={errors.note}>
            <Textarea value={values.note} onChange={(e) => set('note', e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => navigate(-1)}>
              キャンセル
            </Button>
            <Button type="submit" className="flex-1">
              {existing ? '保存' : '登録して出欠へ'}
            </Button>
          </div>
        </form>
      </Card>
      {existing && (
        <Button variant="danger" className="w-full" onClick={remove}>
          この活動を削除
        </Button>
      )}
    </div>
  );
}
