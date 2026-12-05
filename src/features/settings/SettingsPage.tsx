import { useState } from 'react';
import { syncEngine, useSyncStatus } from '../../sync';
import { Button, Card, Field, Input, Notice } from '../../app/ui';
import { useMyMember } from '../members/useMyMember';
import { STALL_DAYS, STALL_DAYS_MAX, STALL_DAYS_MIN, stallDaysOf } from '../curriculum/stall';
import { parseStallDays, updateStallDays } from './troopSettings';

/** 設定（admin だけ・オンラインのときだけ変更できる。隊の設定は troops に置き、各端末へ同期する） */
export function SettingsPage() {
  const me = useMyMember();
  const sync = useSyncStatus();
  if (me.state !== 'ok') return <p className="text-gray-500">読み込み中…</p>;
  if (!me.isAdmin) return <Notice tone="warn">設定は管理者（隊長など）が変更します。</Notice>;
  const current = stallDaysOf(me.troop);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">設定</h1>
      {!sync.online && <Notice tone="warn">設定の変更はサーバーで直接行うため、オンラインのときだけできます。</Notice>}
      <StallDaysForm key={current} troopId={me.member.troop_id} current={current} online={sync.online} />
    </div>
  );
}

function StallDaysForm({ troopId, current, online }: { troopId: string; current: number; online: boolean }) {
  const [value, setValue] = useState(String(current));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const parsed = parseStallDays(value);
  const changed = typeof parsed === 'number' && parsed !== current;

  const save = async () => {
    if (typeof parsed !== 'number') return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      await updateStallDays(troopId, parsed);
      await syncEngine.sync();
      setMessage(`${parsed}日に変更しました。ほかのリーダーの端末には次の同期で届きます。`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-bold">ブックの進捗の判定日数</h2>
        <p className="text-sm text-gray-600">
          カブブックの最後の完了（まだ完了がなければ年度初めか入隊日）からこの日数がたったスカウトを、「進んでいない」としてホームとブックの記録に出します。
        </p>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice>{message}</Notice>}
      <Field
        label={`日数（${STALL_DAYS_MIN}〜${STALL_DAYS_MAX}日。最初は${STALL_DAYS}日）`}
        error={typeof parsed === 'string' ? parsed : undefined}
      >
        <div className="flex items-center gap-2">
          <div className="w-28">
            <Input
              type="number"
              inputMode="numeric"
              min={STALL_DAYS_MIN}
              max={STALL_DAYS_MAX}
              value={value}
              disabled={!online || saving}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <span className="text-sm">日</span>
        </div>
      </Field>
      <Button onClick={() => void save()} disabled={!online || saving || !changed}>
        {saving ? '保存中…' : '保存'}
      </Button>
    </Card>
  );
}
