/** pull したサーバーの行とローカルの行のどちらを残すか（docs/sync.md「pull」3） */
export type MergeDecision = 'insert' | 'overwrite' | 'keep-local';

type AnyRow = Readonly<Record<string, unknown>>;

export function decideMerge(local: AnyRow | undefined, server: AnyRow): MergeDecision {
  if (!local) return 'insert';
  if (local._dirty !== 1) return 'overwrite';
  // 未送信のローカル編集がある：client_updated_at が新しい方を残す（同時刻ならローカルを残して再送する）
  return parseTs(server.client_updated_at as string) > parseTs(local.client_updated_at as string)
    ? 'overwrite'
    : 'keep-local';
}

/** タイムスタンプ文字列の比較はかならず数値で行う（端末は ...Z、PostgREST は ...+00:00 で返すため） */
export function parseTs(ts: string | undefined | null): number {
  if (!ts) return Number.NEGATIVE_INFINITY;
  const t = Date.parse(ts);
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
}

/**
 * サーバーの server_updated_at 同士で大きい方を返す。
 * ミリ秒が同じ場合はマイクロ秒まで見るために文字列で比べる（PostgREST の出力形式は一定）。
 */
export function maxServerTs(a: string | null, b: string): string {
  if (a === null) return b;
  const pa = parseTs(a);
  const pb = parseTs(b);
  if (pa !== pb) return pa > pb ? a : b;
  return a >= b ? a : b;
}

/** ローカル専用のカラム（`_` 始まり）と、サーバーが決めるカラムを除いて送信用の行を作る */
export function toPayload(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k.startsWith('_') || k === 'server_updated_at' || k === 'updated_by') continue;
    out[k] = v;
  }
  return out;
}
