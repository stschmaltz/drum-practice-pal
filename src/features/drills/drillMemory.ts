/**
 * What the app remembers of a drill (Unit 33), worked out from the user's free
 * practice sessions: nothing about a drill is stored but the key on each
 * session. Pure; `now` is passed in. The tempo is the one the click was set
 * to, and every line says it as that: the app can't hear how it was played.
 */
import { endingClick } from '@/features/freePractice/freePractices';
import { clampBpm } from '@/features/freePractice/freeTempo';
import { drillKeyOf, type FreeSession } from '@/features/practice/freeSessions';
import { practiceDateLabel } from '@/features/practice/sessions';
import type { AnySession } from '@/features/practice/songSessions';
import { dayKeyOf } from '@/features/stats/days';
import { isFreePractice, sessionDay } from '@/features/stats/sessionDay';
import { minutesLabel } from '@/features/stats/statLabels';
import { uniqueById } from '@/lib/fetchAllPages';

/** A session as these sums need it; anything that isn't free practice on a drill is skipped. */
export type MaybeDrillSession =
  | Pick<
      FreeSession,
      | 'kind'
      | 'started_at'
      | 'duration_seconds'
      | 'bpm'
      | 'drill'
      | 'practice_id'
      | 'last_click_bpm'
      | 'last_click_beats_per_bar'
      | 'last_click_beat_unit'
    >
  | { kind?: 'loop' | 'song'; started_at: string }
  | { kind: 'outside' };

/** One session on a drill: when, how long, and the BPM most of it was played at. */
export interface DrillSession {
  startedAt: string;
  seconds: number;
  bpm: number;
  /** The last BPM that sounded in it; null on a session from before those were kept. */
  endedAtBpm: number | null;
}

export interface DrillMemory {
  /** The session that started last. */
  last: DrillSession;
  /**
   * The BPM it was begun at: the one most of its first practice day was played
   * at (the later on a tie). Null until there are two practice days, when it
   * says something the last session doesn't.
   */
  startedAtBpm: number | null;
}

/**
 * The BPM a drill opens at, as a named practice does (Unit 24): the last one
 * that sounded in its last session, or the one most of it was played at where
 * that wasn't kept, or its own starting BPM when it has no session. The one
 * place that says so; every line on show says the most-played BPM.
 */
export function reopensAtBpm(memory: DrillMemory | null, startBpm: number): number {
  return clampBpm(memory?.last.endedAtBpm ?? memory?.last.bpm ?? startBpm);
}

/** The sessions read, with those the device still has to send: the drill was played in them too. */
export function withUnsent(
  sessions: readonly AnySession[] | undefined,
  unsent: readonly FreeSession[],
): readonly AnySession[] | undefined {
  return unsent.length > 0 ? uniqueById([...(sessions ?? []), ...unsent]) : sessions;
}

/** How many drills "Lately" lists. */
export const LATELY_COUNT = 5;

/** Every drill the user has practised, by its key, a key the app no longer has included. */
export function drillMemories(
  sessions: readonly MaybeDrillSession[] | undefined,
): Map<string, DrillMemory> {
  const byDrill = new Map<string, (DrillSession & { day: string })[]>();
  for (const session of sessions ?? []) {
    if (!isFreePractice(session)) continue;
    const key = drillKeyOf(session);
    if (key === null) continue;
    const played = {
      startedAt: session.started_at,
      seconds: session.duration_seconds,
      bpm: session.bpm,
      endedAtBpm: endingClick(session)?.bpm ?? null,
      day: sessionDay(session),
    };
    const known = byDrill.get(key);
    if (known) known.push(played);
    else byDrill.set(key, [played]);
  }

  const memories = new Map<string, DrillMemory>();
  for (const [key, unordered] of byDrill) {
    // By start; two in the same instant keep the list's own order.
    const played = unordered.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
    const first = played[0];
    const last = played.at(-1);
    if (!first || !last) continue;
    memories.set(key, {
      last: {
        startedAt: last.startedAt,
        seconds: last.seconds,
        bpm: last.bpm,
        endedAtBpm: last.endedAtBpm,
      },
      startedAtBpm:
        first.day === last.day
          ? null
          : mostPlayedBpm(played.filter((session) => session.day === first.day)),
    });
  }
  return memories;
}

