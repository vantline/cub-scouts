/** ローカルへの書き込みを同期スケジューラに知らせるための小さなイベントバス */
type Listener = () => void;
const listeners = new Set<Listener>();

export function onLocalChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyLocalChange(): void {
  for (const l of listeners) l();
}
