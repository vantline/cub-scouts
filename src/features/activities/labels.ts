import type { Activity } from '../../db/db';

export type ActivityKind = Activity['kind'];

export const ACTIVITY_KIND_LABELS: Record<ActivityKind, string> = {
  troop_meeting: '隊集会',
  den_meeting: '組集会',
  camp: 'キャンプ',
  event: '行事',
  other: 'その他',
};

export const ACTIVITY_KINDS = Object.keys(ACTIVITY_KIND_LABELS) as ActivityKind[];