/** The BPM with the most time in these sessions, in order; of two equal, the one played later. */
function mostPlayedBpm(sessions: readonly DrillSession[]): number | null {
  const seconds = new Map<number, number>();
  for (const { bpm, seconds: played } of sessions) {
    const before = seconds.get(bpm) ?? 0;
    // Put back at the end, so the map runs in the order each BPM was last played.
    seconds.delete(bpm);
    seconds.set(bpm, before + played);
  }
  let most: number | null = null;
  for (const [bpm, played] of seconds) {
    if (most === null || played >= (seconds.get(most) ?? 0)) most = bpm;
  }
  return most;
}

/** The drills practised most recently, the last one first, of those `isKnown` (the catalogue's). */
export function latelyDrillKeys(
  memories: ReadonlyMap<string, DrillMemory>,
  isKnown: (key: string) => boolean,
  count = LATELY_COUNT,
): string[] {
  return [...memories]
    .filter(([key]) => isKnown(key))
    .sort(([, a], [, b]) => Date.parse(b.last.startedAt) - Date.parse(a.last.startedAt))
    .slice(0, count)
    .map(([key]) => key);
}

/** The list's line for a drill practised before: "Last: 92 BPM · 3 days ago". */
export function lastLine({ last }: DrillMemory, now: Date): string {
  return `Last: ${last.bpm} BPM · ${practiceDateLabel(last.startedAt, now)}`;
}

/** The drill's own screen: "Last time: 92 BPM · 12 min · 3 days ago". */
export function lastTimeLine({ last }: DrillMemory, now: Date): string {
  return `Last time: ${last.bpm} BPM · ${minutesLabel(last.seconds)} · ${practiceDateLabel(last.startedAt, now)}`;
}

/** "Started at 70 BPM", once there are two practice days; null before. */
export function startedLine({ startedAtBpm }: DrillMemory): string | null {
  return startedAtBpm === null ? null : `Started at ${startedAtBpm} BPM`;
}

/** Time logged on one drill on `now`'s local day, in seconds: this sitting's sessions once they are. */
function drillSecondsToday(
  sessions: readonly MaybeDrillSession[],
  drill: string,
  now: Date,
): number {
  const today = dayKeyOf(now);
  let seconds = 0;
  for (const session of sessions) {
    if (!isFreePractice(session) || drillKeyOf(session) !== drill) continue;
    if (sessionDay(session) === today) seconds += session.duration_seconds;
  }
  return seconds;
}

/**
 * The two lines on a drill's screen that say what practice on it was logged
 * (33 QA issue 4). `last` is the time before this visit ("Last time: …"), or
 * that there has been none; `today` is what today came to, this visit's
 * sessions included as they are logged, and where it was begun. Only what the
 * sessions read say: nothing at all before they are (`sessions` undefined),
 * and "logged", because practice waiting on the device isn't in them yet.
 */
export function drillLines(
  sessions: readonly MaybeDrillSession[] | undefined,
  drill: string,
  { openedAt, now }: { openedAt: Date; now: Date },
): { last: string | null; today: string | null } {
  if (!sessions) return { last: null, today: null };
  const memory = drillMemoryBefore(sessions, drill, openedAt);
  const seconds = drillSecondsToday(sessions, drill, now);
  const today = seconds > 0 ? `Today: ${minutesLabel(seconds)}` : null;
  if (memory === null) {
    return { last: today ? `${today} on this drill` : 'No practice logged yet', today: null };
  }
  const both = [today, startedLine(memory)].filter((line) => line !== null);
  return { last: lastTimeLine(memory, now), today: both.length > 0 ? both.join(' · ') : null };
}

/**
 * What is remembered of one drill from before `openedAt`, when its screen was
 * opened. The screen's own sessions are left out as they are logged: "last
 * time" stays the sitting to compare this one with, and the tempo it opened at
 * never moves under a drummer who has only paused.
 */
export function drillMemoryBefore(
  sessions: readonly MaybeDrillSession[] | undefined,
  drill: string,
  openedAt: Date,
): DrillMemory | null {
  const before = sessions?.filter(
    (session) =>
      isFreePractice(session) &&
      drillKeyOf(session) === drill &&
      Date.parse(session.started_at) < openedAt.getTime(),
  );
  return drillMemories(before).get(drill) ?? null;
}
