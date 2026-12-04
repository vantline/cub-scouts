/**
 * 時間制限付きの fetch。Supabase クライアントのすべての通信（API・認証）に使う。
 *
 * fetch には既定の時間制限がない。スマホでは、アプリを裏に回したときに送りかけていた通信が、
 * 前面に戻っても返ってこないまま残ることがある。返ってこない通信が1本あると、
 * supabase-js はトークンの更新が終わるのを待って後続の通信を止めるので、同期が「同期中…」のまま進まなくなる。
 * 時間切れにすれば通信エラー（再試行できる失敗）として扱われ、次の同期でやり直せる。
 */
export const FETCH_TIMEOUT_MS = 30_000;

export function fetchWithTimeout(
  timeoutMs = FETCH_TIMEOUT_MS,
  baseFetch: typeof fetch = (...args) => fetch(...args),
): typeof fetch {
  return (input, init) => {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new DOMException(`通信が ${timeoutMs / 1000} 秒以内に終わりませんでした`, 'TimeoutError')),
      timeoutMs,
    );
    // 呼び出し元が渡した signal（supabase-js の abortSignal など）でも中止できるようにする
    const outer = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const onOuterAbort = () => controller.abort(outer?.reason);
    if (outer?.aborted) onOuterAbort();
    else outer?.addEventListener('abort', onOuterAbort, { once: true });

    return baseFetch(input, { ...init, signal: controller.signal }).finally(() => {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onOuterAbort);
    });
  };
}
