/**
 * 履修マスタ CSV の読み込みと、取り込み用 SQL の生成（docs/data-model.md「履修マスタCSV」）。
 * 取り込みは scripts/gen-curriculum.ts → Supabase CLI で行う（画面からは書き込まない：CLAUDE.md 方針2）。
 *
 * 列：book_type,code,parent_code,level,name,sort_order[,required_count,valid_from,valid_to]
 * 段：cubbook は 1=年次 2=分類 3=課目 4=細目、challenge は 1=分類 2=課目 3=細目
 */
import { curriculumItemId } from '../../lib/uuid';

export type CurriculumCsvRow = {
  book_type: 'cubbook' | 'challenge';
  code: string;
  parent_code: string | null;
  level: 1 | 2 | 3 | 4;
  name: string;
  sort_order: number;
  required_count: number | null;
  valid_from: string | null;
  valid_to: string | null;
};

const REQUIRED_COLUMNS = ['book_type', 'code', 'parent_code', 'level', 'name', 'sort_order'] as const;

/** 段の数 */
export const MAX_LEVEL = { cubbook: 4, challenge: 3 } as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** RFC 4180 の CSV を読む（ダブルクォート・改行を含むセル、BOM、CRLF に対応） */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export type ParseResult = { rows: CurriculumCsvRow[]; errors: string[] };

/** CSV を読んで検証する。エラーがあれば行番号付きで返す（1行目はヘッダー） */
export function parseCurriculumCsv(text: string): ParseResult {
  const table = parseCsv(text);
  const errors: string[] = [];
  if (table.length === 0) return { rows: [], errors: ['CSV が空です'] };
  const header = table[0].map((h) => h.trim());
  for (const col of REQUIRED_COLUMNS) {
    if (!header.includes(col)) errors.push(`ヘッダーに列「${col}」がありません`);
  }
  if (errors.length > 0) return { rows: [], errors };
  const col = (r: string[], name: string) => (r[header.indexOf(name)] ?? '').trim();

  const rows: CurriculumCsvRow[] = [];
  table.slice(1).forEach((r, i) => {
    const line = i + 2;
    const err = (msg: string) => errors.push(`${line}行目：${msg}`);
    const bookType = col(r, 'book_type');
    const level = Number(col(r, 'level'));
    const sort = col(r, 'sort_order');
    const required = col(r, 'required_count');
    const validFrom = col(r, 'valid_from') || null;
    const validTo = col(r, 'valid_to') || null;
    if (bookType !== 'cubbook' && bookType !== 'challenge') return err(`book_type は cubbook か challenge です（${bookType}）`);
    if (!col(r, 'code')) return err('code が空です');
    if (!col(r, 'name')) return err('name が空です');
    const max = MAX_LEVEL[bookType];
    if (!Number.isInteger(level) || level < 1 || level > max) return err(`${bookType} の level は 1〜${max} です（${col(r, 'level')}）`);
    if (sort !== '' && !/^-?\d+$/.test(sort)) return err(`sort_order は整数です（${sort}）`);
    if (required !== '' && !/^\d+$/.test(required)) return err(`required_count は0以上の整数か空です（${required}）`);
    if (validFrom && !DATE.test(validFrom)) return err(`valid_from は YYYY-MM-DD です（${validFrom}）`);
    if (validTo && !DATE.test(validTo)) return err(`valid_to は YYYY-MM-DD です（${validTo}）`);
    rows.push({
      book_type: bookType,
      code: col(r, 'code'),
      parent_code: col(r, 'parent_code') || null,
      level: level as CurriculumCsvRow['level'],
      name: col(r, 'name'),
      sort_order: sort === '' ? 0 : Number(sort),
      required_count: required === '' ? null : Number(required),
      valid_from: validFrom,
      valid_to: validTo,
    });
  });

  // 行どうしの整合性（コードの重複、親の存在と階層）
  const byKey = new Map<string, CurriculumCsvRow>();
  rows.forEach((r) => {
    const key = `${r.book_type}:${r.code}`;
    if (byKey.has(key)) errors.push(`code「${r.code}」（${r.book_type}）が重複しています`);
    byKey.set(key, r);
  });
  for (const r of rows) {
    if (r.level === 1) {
      if (r.parent_code) errors.push(`code「${r.code}」：level 1 には parent_code を書きません`);
      continue;
    }
    if (!r.parent_code) {
      errors.push(`code「${r.code}」：level ${r.level} には parent_code が必要です`);
      continue;
    }
    const parent = byKey.get(`${r.book_type}:${r.parent_code}`);
    if (!parent) errors.push(`code「${r.code}」：親「${r.parent_code}」が CSV にありません`);
    else if (parent.level !== r.level - 1) {
      errors.push(`code「${r.code}」：親「${r.parent_code}」の level が ${r.level - 1} ではありません`);
    }
  }
  for (const r of rows) {
    if (r.required_count === null) continue;
    const children = rows.filter((c) => c.book_type === r.book_type && c.parent_code === r.code).length;
    if (r.required_count > children) {
      errors.push(`code「${r.code}」：required_count（${r.required_count}）が子の数（${children}）より多いです`);
    }
  }
  return { rows, errors };
}

