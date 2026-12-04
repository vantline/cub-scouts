/**
 * 履修マスタの元表（Excel「分類課目細目.xlsx」）を履修マスタ CSV の行に変換する（純粋関数）。
 * 読み込みは scripts/xlsx-to-curriculum-csv.ts（ExcelJS）で行う。
 *
 * シート「カブブック」：年次,分類番号,分類,課目番号,課目,細目番号,細目
 * シート「チャレンジ章」：分類番号,分類,課目番号,課目,細目番号,細目
 *
 * code の付け方（id は (book_type, code) から決まるので、一度取り込んだら変えないこと）
 *   cubbook   : 年次 U / S / K → 分類 U-1 → 課目 U-1-5 → 細目 U-1-5-1
 *   challenge : 分類 1 → 課目 1-3 → 細目 1-3-2
 * 画面には code の最後の番号だけを出す（displayNo）
 */
import type { CurriculumCsvRow } from './csv';
import { RANK_LABELS, RANK_ROOT_CODES, RANKS, type Rank } from './tree';

export type SheetTable = (string | number | null | undefined)[][];

const RANK_BY_LABEL = new Map(RANKS.map((r) => [RANK_LABELS[r], r]));

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v)).trim();
const num = (v: unknown) => {
  const s = text(v).normalize('NFKC');
  return /^\d+$/.test(s) ? Number(s) : null;
};

export function curriculumRowsFromSheets(sheets: { cubbook: SheetTable; challenge: SheetTable }): {
  rows: CurriculumCsvRow[];
  errors: string[];
} {
  const rows: CurriculumCsvRow[] = [];
  const errors: string[] = [];
  const byCode = new Map<string, CurriculumCsvRow>();

  /** 同じ code の行がすでにあれば名前が同じか確かめ、なければ追加する */
  const add = (where: string, row: Omit<CurriculumCsvRow, 'required_count' | 'valid_from' | 'valid_to'>) => {
    const key = `${row.book_type}:${row.code}`;
    const existing = byCode.get(key);
    if (existing) {
      if (existing.name !== row.name) errors.push(`${where}：番号 ${row.code} の名前が「${existing.name}」と「${row.name}」で食い違っています`);
      return;
    }
    const full: CurriculumCsvRow = { ...row, required_count: null, valid_from: null, valid_to: null };
    byCode.set(key, full);
    rows.push(full);
  };

  sheets.cubbook.slice(1).forEach((r, i) => {
    if (r.every((c) => text(c) === '')) return;
    const where = `カブブック ${i + 2}行目`;
    const [rankLabel, catNo, catName, subjNo, subjName, itemNo, itemName] = r;
    const rank = RANK_BY_LABEL.get(text(rankLabel)) as Rank | undefined;
    const nums = [num(catNo), num(subjNo), num(itemNo)];
    if (!rank) return void errors.push(`${where}：年次は うさぎ・しか・くま のどれかです（${text(rankLabel)}）`);
    if (nums.some((n) => n === null)) return void errors.push(`${where}：分類番号・課目番号・細目番号は数字です`);
    if (!text(catName) || !text(subjName) || !text(itemName)) return void errors.push(`${where}：分類・課目・細目の名前が空です`);
    const [c, s, n] = nums as number[];
    const root = RANK_ROOT_CODES[rank];
    add(where, { book_type: 'cubbook', code: root, parent_code: null, level: 1, name: RANK_LABELS[rank], sort_order: RANKS.indexOf(rank) + 1 });
    add(where, { book_type: 'cubbook', code: `${root}-${c}`, parent_code: root, level: 2, name: text(catName), sort_order: c });
    add(where, { book_type: 'cubbook', code: `${root}-${c}-${s}`, parent_code: `${root}-${c}`, level: 3, name: text(subjName), sort_order: s });
    add(where, { book_type: 'cubbook', code: `${root}-${c}-${s}-${n}`, parent_code: `${root}-${c}-${s}`, level: 4, name: text(itemName), sort_order: n });
  });

  sheets.challenge.slice(1).forEach((r, i) => {
    if (r.every((c) => text(c) === '')) return;
    const where = `チャレンジ章 ${i + 2}行目`;
    const [catNo, catName, subjNo, subjName, itemNo, itemName] = r;
    const nums = [num(catNo), num(subjNo), num(itemNo)];
    if (nums.some((n) => n === null)) return void errors.push(`${where}：分類番号・課目番号・細目番号は数字です`);
    if (!text(catName) || !text(subjName) || !text(itemName)) return void errors.push(`${where}：分類・課目・細目の名前が空です`);
    const [c, s, n] = nums as number[];
    add(where, { book_type: 'challenge', code: `${c}`, parent_code: null, level: 1, name: text(catName), sort_order: c });
    add(where, { book_type: 'challenge', code: `${c}-${s}`, parent_code: `${c}`, level: 2, name: text(subjName), sort_order: s });
    add(where, { book_type: 'challenge', code: `${c}-${s}-${n}`, parent_code: `${c}-${s}`, level: 3, name: text(itemName), sort_order: n });
  });

  return { rows, errors };
}
