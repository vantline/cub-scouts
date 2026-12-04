import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createTestDb } from '../../../supabase/tests/pglite';
import { parseCurriculumCsv, toCurriculumCsv, toCurriculumSql } from './csv';
import { curriculumRowsFromSheets } from './masterSheet';

const CUB_HEADER = ['年次', '分類番号', '分類', '課目番号', '課目', '細目番号', '細目'];
const CH_HEADER = ['分類番号', '分類', '課目番号', '課目', '細目番号', '細目'];

describe('curriculumRowsFromSheets', () => {
  it('カブブックは 年次→分類→課目→細目、チャレンジ章は 分類→課目→細目 の行を作る', () => {
    const { rows, errors } = curriculumRowsFromSheets({
      cubbook: [
        CUB_HEADER,
        ['うさぎ', 1, '信仰とたしなみ', 1, '笑顔', 1, '感謝する'],
        ['うさぎ', 1, '信仰とたしなみ', 1, '笑顔', 2, 'あいさつ'],
        ['くま', 2, '健康と安全', 3, '事故への対応', 1, '連絡方法'],
      ],
      challenge: [CH_HEADER, [1, '社会生活', 1, '国際', 1, '国連旗'], [1, '社会生活', 2, '市民', 1, '知事の名前']],
    });
    expect(errors).toEqual([]);
    expect(rows.map((r) => [r.book_type, r.code, r.parent_code, r.level, r.name, r.sort_order])).toEqual([
      ['cubbook', 'U', null, 1, 'うさぎ', 1],
      ['cubbook', 'U-1', 'U', 2, '信仰とたしなみ', 1],
      ['cubbook', 'U-1-1', 'U-1', 3, '笑顔', 1],
      ['cubbook', 'U-1-1-1', 'U-1-1', 4, '感謝する', 1],
      ['cubbook', 'U-1-1-2', 'U-1-1', 4, 'あいさつ', 2],
      ['cubbook', 'K', null, 1, 'くま', 3],
      ['cubbook', 'K-2', 'K', 2, '健康と安全', 2],
      ['cubbook', 'K-2-3', 'K-2', 3, '事故への対応', 3],
      ['cubbook', 'K-2-3-1', 'K-2-3', 4, '連絡方法', 1],
      ['challenge', '1', null, 1, '社会生活', 1],
      ['challenge', '1-1', '1', 2, '国際', 1],
      ['challenge', '1-1-1', '1-1', 3, '国連旗', 1],
      ['challenge', '1-2', '1', 2, '市民', 2],
      ['challenge', '1-2-1', '1-2', 3, '知事の名前', 1],
    ]);
    // CSV として書き出しても検証を通る
    expect(parseCurriculumCsv(toCurriculumCsv(rows)).errors).toEqual([]);
  });

  it('年次・番号の誤りや、同じ番号で名前が違う行を報告する', () => {
    const { errors } = curriculumRowsFromSheets({
      cubbook: [
        CUB_HEADER,
        ['ひよこ', 1, 'a', 1, 'b', 1, 'c'],
        ['しか', 'x', 'a', 1, 'b', 1, 'c'],
        ['しか', 1, '分類A', 1, '課目', 1, '細目'],
        ['しか', 1, '分類B', 1, '課目', 2, '細目2'],
      ],
      challenge: [CH_HEADER, [1, '社会生活', 1, '国際', 1, '']],
    });
    expect(errors).toEqual([
      'カブブック 2行目：年次は うさぎ・しか・くま のどれかです（ひよこ）',
      'カブブック 3行目：分類番号・課目番号・細目番号は数字です',
      'カブブック 5行目：番号 S-1 の名前が「分類A」と「分類B」で食い違っています',
      'チャレンジ章 2行目：分類・課目・細目の名前が空です',
    ]);
  });
});

describe('本番の履修マスタ（supabase/master/curriculum.csv）', () => {
  it('検証を通り、migration を適用した DB に取り込める', { timeout: 120_000 }, async () => {
    const { rows, errors } = parseCurriculumCsv(readFileSync('supabase/master/curriculum.csv', 'utf8'));
    expect(errors).toEqual([]);
    const db = await createTestDb();
    await db.exec(toCurriculumSql(rows));
    const res = await db.query<{ book_type: string; level: number; n: number }>(
      `select book_type, level, count(*)::int n from curriculum_items group by 1, 2 order by 1, 2`,
    );
    // 年次3・分類・課目・細目（カブブック）、分類・課目・細目（チャレンジ章）
    expect(res.rows.find((r) => r.book_type === 'cubbook' && r.level === 1)?.n).toBe(3);
    expect(res.rows.filter((r) => r.book_type === 'challenge').map((r) => r.level)).toEqual([1, 2, 3]);
    expect(res.rows.reduce((sum, r) => sum + r.n, 0)).toBe(rows.length);
  });
});
