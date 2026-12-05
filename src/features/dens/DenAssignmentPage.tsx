import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Den, type Enrollment, type Scout } from '../../db/db';
import { saveRow, saveRows, softDelete } from '../../db/write';
import { enrollmentId, newId } from '../../lib/uuid';
import { Button, Card, Input, Notice } from '../../app/ui';
import { RANK_LABELS, type Rank } from '../curriculum/tree';
import { buildScoutGroups } from '../attendance/roster';
import { useFiscalYear } from '../fiscalYear/useFiscalYear';
import { useMyMember } from '../members/useMyMember';
import { summarizeTitles, type DenCommendationCount } from '../commendations/commendations';
import { useYearCommendations } from '../commendations/useYearCommendations';
import { MissingBirthDateNotice } from '../scouts/MissingBirthDateNotice';
import {
  countKuma,
  nextDenName,
  normalizeRole,
  planCopyFromPreviousYear,
  ROLE_LABELS,
  ROLES,
  roleConflicts,
  TERM_LABELS,
  termsFor,
  type Role,
  type TermKey,
} from './denPlan';

/** 組と役割（選択中の年度の組の作成と、スカウトの組・役割の割り当て）。admin だけ */
export function DenAssignmentPage() {
  const me = useMyMember();
  const troopId = me.state === 'ok' ? me.member.troop_id : null;
  const { fiscalYear, startMonth } = useFiscalYear();
  const awards = useYearCommendations(troopId, fiscalYear, startMonth);
  const data = useLiveQuery(async () => {
    if (!troopId) return null;
    const [scouts, dens, enrollments] = await Promise.all([
      db.scouts.where('troop_id').equals(troopId).toArray(),
      db.dens.where('fiscal_year').anyOf([fiscalYear, fiscalYear - 1]).toArray(),
      db.enrollments.where('fiscal_year').anyOf([fiscalYear, fiscalYear - 1]).toArray(),
    ]);
    return {
      scouts,
      dens: dens.filter((d) => d.troop_id === troopId),
      enrollments: enrollments.filter((e) => e.troop_id === troopId),
    };
  }, [troopId, fiscalYear]);

  if (me.state !== 'ok' || !data) return <p className="text-gray-500">読み込み中…</p>;
  if (!me.isAdmin) return <Notice tone="warn">組と役割の設定は管理者（隊長など）が行います。</Notice>;
  return <DenAssignment troopId={me.member.troop_id} fiscalYear={fiscalYear} denAwards={awards?.byDen ?? new Map()} {...data} />;
}

type Props = {
  troopId: string;
  fiscalYear: number;
  scouts: Scout[];
  dens: Den[];
  enrollments: Enrollment[];
  /** 組ごとのその年度の組賞 */
  denAwards: Map<string, DenCommendationCount>;
};

