import type { FreeSession } from '@/features/practice/freeSessions';
import type { AnySession } from '@/features/practice/songSessions';
import { isFreePractice } from '@/features/stats/sessionDay';
import type { Database } from '@/lib/database.types';
import { uniqueById } from '@/lib/fetchAllPages';
import { FREE_PRACTICE_NAME_MAX_LENGTH } from '@/lib/schema';
import { DEFAULT_FREE_METER, offeredMeter } from './clickScore';
import type { FreeSetting } from './freeSetting';
import { clampBpm } from './freeTempo';

type Row = Database['public']['Tables']['free_practices']['Row'];
export const PRACTICE_FIELDS = [
  'id',
  'name',
  'last_practiced_at',
  'created_at',
] as const satisfies readonly (keyof Row)[];
export const PRACTICE_SELECT = 'id, name, last_practiced_at, created_at';
export type FreePractice = Pick<Row, (typeof PRACTICE_FIELDS)[number]>;
export const practiceKeys = {
  list: (userId: string) => ['free-practices', userId] as const,
  writes: (userId: string) => ['free-practices', userId, 'write'] as const,
};

export function practiceName(raw: string) {
  const name = raw.trim();
  return name && [...name].length <= FREE_PRACTICE_NAME_MAX_LENGTH ? name : null;
}

export function matchingPractice(list: readonly FreePractice[], name: string, exceptId?: string) {
  const normalized = name.trim().toLowerCase();
  return list.find(
    (practice) => practice.id !== exceptId && practice.name.toLowerCase() === normalized,
  );
}

// The device may still own a copy during replay. The database wins once
// present (it may already have cleared a deleted practice reference).
export function practiceRows(
  sessions: readonly AnySession[] | undefined,
  queued: readonly FreeSession[],
) {
  return uniqueById([...(sessions ?? []).filter(isFreePractice), ...queued]).sort(
    (a, b) => Date.parse(b.started_at) - Date.parse(a.started_at) || b.id.localeCompare(a.id),
  );
}

export function recentPractices(list: readonly FreePractice[], sessions: readonly FreeSession[]) {
  const latest = new Map<string, number>();
  for (const row of sessions)
    if (row.practice_id && !latest.has(row.practice_id))
      latest.set(row.practice_id, Date.parse(row.started_at));
  const time = (p: FreePractice) =>
    Math.max(latest.get(p.id) ?? 0, p.last_practiced_at ? Date.parse(p.last_practiced_at) : 0);
  return [...list].sort(
    (a, b) =>
      time(b) - time(a) ||
      Date.parse(b.created_at) - Date.parse(a.created_at) ||
      a.id.localeCompare(b.id),
  );
}

export function recallSetting(row: FreeSession): FreeSetting {
  // A legacy or incomplete ending must fall back as a whole to the working setting.
  const {
    last_click_bpm: bpm,
    last_click_beats_per_bar: beatsPerBar,
    last_click_beat_unit: beatUnit,
  } = row;
  const hasEnding = bpm != null && beatsPerBar != null && beatUnit != null;
  const meter = hasEnding
    ? { beatsPerBar, beatUnit }
    : { beatsPerBar: row.beats_per_bar, beatUnit: row.beat_unit };
  return {
    bpm: clampBpm(hasEnding ? bpm : row.bpm),
    meter: offeredMeter(meter) ?? DEFAULT_FREE_METER,
  };
}
