import { useMemo, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Activity, type Commendation, type Den, type Scout } from '../../db/db';
import { saveRows, softDelete } from '../../db/write';
import { fiscalYearRange } from '../../lib/dates';
import { newId } from '../../lib/uuid';
import { Button, Card, Field, Input, Notice, Segmented } from '../../app/ui';
import {
  attendeesOf,
  COMMENDATION_KIND_LABELS,
  COMMENDATION_KINDS,
  commendationEntries,
  countCommendations,
  EMPTY_SCOUT_COUNT,
  titleSuggestions,
  type CommendationEntry,
  type CommendationKind,
} from './commendations';

/**
 * 出欠画面の「表彰」の欄。登録・削除は全リーダー。
 * 個人賞はこの活動に出席した人（出席・遅刻・早退）から選ぶ。組賞の受賞者はその組でこの活動に出席した人。
 */
export function CommendationSection({
  activity,
  fiscalYear,
  startMonth,
  scouts,
}: {
  activity: Activity;
  fiscalYear: number;
  startMonth: number;
  /** 出欠画面の名簿のスカウト（並び順もそのまま使う） */
  scouts: Scout[];
}) {
  const data = useLiveQuery(async () => {
    const [yearStart, yearEnd] = fiscalYearRange(fiscalYear, startMonth);
    const [commendations, activities, dens, enrollments, allScouts] = await Promise.all([
      db.commendations.where('troop_id').equals(activity.troop_id).toArray(),
      db.activities.where('held_on').between(yearStart, yearEnd, true, true).toArray(),
      db.dens.where('fiscal_year').equals(fiscalYear).toArray(),
      db.enrollments.where('fiscal_year').equals(fiscalYear).toArray(),
      db.scouts.where('troop_id').equals(activity.troop_id).toArray(),
    ]);
    const yearActivities = activities.filter((a) => a.troop_id === activity.troop_id);
    const attendances = await db.attendances.where('activity_id').anyOf(yearActivities.map((a) => a.id)).toArray();
    return {
      commendations,
      activities: yearActivities,
      dens: dens.filter((d) => d.troop_id === activity.troop_id),
      enrollments: enrollments.filter((e) => e.troop_id === activity.troop_id),
      attendances,
      scoutsById: new Map(allScouts.map((s) => [s.id, s])),
    };
  }, [activity.troop_id, fiscalYear, startMonth]);

  const view = useMemo(() => {
    if (!data) return null;
    const entries = commendationEntries({ ...data, startMonth });
    const { byScout } = countCommendations(entries);
    return {
      mine: entries.filter((e) => e.activity.id === activity.id),
      byScout,
      attendees: attendeesOf(activity.id, data.attendances),
      suggestions: titleSuggestions(data.commendations),
      dens: data.dens.filter((d) => d.deleted_at === null).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'ja')),
    };
  }, [data, activity.id, startMonth]);
  const [adding, setAdding] = useState(false);

  if (!data || !view) return null;
  const nameOf = (id: string) => data.scoutsById.get(id)?.name ?? '（不明なスカウト）';
  const attendedScouts = scouts.filter((s) => view.attendees.has(s.id));
  const strays = view.mine.filter((e) => e.commendation.kind === 'individual' && !e.recipients.every((id) => view.attendees.has(id)));

  return (
    <section className="space-y-2 pt-4">
      <div className="flex min-h-10 items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-gray-500">表彰</h2>
        {!adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex min-h-10 items-center rounded-full border border-brand-700 bg-white px-4 font-medium text-brand-700 active:bg-brand-50"
          >
            ＋ 表彰を追加
          </button>
        )}
      </div>

      {strays.length > 0 && (
        <Notice tone="warn">
          出席していない人に個人賞があります（{strays.flatMap((e) => e.recipients.filter((id) => !view.attendees.has(id)).map(nameOf)).join('・')}）。
          出欠を確認してください。
        </Notice>
      )}

      {adding && (
        <CommendationForm
          activity={activity}
          attendedScouts={attendedScouts}
          dens={view.dens}
          attendees={view.attendees}
          enrollments={data.enrollments}
          suggestions={view.suggestions}
          countOf={(id) => view.byScout.get(id) ?? EMPTY_SCOUT_COUNT}
          onDone={() => setAdding(false)}
        />
      )}

      {view.mine.length === 0 ? (
        !adding && (
          <p className="rounded-xl border border-dashed border-gray-300 px-3 py-4 text-center text-sm text-gray-500">
            この活動の表彰はありません
          </p>
        )
      ) : (
        <ul className="space-y-1">
          {view.mine.map((e) => (
            <EntryRow key={e.commendation.id} entry={e} nameOf={nameOf} />
          ))}
        </ul>
      )}
    </section>
  );
}