function DenAssignment({ troopId, fiscalYear, scouts, dens, enrollments, denAwards }: Props) {
  const yearDens = useMemo(
    () =>
      dens
        .filter((d) => d.deleted_at === null && d.fiscal_year === fiscalYear)
        .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'ja')),
    [dens, fiscalYear],
  );
  const { groups, rankByScout, missingBirthDate } = useMemo(
    () => buildScoutGroups({ fiscalYear, scouts, enrollments, dens, order: 'gradeKana' }),
    [fiscalYear, scouts, enrollments, dens],
  );
  const enrollmentByScout = useMemo(
    () => new Map(enrollments.filter((e) => e.deleted_at === null && e.fiscal_year === fiscalYear).map((e) => [e.scout_id, e])),
    [enrollments, fiscalYear],
  );
  const rosterScouts = useMemo(() => groups.flatMap((g) => g.scouts), [groups]);
  const copyPlan = useMemo(
    () => planCopyFromPreviousYear({ fiscalYear, rosterScouts, dens, enrollments }),
    [fiscalYear, rosterScouts, dens, enrollments],
  );
  const hasPrevDens = dens.some((d) => d.deleted_at === null && d.fiscal_year === fiscalYear - 1);

  /**
   * 年度所属を更新する（行がなければ作る）。新しい行の id は (scout, 年度) から決まる。
   * 既存の行は id をそのまま使う（SQL で入れた行など id が違っても、(scout_id, fiscal_year) の一意制約に触れないように）
   */
  const saveEnrollment = (scoutId: string, patch: Partial<Pick<Enrollment, 'den_id' | TermKey>>) => {
    const e = enrollmentByScout.get(scoutId);
    return saveRow('enrollments', {
      id: e?.id ?? enrollmentId(scoutId, fiscalYear),
      troop_id: troopId,
      fiscal_year: fiscalYear,
      scout_id: scoutId,
      den_id: e?.den_id ?? null,
      grade: e?.grade ?? null,
      rank: e?.rank ?? null,
      role_term1: normalizeRole(e?.role_term1),
      role_term2: normalizeRole(e?.role_term2),
      role_term3: normalizeRole(e?.role_term3),
      ...patch,
    });
  };

  const copyFromPrevious = async () => {
    const lines = [
      copyPlan.dens.length > 0 && `組を作る：${copyPlan.dens.map((d) => d.name).join('・')}`,
      copyPlan.assignments.length > 0 && `前年度と同じ組に入れる：${copyPlan.assignments.length}人`,
    ].filter(Boolean);
    if (!window.confirm(`${fiscalYear - 1}年度からコピーします。\n${lines.join('\n')}\n（役割は引き継ぎません）`)) return;
    const created = copyPlan.dens.map((d) => ({
      id: newId(),
      troop_id: troopId,
      fiscal_year: fiscalYear,
      name: d.name,
      leader_member_id: null,
      sort_order: d.sort_order,
    }));
    await saveRows('dens', created);
    const denIdByName = new Map([...yearDens, ...created].map((d) => [d.name, d.id]));
    await saveRows(
      'enrollments',
      copyPlan.assignments.map(({ scoutId, denName }) => {
        const e = enrollmentByScout.get(scoutId);
        return {
          id: e?.id ?? enrollmentId(scoutId, fiscalYear),
          troop_id: troopId,
          fiscal_year: fiscalYear,
          scout_id: scoutId,
          den_id: denIdByName.get(denName) ?? null,
          grade: e?.grade ?? null,
          rank: e?.rank ?? null,
          role_term1: normalizeRole(e?.role_term1),
          role_term2: normalizeRole(e?.role_term2),
          role_term3: normalizeRole(e?.role_term3),
        };
      }),
    );
  };

  const canCopy = hasPrevDens && (copyPlan.dens.length > 0 || copyPlan.assignments.length > 0);
  const unassigned = groups.find((g) => !g.den)?.scouts ?? [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold">{fiscalYear}年度の組と役割</h1>
        <p className="text-sm text-gray-600">
          名簿（{fiscalYear}年度に小学3〜5年で在籍）{rosterScouts.length}人。年度はホームで選びます。
        </p>
      </div>
      <MissingBirthDateNotice count={missingBirthDate} />

      <DenEditor troopId={troopId} fiscalYear={fiscalYear} dens={yearDens} groups={groups} />
      {canCopy && (
        <Button variant="secondary" className="w-full" onClick={copyFromPrevious}>
          {fiscalYear - 1}年度からコピー（組{copyPlan.dens.length > 0 ? `を作り、` : 'の'}割り当てを引き継ぐ）
        </Button>
      )}

      {unassigned.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-bold text-amber-800">組が未設定（{unassigned.length}人）</h2>
          <Card className="space-y-2 border-amber-300 p-3">
            {unassigned.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center gap-2">
                <ScoutName scout={s} rank={rankByScout.get(s.id)} />
                <DenSelect dens={yearDens} value={null} onChange={(denId) => saveEnrollment(s.id, { den_id: denId })} />
              </div>
            ))}
          </Card>
        </section>
      )}

      {groups
        .filter((g) => g.den)
        .map((g) => {
          const den = g.den!;
          const terms = termsFor(countKuma(g.scouts.map((s) => s.id), rankByScout));
          const members = g.scouts.map((s) => enrollmentByScout.get(s.id)).filter((e): e is Enrollment => !!e);
          const conflicts = roleConflicts(members, terms);
          return (
            <section key={den.id} className="space-y-2">
              <h2 className="flex items-baseline gap-2 font-bold text-brand-900">
                {den.name}
                <span className="text-sm font-normal text-gray-500">
                  {g.scouts.length}人・{terms.map((t) => TERM_LABELS[t]).join('／')}
                  {terms.length === 2 && '（くまが2人以下なので中期なし）'}
                </span>
              </h2>
              <DenAwardLine award={denAwards.get(den.id)} />
              {conflicts.length > 0 && (
                <Notice tone="warn">
                  {conflicts.map((c) => `${TERM_LABELS[c.term]}の${ROLE_LABELS[c.role]}が${c.count}人います`).join('。')}
                </Notice>
              )}
              <Card className="overflow-x-auto p-0">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs text-gray-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">スカウト</th>
                      {terms.map((t) => (
                        <th key={t} className="px-1 py-2 font-medium">
                          {TERM_LABELS[t]}
                        </th>
                      ))}
                      <th className="px-3 py-2 font-medium">組</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {g.scouts.map((s) => {
                      const e = enrollmentByScout.get(s.id);
                      return (
                        <tr key={s.id}>
                          <td className="px-3 py-1.5">
                            <ScoutName scout={s} rank={rankByScout.get(s.id)} />
                          </td>
                          {terms.map((t) => (
                            <td key={t} className="px-1 py-1.5">
                              <RoleSelect value={normalizeRole(e?.[t])} onChange={(role) => saveEnrollment(s.id, { [t]: role })} />
                            </td>
                          ))}
                          <td className="px-3 py-1.5">
                            <DenSelect dens={yearDens} value={den.id} onChange={(denId) => saveEnrollment(s.id, { den_id: denId })} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Card>
            </section>
          );
        })}

      {rosterScouts.length === 0 && <Notice tone="warn">{fiscalYear}年度の名簿に入るスカウトがいません。</Notice>}
    </div>
  );
}

function DenAwardLine({ award }: { award: DenCommendationCount | undefined }) {
  return (
    <p className="text-sm text-gray-600">
      組賞 <span className="font-bold text-bark-900">{award?.count ?? 0}</span>回
      {award && award.count > 0 && `：${summarizeTitles(award.titles)}`}
    </p>
  );
}

function ScoutName({ scout, rank }: { scout: Scout; rank: Rank | undefined }) {
  return (
    <span className="inline-flex min-w-0 flex-1 items-center gap-2">
      <span className="truncate font-medium">{scout.name}</span>
      {rank && <span className="shrink-0 rounded bg-bark-100 px-1.5 text-xs text-bark-900">{RANK_LABELS[rank]}</span>}
    </span>
  );
}

const smallSelect =
  'min-h-10 rounded-lg border border-gray-300 bg-white px-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200';

function DenSelect({ dens, value, onChange }: { dens: Den[]; value: string | null; onChange: (denId: string | null) => void }) {
  return (
    <select aria-label="組" className={smallSelect} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">未設定</option>
      {dens.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </select>
  );
}

function RoleSelect({ value, onChange }: { value: Role | null; onChange: (role: Role | null) => void }) {
  return (
    <select
      aria-label="役割"
      className={`${smallSelect} ${value === 'leader' ? 'font-bold text-brand-800' : value ? 'text-brand-700' : 'text-gray-400'}`}
      value={value ?? ''}
      onChange={(e) => onChange((e.target.value || null) as Role | null)}
    >
      <option value="">―</option>
      {ROLES.map((r) => (
        <option key={r} value={r}>
          {ROLE_LABELS[r]}
        </option>
      ))}
    </select>
  );
}

/** 組の作成・名前の変更・並び順・削除 */
function DenEditor({
  troopId,
  fiscalYear,
  dens,
  groups,
}: {
  troopId: string;
  fiscalYear: number;
  dens: Den[];
  groups: { den: Den | null; scouts: Scout[] }[];
}) {
  const [names, setNames] = useState<Record<string, string>>({});
  const countOf = (denId: string) => groups.find((g) => g.den?.id === denId)?.scouts.length ?? 0;

  const add = () =>
    saveRow('dens', {
      id: newId(),
      troop_id: troopId,
      fiscal_year: fiscalYear,
      name: nextDenName(dens.map((d) => d.name)),
      leader_member_id: null,
      sort_order: Math.max(0, ...dens.map((d) => d.sort_order)) + 1,
    });

  const rename = async (den: Den) => {
    const name = (names[den.id] ?? den.name).trim();
    setNames(({ [den.id]: _, ...rest }) => rest);
    if (!name || name === den.name) return;
    await saveRow('dens', { ...den, name });
  };

  /** 隣の組と並び順を入れ替える（並び順は 1,2,3… に振り直す） */
  const move = async (index: number, delta: -1 | 1) => {
    const order = [...dens];
    const [d] = order.splice(index, 1);
    order.splice(index + delta, 0, d);
    await saveRows(
      'dens',
      order.map((x, i) => ({ ...x, sort_order: i + 1 })).filter((x) => x.sort_order !== dens.find((d) => d.id === x.id)?.sort_order),
    );
  };

  const remove = async (den: Den) => {
    const n = countOf(den.id);
    if (!window.confirm(`「${den.name}」を削除しますか？${n > 0 ? `\n入っている ${n} 人は「組が未設定」になります。` : ''}`)) return;
    await softDelete('dens', den.id);
  };

  return (
    <section className="space-y-2">
      <div className="flex min-h-10 items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-gray-500">組</h2>
        <button
          type="button"
          onClick={add}
          className="inline-flex min-h-10 items-center rounded-full border border-brand-700 bg-white px-4 font-medium text-brand-700 active:bg-brand-50"
        >
          ＋ 組を追加
        </button>
      </div>
      {dens.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 px-3 py-4 text-center text-sm text-gray-500">
          {fiscalYear}年度の組はまだありません
        </p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {dens.map((d, i) => (
            <li key={d.id} className="flex items-center gap-2 px-3 py-2">
              <div className="w-32 sm:w-48">
                <Input
                  aria-label="組の名前"
                  value={names[d.id] ?? d.name}
                  onChange={(e) => setNames((m) => ({ ...m, [d.id]: e.target.value }))}
                  onBlur={() => rename(d)}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                />
              </div>
              <span className="flex-1 text-sm text-gray-500">{countOf(d.id)}人</span>
              <IconButton label="上へ" disabled={i === 0} onClick={() => move(i, -1)}>
                ↑
              </IconButton>
              <IconButton label="下へ" disabled={i === dens.length - 1} onClick={() => move(i, 1)}>
                ↓
              </IconButton>
              <IconButton label="削除" onClick={() => remove(d)} danger>
                ✕
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`h-10 w-10 shrink-0 rounded-lg border border-gray-200 bg-white disabled:opacity-30 ${
        danger ? 'text-red-700 active:bg-red-50' : 'text-gray-700 active:bg-gray-100'
      }`}
    >
      {children}
    </button>
  );
}
