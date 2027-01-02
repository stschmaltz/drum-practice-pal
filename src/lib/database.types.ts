export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      free_practices: {
        Row: {
          created_at: string;
          id: string;
          last_practiced_at: string | null;
          name: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          last_practiced_at?: string | null;
          name: string;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          last_practiced_at?: string | null;
          name?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      free_sessions: {
        Row: {
          beat_unit: number;
          beats_per_bar: number;
          bpm: number;
          created_at: string;
          drill: string | null;
          duration_seconds: number;
          groove: string | null;
          id: string;
          last_click_beat_unit: number | null;
          last_click_beats_per_bar: number | null;
          last_click_bpm: number | null;
          practice_id: string | null;
          started_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          beat_unit: number;
          beats_per_bar: number;
          bpm: number;
          created_at?: string;
          drill?: string | null;
          duration_seconds: number;
          groove?: string | null;
          id?: string;
          last_click_beat_unit?: number | null;
          last_click_beats_per_bar?: number | null;
          last_click_bpm?: number | null;
          practice_id?: string | null;
          started_at: string;
          user_id?: string;
        };
        Update: {
          beat_unit?: number;
          beats_per_bar?: number;
          bpm?: number;
          created_at?: string;
          drill?: string | null;
          duration_seconds?: number;
          groove?: string | null;
          id?: string;
          last_click_beat_unit?: number | null;
          last_click_beats_per_bar?: number | null;
          last_click_bpm?: number | null;
          practice_id?: string | null;
          started_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'free_sessions_practice_fkey';
            columns: ['practice_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'free_practices';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      loops: {
        Row: {
          created_at: string;
          end_bar: number;
          finished_at: string | null;
          id: string;
          last_practiced_at: string | null;
          name: string;
          song_id: string;
          speed_ratio: number;
          start_bar: number;
          status: Database['public']['Enums']['loop_status'];
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          end_bar: number;
          finished_at?: string | null;
          id?: string;
          last_practiced_at?: string | null;
          name: string;
          song_id: string;
          speed_ratio?: number;
          start_bar: number;
          status?: Database['public']['Enums']['loop_status'];
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          end_bar?: number;
          finished_at?: string | null;
          id?: string;
          last_practiced_at?: string | null;
          name?: string;
          song_id?: string;
          speed_ratio?: number;
          start_bar?: number;
          status?: Database['public']['Enums']['loop_status'];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'loops_song_fkey';
            columns: ['song_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'songs';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      outside_practice: {
        Row: {
          created_at: string;
          id: string;
          minutes: number;
          note: string | null;
          practised_on: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          minutes: number;
          note?: string | null;
          practised_on: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          minutes?: number;
          note?: string | null;
          practised_on?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      practice_sessions: {
        Row: {
          created_at: string;
          duration_seconds: number;
          id: string;
          loop_id: string;
          repeats: number;
          speed_ratio: number;
          started_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          duration_seconds: number;
          id?: string;
          loop_id: string;
          repeats?: number;
          speed_ratio: number;
          started_at: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          duration_seconds?: number;
          id?: string;
          loop_id?: string;
          repeats?: number;
          speed_ratio?: number;
          started_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'practice_sessions_loop_fkey';
            columns: ['loop_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'loops';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      routine_days: {
        Row: {
          created_at: string;
          day: string;
          routine_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          day: string;
          routine_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          day?: string;
          routine_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'routine_days_routine_fkey';
            columns: ['routine_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'routines';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      routine_steps: {
        Row: {
          beat_unit: number | null;
          beats_per_bar: number | null;
          captured_bpm: number | null;
          cue: string;
          drill: string | null;
          groove_key: string | null;
          id: string;
          kind: string;
          label: string;
          link_id: string | null;
          loop_id: string | null;
          minutes: number | null;
          position: number;
          practice_id: string | null;
          practice_required: boolean;
          recording_kind: string | null;
          routine_id: string;
          song_id: string | null;
          suggested_bpm: number | null;
          user_id: string;
          video_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          beat_unit?: number | null;
          beats_per_bar?: number | null;
          captured_bpm?: number | null;
          cue?: string;
          drill?: string | null;
          groove_key?: string | null;
          id: string;
          kind: string;
          label: string;
          link_id?: string | null;
          loop_id?: string | null;
          minutes?: number | null;
          position: number;
          practice_id?: string | null;
          practice_required?: boolean;
          recording_kind?: string | null;
          routine_id: string;
          song_id?: string | null;
          suggested_bpm?: number | null;
          user_id: string;
          video_id?: string | null;
        };
        Update: {
          beat_unit?: number | null;
          beats_per_bar?: number | null;
          captured_bpm?: number | null;
          cue?: string;
          drill?: string | null;
          groove_key?: string | null;
          id?: string;
          kind?: string;
          label?: string;
          link_id?: string | null;
          loop_id?: string | null;
          minutes?: number | null;
          position?: number;
          practice_id?: string | null;
          practice_required?: boolean;
          recording_kind?: string | null;
          routine_id?: string;
          song_id?: string | null;
          suggested_bpm?: number | null;
          user_id?: string;
          video_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'routine_steps_link_id_user_id_fkey';
            columns: ['link_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'song_links';
            referencedColumns: ['id', 'user_id'];
          },
          {
            foreignKeyName: 'routine_steps_loop_id_user_id_fkey';
            columns: ['loop_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'loops';
            referencedColumns: ['id', 'user_id'];
          },
          {
            foreignKeyName: 'routine_steps_practice_id_user_id_fkey';
            columns: ['practice_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'free_practices';
            referencedColumns: ['id', 'user_id'];
          },
          {
            foreignKeyName: 'routine_steps_routine_id_user_id_fkey';
            columns: ['routine_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'routines';
            referencedColumns: ['id', 'user_id'];
          },
          {
            foreignKeyName: 'routine_steps_song_id_user_id_fkey';
            columns: ['song_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'songs';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      routines: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          revision: number;
          updated_at: string;
          user_id: string;
          write_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id: string;
          name: string;
          revision?: number;
          updated_at?: string;
          user_id: string;
          write_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          revision?: number;
          updated_at?: string;
          user_id?: string;
          write_id?: string;
        };
        Relationships: [];
      };
      song_links: {
        Row: {
          bar_one_seconds: number | null;
          created_at: string;
          id: string;
          kind: Database['public']['Enums']['song_link_kind'];
          provider: Database['public']['Enums']['song_link_provider'];
          song_id: string;
          updated_at: string;
          url: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          bar_one_seconds?: number | null;
          created_at?: string;
          id?: string;
          kind: Database['public']['Enums']['song_link_kind'];
          provider: Database['public']['Enums']['song_link_provider'];
          song_id: string;
          updated_at?: string;
          url: string;
          user_id?: string;
        };
        Update: {
          bar_one_seconds?: number | null;
          created_at?: string;
          id?: string;
          kind?: Database['public']['Enums']['song_link_kind'];
          provider?: Database['public']['Enums']['song_link_provider'];
          song_id?: string;
          updated_at?: string;
          url?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'song_links_song_fkey';
            columns: ['song_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'songs';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      song_list_items: {
        Row: {
          created_at: string;
          list_id: string;
          song_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          list_id: string;
          song_id: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          list_id?: string;
          song_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'song_list_items_list_fkey';
            columns: ['list_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'song_lists';
            referencedColumns: ['id', 'user_id'];
          },
          {
            foreignKeyName: 'song_list_items_song_fkey';
            columns: ['song_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'songs';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      song_lists: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      song_sessions: {
        Row: {
          created_at: string;
          duration_seconds: number;
          id: string;
          song_id: string;
          source: Database['public']['Enums']['song_session_source'];
          speed_ratio: number;
          started_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          duration_seconds: number;
          id?: string;
          song_id: string;
          source: Database['public']['Enums']['song_session_source'];
          speed_ratio: number;
          started_at: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          duration_seconds?: number;
          id?: string;
          song_id?: string;
          source?: Database['public']['Enums']['song_session_source'];
          speed_ratio?: number;
          started_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'song_sessions_song_fkey';
            columns: ['song_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'songs';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      songs: {
        Row: {
          artist: string;
          bar_count: number;
          created_at: string;
          drum_track_index: number | null;
          file_hash: string;
          file_path: string;
          id: string;
          last_played_at: string | null;
          original_tempo: number;
          title: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          artist?: string;
          bar_count: number;
          created_at?: string;
          drum_track_index?: number | null;
          file_hash: string;
          file_path: string;
          id?: string;
          last_played_at?: string | null;
          original_tempo: number;
          title: string;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          artist?: string;
          bar_count?: number;
          created_at?: string;
          drum_track_index?: number | null;
          file_hash?: string;
          file_path?: string;
          id?: string;
          last_played_at?: string | null;
          original_tempo?: number;
          title?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      user_settings: {
        Row: {
          count_in_bars: number;
          count_in_mode: Database['public']['Enums']['count_in_mode'];
          created_at: string;
          drums_muted_default: boolean;
          metronome_accent: boolean;
          metronome_accent_sound: Database['public']['Enums']['metronome_sound'];
          metronome_on: boolean;
          metronome_sound: Database['public']['Enums']['metronome_sound'];
          metronome_subdivision: number;
          metronome_volume: number;
          updated_at: string;
          user_id: string;
          week_starts_on: number;
        };
        ComputedFields: never;
        Insert: {
          count_in_bars?: number;
          count_in_mode?: Database['public']['Enums']['count_in_mode'];
          created_at?: string;
          drums_muted_default?: boolean;
          metronome_accent?: boolean;
          metronome_accent_sound?: Database['public']['Enums']['metronome_sound'];
          metronome_on?: boolean;
          metronome_sound?: Database['public']['Enums']['metronome_sound'];
          metronome_subdivision?: number;
          metronome_volume?: number;
          updated_at?: string;
          user_id: string;
          week_starts_on?: number;
        };
        Update: {
          count_in_bars?: number;
          count_in_mode?: Database['public']['Enums']['count_in_mode'];
          created_at?: string;
          drums_muted_default?: boolean;
          metronome_accent?: boolean;
          metronome_accent_sound?: Database['public']['Enums']['metronome_sound'];
          metronome_on?: boolean;
          metronome_sound?: Database['public']['Enums']['metronome_sound'];
          metronome_subdivision?: number;
          metronome_volume?: number;
          updated_at?: string;
          user_id?: string;
          week_starts_on?: number;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      save_routine: {
        Args: {
          p_id: string;
          p_name: string;
          p_revision: number;
          p_steps: Json;
          p_user_id: string;
          p_write_id: string;
        };
        Returns: number;
      };
    };
    Enums: {
      count_in_mode: 'start' | 'every_repeat';
      loop_status: 'active' | 'finished';
      metronome_sound:
        | 'click'
        | 'side_stick'
        | 'hi_hat'
        | 'cowbell'
        | 'claves'
        | 'woodblock_high'
        | 'woodblock_low';
      song_link_kind: 'original' | 'drumless' | 'other';
      song_link_provider: 'youtube' | 'spotify' | 'web';
      song_session_source: 'tab' | 'original' | 'drumless';
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      count_in_mode: ['start', 'every_repeat'],
      loop_status: ['active', 'finished'],
      metronome_sound: [
        'click',
        'side_stick',
        'hi_hat',
        'cowbell',
        'claves',
        'woodblock_high',
        'woodblock_low',
      ],
      song_link_kind: ['original', 'drumless', 'other'],
      song_link_provider: ['youtube', 'spotify', 'web'],
      song_session_source: ['tab', 'original', 'drumless'],
    },
  },
} as const;