function KindChip({ kind }: { kind: CommendationKind }) {
  return (
    <span
      className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-medium ${
        kind === 'den' ? 'bg-brand-100 text-brand-800' : 'bg-bark-100 text-bark-900'
      }`}
    >
      {COMMENDATION_KIND_LABELS[kind]}
    </span>
  );
}

function EntryRow({ entry, nameOf }: { entry: CommendationEntry; nameOf: (id: string) => string }) {
  const c = entry.commendation;
  const target =
    c.kind === 'individual'
      ? entry.recipients.map(nameOf).join('・')
      : `${entry.den?.name ?? '（削除された組）'}（出席 ${entry.recipients.length}人${
          entry.recipients.length > 0 ? `：${entry.recipients.map(nameOf).join('・')}` : ''
        }）`;
  const remove = async () => {
    if (!window.confirm(`「${c.title}」（${target}）を削除しますか？`)) return;
    await softDelete('commendations', c.id);
  };
  return (
    <li className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2">
      <KindChip kind={c.kind} />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{c.title}</span>
        <span className="block text-sm text-gray-600">{target}</span>
        {c.note && <span className="block text-xs text-gray-500">{c.note}</span>}
      </span>
      <button
        type="button"
        aria-label={`「${c.title}」を削除`}
        onClick={remove}
        className="h-10 w-10 shrink-0 rounded-lg border border-gray-200 bg-white text-red-700 active:bg-red-50"
      >
        ✕
      </button>
    </li>
  );
}

function CommendationForm({
  activity,
  attendedScouts,
  dens,
  attendees,
  enrollments,
  suggestions,
  countOf,
  onDone,
}: {
  activity: Activity;
  attendedScouts: Scout[];
  dens: Den[];
  attendees: Set<string>;
  enrollments: { scout_id: string; den_id: string | null; deleted_at: string | null }[];
  suggestions: string[];
  countOf: (scoutId: string) => { total: number };
  onDone: () => void;
}) {
  const [kind, setKind] = useState<CommendationKind>('individual');
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [denId, setDenId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const listId = `commendation-titles-${activity.id}`;

  const denAttendees = (id: string) =>
    attendedScouts.filter((s) => enrollments.some((e) => e.deleted_at === null && e.scout_id === s.id && e.den_id === id));

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (!t) return setError('賞の名前を入力してください');
    if (t.length > 100) return setError('賞の名前は100文字以内にしてください');
    const base = { troop_id: activity.troop_id, activity_id: activity.id, kind, title: t, note: note.trim() || null };
    let rows: (typeof base & Pick<Commendation, 'id' | 'scout_id' | 'den_id'>)[];
    if (kind === 'individual') {
      const ids = attendedScouts.filter((s) => picked.has(s.id) && attendees.has(s.id)).map((s) => s.id);
      if (ids.length === 0) return setError('受賞するスカウトを選んでください');
      rows = ids.map((scoutId) => ({ ...base, id: newId(), scout_id: scoutId, den_id: null }));
    } else {
      if (!denId) return setError('受賞する組を選んでください');
      rows = [{ ...base, id: newId(), scout_id: null, den_id: denId }];
    }
    await saveRows('commendations', rows);
    onDone();
  };

  return (
    <Card>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <Segmented
          value={kind}
          options={COMMENDATION_KINDS.map((k) => [k, COMMENDATION_KIND_LABELS[k]] as [CommendationKind, string])}
          onChange={(k) => {
            setKind(k);
            setError(null);
          }}
        />
        <Field label="賞の名前">
          <Input list={listId} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例：がんばった賞" autoComplete="off" />
          <datalist id={listId}>
            {suggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        {suggestions.length > 0 && (
          <div className="-mt-2 flex flex-wrap gap-1">
            {suggestions.slice(0, 8).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setTitle(s)}
                className={`min-h-8 rounded-full border px-3 text-sm ${
                  s === title.trim() ? 'border-brand-700 bg-brand-700 text-white' : 'border-gray-300 bg-white text-gray-700'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        )}

        {kind === 'individual' ? (
          <fieldset className="space-y-1">
            <legend className="mb-1 text-sm font-medium text-gray-700">受賞するスカウト（この活動に出席した人。数字は今年度の受賞数）</legend>
            {attendedScouts.length === 0 ? (
              <Notice tone="warn">出席の人がいません。先に出欠を入力してください。</Notice>
            ) : (
              <div className="grid gap-1 sm:grid-cols-2">
                {attendedScouts.map((s) => {
                  const n = countOf(s.id).total;
                  const on = picked.has(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 ${
                        on ? 'border-brand-600 bg-brand-50' : 'border-gray-200 bg-white'
                      }`}
                    >
                      <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={on} onChange={() => toggle(s.id)} />
                      <span className="min-w-0 flex-1 truncate">{s.name}</span>
                      <span
                        className={`shrink-0 rounded-full px-2 text-xs font-medium ${
                          n === 0 ? 'bg-amber-100 text-amber-900' : 'bg-gray-100 text-gray-600'
                        }`}
                      >
                        {n === 0 ? 'まだ0回' : `${n}回`}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </fieldset>
        ) : (
          <fieldset className="space-y-1">
            <legend className="mb-1 text-sm font-medium text-gray-700">受賞する組（その組でこの活動に出席した人が受賞します）</legend>
            {dens.length === 0 ? (
              <Notice tone="warn">この年度の組がありません。「組と役割」で組を作ってください。</Notice>
            ) : (
              dens.map((d) => {
                const came = denAttendees(d.id);
                return (
                  <label
                    key={d.id}
                    className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 ${
                      denId === d.id ? 'border-brand-600 bg-brand-50' : 'border-gray-200 bg-white'
                    }`}
                  >
                    <input type="radio" name="den" className="h-5 w-5 accent-brand-700" checked={denId === d.id} onChange={() => setDenId(d.id)} />
                    <span className="font-medium">{d.name}</span>
                    <span className="min-w-0 flex-1 text-sm text-gray-600">
                      出席 {came.length}人{came.length > 0 && `：${came.map((s) => s.name).join('・')}`}
                    </span>
                  </label>
                );
              })
            )}
          </fieldset>
        )}

        <Field label="メモ（任意）">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onDone}>
            キャンセル
          </Button>
          <Button type="submit" className="flex-1">
            {kind === 'individual' && picked.size > 1 ? `${picked.size}人に表彰` : '表彰を登録'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
