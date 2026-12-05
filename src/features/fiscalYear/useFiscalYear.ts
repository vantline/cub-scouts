import { useCallback, useSyncExternalStore } from 'react';
import { fiscalYearOf, todayLocal } from '../../lib/dates';
import { useMyMember } from '../members/useMyMember';

/**
 * トップ画面で選んだ年度（端末ごと。サーバーには送らない）。
 * ホームの活動一覧・ブック履修（組・年次の割り当て）・照会の既定の年度に使う。
 * 選んでいなければ今年度。
 */
const KEY = 'cub-scouts.fiscalYear';
const listeners = new Set<() => void>();

function read(): number | null {
  const v = Number(localStorage.getItem(KEY));
  return Number.isInteger(v) && v > 2000 ? v : null;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key === KEY && listener();
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** null で今年度に戻す（保存を消す） */
export function setSelectedFiscalYear(year: number | null) {
  if (year === null) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, String(year));
  for (const l of listeners) l();
}

export function useFiscalYear() {
  const me = useMyMember();
  const startMonth = me.state === 'ok' ? (me.troop?.fiscal_year_start_month ?? 4) : 4;
  const currentYear = fiscalYearOf(todayLocal(), startMonth);
  const stored = useSyncExternalStore(subscribe, read);
  const fiscalYear = stored ?? currentYear;
  const setFiscalYear = useCallback(
    (year: number) => setSelectedFiscalYear(year === currentYear ? null : year),
    [currentYear],
  );
  return { fiscalYear, currentYear, isCurrent: fiscalYear === currentYear, startMonth, setFiscalYear };
}
