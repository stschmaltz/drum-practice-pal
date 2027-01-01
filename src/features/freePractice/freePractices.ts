import { drillKeyOf, type FreeSession } from '@/features/practice/freeSessions';
import type { AnySession } from '@/features/practice/songSessions';
import type { DayKey } from '@/features/stats/days';
import { practiceDays } from '@/features/stats/practiceDays';
import { isFreePractice, sessionDay } from '@/features/stats/sessionDay';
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

/** Played on the metronome's page, under a name or none. A drill's sessions are the drill's. */
const isOnMetronome = (session: FreeSession) => drillKeyOf(session) === null;

// The device may still own a copy during replay. The database wins once
// present (it may already have cleared a deleted practice reference).
export function practiceRows(
  sessions: readonly AnySession[] | undefined,
  queued: readonly FreeSession[],
) {
  const free = uniqueById([...(sessions ?? []).filter(isFreePractice), ...queued]);
  return free
    .filter(isOnMetronome)
    .sort(
      (a, b) => Date.parse(b.started_at) - Date.parse(a.started_at) || b.id.localeCompare(a.id),
    );
}

/**
 * The click each day's last session of one practice ended on, for the days
 * where that isn't the click most of the day was played to: an edge found by
 * stepping up and dropping back can be the shorter part of its day, and is the
 * tempo looked for weeks later. Left out where the last session kept no ending
 * (an older row): an earlier session's would not be how the day ended.
 */
export function dayEndings(rows: readonly FreeSession[]): Map<DayKey, string> {
  const endings = new Map<DayKey, string>();
  for (const { day, bpm } of practiceDays(rows)) {
    const sessions = practiceRows(
      rows.filter((row) => row.duration_seconds > 0 && sessionDay(row) === day),
      [],
    );
    const last = sessions[0];
    // Mostly to a backing: its last click is one played before the band, not the ending.
    if (last?.last_click_bpm == null || last.groove) continue;
    const meter = `${last.last_click_beats_per_bar}/${last.last_click_beat_unit}`;
    let inMeter = 0;
    let inOthers = 0;
    for (const row of sessions) {
      if (`${row.beats_per_bar}/${row.beat_unit}` === meter) inMeter += row.duration_seconds;
      else inOthers += row.duration_seconds;
    }
    const otherMeter = inOthers >= inMeter;
    if (last.last_click_bpm === bpm && !otherMeter) continue;
    endings.set(day, `${last.last_click_bpm} BPM${otherMeter ? ` in ${meter}` : ''}`);
  }
  return endings;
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

// A partial ending from a legacy session cannot supply a missing meter or BPM.
export function endingClick(
  row: Pick<
    FreeSession,
    'practice_id' | 'last_click_bpm' | 'last_click_beats_per_bar' | 'last_click_beat_unit'
  >,
) {
  const {
    last_click_bpm: bpm,
    last_click_beats_per_bar: beats_per_bar,
    last_click_beat_unit: beat_unit,
  } = row;
  return bpm != null && beats_per_bar != null && beat_unit != null
    ? { practice_id: row.practice_id, bpm, beats_per_bar, beat_unit }
    : null;
}

export function recallSetting(row: FreeSession): FreeSetting {
  const click = endingClick(row) ?? row;
  const meter = { beatsPerBar: click.beats_per_bar, beatUnit: click.beat_unit };
  return {
    bpm: clampBpm(click.bpm),
    meter: offeredMeter(meter) ?? DEFAULT_FREE_METER,
  };
}
