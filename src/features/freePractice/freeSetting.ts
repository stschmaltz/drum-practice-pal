/**
 * What the Free practice page works out from the user's sessions (Unit 23):
 * where it opens, and today's line. Pure. Nothing is stored for either: the
 * page opens at the BPM and meter of the last free session, which is the one
 * most of that session was played at.
 */
import { drillKeyOf, type FreeSession } from '@/features/practice/freeSessions';
import { dayKeyOf } from '@/features/stats/days';
import { isFreePractice, sessionDay } from '@/features/stats/sessionDay';
import { minutesLabel } from '@/features/stats/statLabels';
import { DEFAULT_FREE_METER, offeredMeter, type FreeMeter } from './clickScore';
import { clampBpm, DEFAULT_FREE_BPM } from './freeTempo';

/** What the click is set to on the page: a BPM and a meter it offers. */
export interface FreeSetting {
  bpm: number;
  meter: FreeMeter;
}

/** The first time: 120 in 4/4. */
export const DEFAULT_FREE_SETTING: FreeSetting = {
  bpm: DEFAULT_FREE_BPM,
  meter: DEFAULT_FREE_METER,
};

/** A session as these sums need it; anything of another kind is skipped. */
type MaybeFree =
  | Pick<
      FreeSession,
      'kind' | 'started_at' | 'duration_seconds' | 'bpm' | 'beats_per_bar' | 'beat_unit' | 'drill'
    >
  | { kind?: 'loop' | 'song'; started_at: string; duration_seconds: number }
  // Practice added by hand (Unit 22): a day and no start, and never free practice.
  | { kind: 'outside' };

/**
 * Where the page opens: the BPM and meter of the free session that started
 * last (the later in the list, of two in the same instant), or the default
 * before there is one. A BPM outside the page's bounds goes to the nearest
 * end, and a meter the page doesn't offer (a later build's) to the default,
 * keeping the BPM. A session on a drill (Unit 26) doesn't count: the drill
 * brings its own tempo back, and the metronome keeps the one it was left at.
 */
export function lastFreeSetting(sessions: readonly MaybeFree[] | undefined): FreeSetting {
  let last: Extract<MaybeFree, { kind: 'free' }> | null = null;
  for (const session of sessions ?? []) {
    if (!isFreePractice(session) || drillKeyOf(session) !== null) continue;
    if (last === null || Date.parse(session.started_at) >= Date.parse(last.started_at)) {
      last = session;
    }
  }
  if (last === null) return DEFAULT_FREE_SETTING;
  const meter = offeredMeter({ beatsPerBar: last.beats_per_bar, beatUnit: last.beat_unit });
  return { bpm: clampBpm(last.bpm), meter: meter ?? DEFAULT_FREE_METER };
}

/** Free practice logged on `now`'s local day, in seconds: to the metronome alone and on drills. */
export function freeSecondsToday(sessions: readonly MaybeFree[] | undefined, now: Date): number {
  const today = dayKeyOf(now);
  let seconds = 0;
  for (const session of sessions ?? []) {
    // The one answer to "which day was this on" (stats/sessionDay.ts), as Stats counts it.
    if (isFreePractice(session) && sessionDay(session) === today) {
      seconds += session.duration_seconds;
    }
  }
  return seconds;
}

/** "Today: 12 min of free practice"; null before any is logged today, when the page says nothing. */
export function todayLine(seconds: number): string | null {
  return seconds > 0 ? `Today: ${minutesLabel(seconds)} of free practice` : null;
}

/**
 * What the page says, where today's line is, while the click runs at volume 0:
 * nothing else sounds there, so that time is nobody's practice and isn't
 * counted (`FreePractice.silent`), and a drummer watching the beat display on
 * a quiet pad would otherwise see "Today" stand still with no reason given
 * (23 QA issue 6). Fixed copy.
 */
export const SILENT_UNCOUNTED_COPY = "Volume is at 0, so this time isn't counted.";
