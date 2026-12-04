import { describe, expect, it } from 'vitest';
import { fetchWithTimeout } from './fetchWithTimeout';

/** signal が中止されるまで返ってこない fetch */
const hangingFetch: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
  });

describe('fetchWithTimeout', () => {
  it('制限時間内に返ってこなければ中止して失敗にする', async () => {
    const f = fetchWithTimeout(30, hangingFetch);
    await expect(f('https://example.test/')).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('時間内に返れば、そのまま結果を返す', async () => {
    const f = fetchWithTimeout(1000, async () => new Response('ok'));
    expect(await (await f('https://example.test/')).text()).toBe('ok');
  });

  it('呼び出し元の signal で中止すると、すぐに中止される', async () => {
    const f = fetchWithTimeout(60_000, hangingFetch);
    const controller = new AbortController();
    const p = f('https://example.test/', { signal: controller.signal });
    controller.abort(new DOMException('やめた', 'AbortError'));
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });
});
