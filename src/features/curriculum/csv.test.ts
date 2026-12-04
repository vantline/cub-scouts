import { describe, expect, it } from 'vitest';
import { createTestDb } from '../../../supabase/tests/pglite';
import { curriculumItemId } from '../../lib/uuid';
import { parseCsv, parseCurriculumCsv, toCurriculumCsv, toCurriculumSql } from './csv';

const HEADER = 'book_type,code,parent_code,level,name,sort_order,required_count,valid_from,valid_to';
const csv = (...lines: string[]) => [HEADER, ...lines].join('\r\n') + '\r\n';

const VALID = csv(
  'cubbook,U,,1,うさぎ,1,,,',
  'cubbook,U-1,U,2,"生活、そなえ",1,,,',
  'cubbook,U-1-1,U-1,3,"""あいさつ""をする",1,,,',
  'cubbook,U-1-2,U-1,3,なわ結び,2,,2026-04-01,',
  'challenge,C1,,1,自然観察,1,1,,',
  'challenge,C1-1,C1,2,虫を調べる,1,,,',
  'challenge,C1-2,C1,2,星を調べる,2,,,',
);

describe('parseCsv', () => {
  it('BOM、CRLF、引用符内のカンマ・改行・二重引用符を扱い、空行を飛ばす', () => {
    expect(parseCsv('﻿a,b\r\n"x,y","1\n2"\r\n\r\n"a""b",\n')).toEqual([
      ['a', 'b'],
      ['x,y', '1\n2'],
      ['a"b', ''],
    ]);
  });
});

describe('parseCurriculumCsv', () => {
  it('正しい CSV を読む', () => {
    const { rows, errors } = parseCurriculumCsv(VALID);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(7);
    expect(rows[2]).toMatchObject({ code: 'U-1-1', parent_code: 'U-1', level: 3, name: '"あいさつ"をする' });
    expect(rows[3]).toMatchObject({ valid_from: '2026-04-01', valid_to: null });
    expect(rows[4]).toMatchObject({ required_count: 1, parent_code: null });
  });

  it('valid_from / valid_to の列は省略できる', () => {
    const { rows, errors } = parseCurriculumCsv(
      'book_type,code,parent_code,level,name,sort_order,required_count\ncubbook,U,,1,うさぎ,,\n',
    );
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ sort_order: 0, required_count: null, valid_from: null });
  });

  it('必須列がなければエラー', () => {
    expect(parseCurriculumCsv('book_type,code\n').errors).toEqual(
      expect.arrayContaining(['ヘッダーに列「level」がありません']),
    );
  });

  it('行・ツリーの不整合を行番号やコード付きで返す', () => {
    const { errors } = parseCurriculumCsv(
      csv(
        'cubbook,U,,1,うさぎ,1,,,',
        'book,X,,1,x,1,,,',
        'cubbook,U-1,,2,親なし,1,,,',
        'cubbook,U-2,Z,2,親が不明,1,,,',
        'cubbook,U-3,U,3,階層違い,1,,,',
        'cubbook,U,,1,重複,1,,,',
        'cubbook,V,U,1,level1に親,1,,,',
        'cubbook,W,,1,必要数多すぎ,1,3,,',
        'challenge,Y,,4,x,1,,,',
        'cubbook,Z1,,1,x,1,,2026/04/01,',
      ),
    );
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^3行目：book_type/),
        expect.stringMatching(/^10行目：challenge の level は 1〜3/),
        expect.stringMatching(/^11行目：valid_from/),
        'code「U-1」：level 2 には parent_code が必要です',
        'code「U-2」：親「Z」が CSV にありません',
        'code「U-3」：親「U」の level が 2 ではありません',
        'code「U」（cubbook）が重複しています',
        'code「V」：level 1 には parent_code を書きません',
        'code「W」：required_count（3）が子の数（0）より多いです',
      ]),
    );
  });

  it('カブブックは4段（年次・分類・課目・細目）まで', () => {
    const { errors } = parseCurriculumCsv(
      csv('cubbook,U,,1,うさぎ,1,,,', 'cubbook,U-1,U,2,分類,1,,,', 'cubbook,U-1-1,U-1,3,課目,1,,,', 'cubbook,U-1-1-1,U-1-1,4,細目,1,,,'),
    );
    expect(errors).toEqual([]);
  });

  it('toCurriculumCsv で書き出したものを読み戻せる（カンマ・改行・引用符を含む）', () => {
    const { rows } = parseCurriculumCsv(VALID);
    const tricky = rows.map((r, i) => (i === 0 ? { ...r, name: 'a,b\n"c"' } : r));
    expect(parseCurriculumCsv(toCurriculumCsv(tricky)).rows).toEqual(tricky);
  });

  it('book_type が違えば同じ code でもよい', () => {
    const { errors } = parseCurriculumCsv(csv('cubbook,A,,1,a,1,,,', 'challenge,A,,1,a,1,,,'));
    expect(errors).toEqual([]);
  });
});

describe('toCurriculumSql（PGlite で実際の migration に流す）', () => {
  it('取り込めて、再取り込みしても重複せず、変わった行だけ更新される', async () => {
    const db = await createTestDb();
    const { rows } = parseCurriculumCsv(VALID);
    await db.exec(toCurriculumSql(rows));

    const all = await db.query<{ id: string; parent_id: string | null; name: string; server_updated_at: Date }>(
      `select id, parent_id, name, server_updated_at from curriculum_items order by code`,
    );
    expect(all.rows).toHaveLength(7);
    const leaf = all.rows.find((r) => r.id === curriculumItemId('cubbook', 'U-1-1'))!;
    expect(leaf.parent_id).toBe(curriculumItemId('cubbook', 'U-1'));
    expect(leaf.name).toBe('"あいさつ"をする');

    // 名前を1つだけ変えて再取り込み
    const changed = rows.map((r) => (r.code === 'U-1-2' ? { ...r, name: "もやい結び'改'" } : r));
    await db.exec(toCurriculumSql(changed));
    const again = await db.query<{ id: string; name: string; server_updated_at: Date }>(
      `select id, name, server_updated_at from curriculum_items`,
    );
    expect(again.rows).toHaveLength(7);
    const before = new Map(all.rows.map((r) => [r.id, r.server_updated_at.getTime()]));
    const touched = again.rows.filter((r) => r.server_updated_at.getTime() !== before.get(r.id));
    expect(touched.map((r) => r.name)).toEqual(["もやい結び'改'"]);
  });
});
