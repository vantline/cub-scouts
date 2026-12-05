/**
 * Supabase のテーブル型。
 *
 * ⚠ 本来は `supabase gen types typescript --linked > src/db/database.types.ts` で生成するファイル。
 *   Supabase CLI が使える環境になったら生成結果で置き換えること（Row の形は同じにしてある）。
 *   timestamptz / date は PostgREST から ISO 文字列で返るので string。
 */

type Sync = {
  id: string;
  troop_id: string;
  client_updated_at: string;
  server_updated_at: string;
  updated_by: string | null;
  deleted_at: string | null;
};

type Row<T> = { Row: T };

export type Database = {
  public: {
    Tables: {
      troops: Row<{
        id: string;
        name: string;
        fiscal_year_start_month: number;
        /** カブブックが進んでいないと判定する日数（2026-12 追加。それより前に取り込んだ端末の行には無い） */
        stall_days?: number;
        server_updated_at: string;
        updated_by: string | null;
      }>;
      members: Row<{
        id: string;
        troop_id: string;
        user_id: string;
        display_name: string;
        role: 'admin' | 'leader';
        active: boolean;
        server_updated_at: string;
        updated_by: string | null;
      }>;
      scouts: Row<
        Sync & {
          name: string;
          name_kana: string;
          gender: 'male' | 'female' | 'other' | null;
          birth_date: string | null;
          joined_on: string | null;
          registration_no: string | null;
          school: string | null;
          status: 'active' | 'suspended' | 'left';
          left_on: string | null;
          note: string | null;
        }
      >;
      scout_private: Row<{
        scout_id: string;
        troop_id: string;
        guardian_name: string | null;
        address: string | null;
        server_updated_at: string;
        updated_by: string | null;
      }>;
      dens: Row<
        Sync & {
          fiscal_year: number;
          name: string;
          leader_member_id: string | null;
          sort_order: number;
        }
      >;
      enrollments: Row<
        Sync & {
          fiscal_year: number;
          scout_id: string;
          den_id: string | null;
          grade: number | null;
          rank: 'usagi' | 'shika' | 'kuma' | null;
          role_term1: 'leader' | 'sub_leader' | null;
          role_term2: 'leader' | 'sub_leader' | null;
          role_term3: 'leader' | 'sub_leader' | null;
        }
      >;
      activities: Row<
        Sync & {
          held_on: string;
          kind: 'troop_meeting' | 'den_meeting' | 'group_event' | 'district_event';
          title: string;
          place: string | null;
          target_den_id: string | null;
          note: string | null;
        }
      >;
      attendances: Row<
        Sync & {
          activity_id: string;
          scout_id: string;
          status: 'present' | 'absent' | 'excused' | 'late' | 'early_leave';
          note: string | null;
        }
      >;
      curriculum_items: Row<{
        id: string;
        book_type: 'cubbook' | 'challenge';
        parent_id: string | null;
        level: number;
        code: string | null;
        name: string;
        sort_order: number;
        required_count: number | null;
        valid_from: string | null;
        valid_to: string | null;
        server_updated_at: string;
        updated_by: string | null;
        deleted_at: string | null;
      }>;
      completions: Row<
        Sync & {
          scout_id: string;
          item_id: string;
          completed_on: string;
          note: string | null;
        }
      >;
      sign_checks: Row<
        Sync & {
          completion_id: string;
          completed_on: string;
        }
      >;
      commendations: Row<
        Sync & {
          activity_id: string;
          kind: 'individual' | 'den';
          title: string;
          scout_id: string | null;
          den_id: string | null;
          note: string | null;
        }
      >;
      awards: Row<
        Sync & {
          scout_id: string;
          item_id: string;
          completed_on: string | null;
          awarded_on: string | null;
          note: string | null;
        }
      >;
    };
  };
};

export type TableName = keyof Database['public']['Tables'];
export type Tables<T extends TableName> = Database['public']['Tables'][T]['Row'];