const q = (v: string | number | null) =>
  v === null ? 'null' : typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`;

/**
 * 取り込み用の SQL。id は (book_type, code) から決まるので、再取り込みすると同じ行を更新する。
 * CSV から消えた項目は自動では削除しない（valid_to か deleted_at を手で設定する）。
 */
export function toCurriculumSql(rows: CurriculumCsvRow[]): string {
  const sorted = [...rows].sort((a, b) => a.level - b.level); // 親を先に入れる（外部キー）
  const values = sorted.map((r) => {
    const id = curriculumItemId(r.book_type, r.code);
    const parentId = r.parent_code ? curriculumItemId(r.book_type, r.parent_code) : null;
    return `  (${q(id)}, ${q(r.book_type)}, ${q(parentId)}, ${r.level}, ${q(r.code)}, ${q(r.name)}, ${r.sort_order}, ${q(r.required_count)}, ${q(r.valid_from)}::date, ${q(r.valid_to)}::date)`;
  });
  return [
    'begin;',
    'insert into public.curriculum_items',
    '  (id, book_type, parent_id, level, code, name, sort_order, required_count, valid_from, valid_to)',
    'values',
    values.join(',\n'),
    'on conflict (id) do update set',
    '  parent_id = excluded.parent_id, level = excluded.level, code = excluded.code, name = excluded.name,',
    '  sort_order = excluded.sort_order, required_count = excluded.required_count,',
    '  valid_from = excluded.valid_from, valid_to = excluded.valid_to, deleted_at = null',
    // 変わっていない行は更新しない（server_updated_at が進むと全端末が取り直すため）
    'where (curriculum_items.parent_id, curriculum_items.level, curriculum_items.code, curriculum_items.name,',
    '       curriculum_items.sort_order, curriculum_items.required_count, curriculum_items.valid_from,',
    '       curriculum_items.valid_to, curriculum_items.deleted_at)',
    '  is distinct from (excluded.parent_id, excluded.level, excluded.code, excluded.name, excluded.sort_order,',
    '       excluded.required_count, excluded.valid_from, excluded.valid_to, null::timestamptz);',
    'commit;',
  ].join('\n');
}

const csvCell = (v: string | number | null) => {
  const s = v === null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV に書き出す（parseCurriculumCsv で読み戻せる形） */
export function toCurriculumCsv(rows: CurriculumCsvRow[]): string {
  const cols = ['book_type', 'code', 'parent_code', 'level', 'name', 'sort_order', 'required_count', 'valid_from', 'valid_to'] as const;
  return [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') + '\n';
}
