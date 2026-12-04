import type { Activity } from '../../db/db';

export type ActivityKind = Activity['kind'];

export const ACTIVITY_KIND_LABELS: Record<ActivityKind, string> = {
  troop_meeting: '隊集会',
  den_meeting: '組集会',
  group_event: '団行事',
  district_event: '地区行事',
};

export const ACTIVITY_KINDS = Object.keys(ACTIVITY_KIND_LABELS) as ActivityKind[];

/** 古い版の種別（camp など）が端末に残っていても落ちないように */
export const activityKindLabel = (kind: string) => ACTIVITY_KIND_LABELS[kind as ActivityKind] ?? kind;
