import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { formatDateJa, todayLocal } from '../../lib/dates';
import { Field, Input, Notice } from '../../app/ui';
import { buildSignChecklist, checkedCompletionIds, setSignCheck, type ChecklistScout } from './signChecklist';
import { useCurrentScoutGroups, useCurriculumItems } from './useCurriculumData';

/**
 * サインの突き合わせ。その日に完了（取得）とした記録を一覧にし、ブックのサインと見比べながらチェックを付ける。
 * チェックは同期するので、複数のリーダーで分担して付けられる（signChecklist.ts）。
 */
export function SignChecklistPage() {
  const [params, setParams] = useSearchParams();
  const today = todayLocal();
  const date = params.get('date') ?? today;
  const { troopId, result } = useCurrentScoutGroups();
  const items = useCurriculumItems();
  const records = useLiveQuery(async () => {
    if (!troopId) return null;
    const [completions, scouts, checks] = await Promise.all([
      db.completions.where('troop_id').equals(troopId).filter((c) => c.completed_on === date).toArray(),
      db.scouts.where('troop_id').equals(troopId).toArray(),
      db.sign_checks.where('completed_on').equals(date).filter((k) => k.troop_id === troopId).toArray(),
    ]);
    return { completions, scouts, checked: checkedCompletionIds(checks, completions) };
  }, [troopId, date]);

  const list = useMemo(
    () =>
      items && records && result
        ? buildSignChecklist({ date, items, completions: records.completions, scouts: records.scouts, groups: result.groups })
        : null,
    [date, items, records, result],
  );
  if (!troopId || !list || !records) return <p className="text-gray-500">読み込み中…</p>;
  const { checked } = records;

  const ids = list.groups.flatMap((g) => g.scouts.flatMap((s) => s.rows.map((r) => r.completionId)));
  const done = ids.filter((id) => checked.has(id)).length;
  const completionById = new Map(records.completions.map((c) => [c.id, c]));
  const toggle = (id: string) => {
    const c = completionById.get(id);
    if (c) void setSignCheck(c, !checked.has(id));
  };
  const clearAll = async () => {
    if (!window.confirm('この日のチェックを全部外しますか？（ほかのリーダーが付けたチェックも外れます）')) return;
    for (const id of checked) {
      const c = completionById.get(id);
      if (c) await setSignCheck(c, false);
    }
  };

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">サインの確認</h1>
      <p className="text-sm text-gray-600">
        {date === today ? '今日' : `${formatDateJa(date)}に`}完了（取得）とした記録です。ブックのサインと見比べてチェックを付けてください。
      </p>
      <Field label="完了日">
        <Input
          type="date"
          value={date}
          max={today}
          onChange={(e) => e.target.value && setParams(e.target.value === today ? {} : { date: e.target.value }, { replace: true })}
        />
      </Field>

      {list.total === 0 ? (
        <Notice>この日に完了（取得）とした記録はありません。</Notice>
      ) : (
        <>
          <div className="sticky top-[49px] z-[5] -mx-4 border-b border-gray-200 bg-gray-50/95 px-4 py-2 backdrop-blur">
            <div className="flex items-center justify-between text-sm">
              <span className="font-bold">
                確認 {done} / {list.total}
              </span>
              {done > 0 && (
                <button type="button" className="text-xs text-gray-600 underline" onClick={() => void clearAll()}>
                  チェックを全部外す
                </button>
              )}
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-gray-200">
              <div className="h-full bg-brand-600 transition-all" style={{ width: `${(done / list.total) * 100}%` }} />
            </div>
          </div>

          {done === list.total && (
            <Notice>
              すべて確認しました。
              <Link to="/curriculum" className="ml-1 font-medium underline">
                ブックの記録に戻る
              </Link>
            </Notice>
          )}

          {list.groups.map((g) => (
            <section key={g.other ? 'other' : (g.den?.id ?? 'none')} className="space-y-2">
              <h2 className="px-1 font-bold text-gray-600">{g.other ? 'その他' : (g.den?.name ?? '組未設定')}</h2>
              {g.scouts.map((s) => (
                <ScoutChecklist key={s.scout.id} entry={s} checked={checked} onToggle={toggle} />
              ))}
            </section>
          ))}
          <p className="text-xs text-gray-500">チェックはほかのリーダーの端末にも同期されます（届くのは次の同期のとき）。</p>
        </>
      )}
    </div>
  );
}

function ScoutChecklist({ entry, checked, onToggle }: { entry: ChecklistScout; checked: ReadonlySet<string>; onToggle: (id: string) => void }) {
  const n = entry.rows.filter((r) => checked.has(r.completionId)).length;
  const all = n === entry.rows.length;
  return (
    <div className={`rounded-2xl border p-2 ${all ? 'border-gray-200 bg-gray-50' : 'border-gray-200 bg-white'}`}>
      <div className="flex items-baseline justify-between px-1 pb-1">
        <Link to={`/curriculum/scouts/${entry.scout.id}`} className={`font-bold ${all ? 'text-gray-500' : 'text-brand-900'}`}>
          {entry.scout.name}
        </Link>
        <span className="text-xs text-gray-600">
          {all ? '✓ ' : ''}
          {n}/{entry.rows.length}
        </span>
      </div>
      <ul className="space-y-1">
        {entry.rows.map((r) => {
          const on = checked.has(r.completionId);
          return (
            <li key={r.completionId}>
              <label
                className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 ${
                  on ? 'border-gray-200 bg-gray-100 text-gray-500' : 'border-gray-200 bg-white active:bg-gray-50'
                }`}
              >
                <input type="checkbox" checked={on} onChange={() => onToggle(r.completionId)} className="h-5 w-5 shrink-0 accent-brand-600" />
                <span className="min-w-0">
                  <span className="block text-xs text-gray-500">{r.context}</span>
                  <span className={`block whitespace-pre-line text-sm ${on ? 'line-through' : ''}`}>{r.label}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** ブックの記録の入口に出す案内（今日の完了があるときだけ） */
export function SignChecklistLink({ troopId }: { troopId: string }) {
  const today = todayLocal();
  const counts = useLiveQuery(async () => {
    const [completions, checks] = await Promise.all([
      db.completions.where('troop_id').equals(troopId).filter((c) => c.completed_on === today && c.deleted_at === null).toArray(),
      db.sign_checks.where('completed_on').equals(today).filter((k) => k.troop_id === troopId).toArray(),
    ]);
    return { total: completions.length, done: checkedCompletionIds(checks, completions).size };
  }, [troopId, today]);
  if (!counts || counts.total === 0) return null;
  const { total, done } = counts;
  const all = done === total;
  return (
    <Link
      to="/curriculum/check"
      className={`flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm active:bg-brand-100 ${
        all ? 'border-gray-200 bg-white text-gray-600' : 'border-brand-300 bg-brand-50 text-brand-900'
      }`}
    >
      <span>
        今日の完了（取得） <strong>{total}件</strong>のサインを確認
        <span className="ml-1 text-xs">{all ? '（確認済み）' : done > 0 ? `（${done}件確認済み）` : ''}</span>
      </span>
      <span aria-hidden>›</span>
    </Link>
  );
}
