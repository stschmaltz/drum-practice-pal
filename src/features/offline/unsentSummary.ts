/**
 * What "Sign out anyway" would throw away, in words: the user's queued writes
 * (the outbox), counted by what they are to a drummer, not by row. Pure, so
 * the wording is tested without a database; `useUnsentSummary`
 * (unsentWrites.ts) feeds it.
 *
 * A loop's speed nudged five times is five entries and one thing lost (only
 * the last would have stayed), so loops and songs are counted, not entries.
 * Practice sessions are each their own. A loop finished and reopened is
 * counted once, as the later of the two: that is the mark that would be lost.
 */
import type { OutboxEntry } from './offlineDb';

export interface UnsentCounts {
  sessions: number;
  /** Loops with a speed waiting. */
  loopSpeeds: number;
  /** Loops whose latest mark waiting is "finished". */
  loopsFinished: number;
  /** Loops whose latest mark waiting is a reopening. */
  loopsReopened: number;
  /** Loops with any other change waiting (a replayed edit of a name or bars). */
  otherLoopChanges: number;
  /** Songs whose "last played" is waiting. */
  songsPlayed: number;
  /** Days a routine was played that are waiting. */
  routineDays: number;
  /** Writes of a kind this build doesn't know: a newer one, in another tab, queued them. */
  unknown: number;
}

export function countUnsent(entries: readonly OutboxEntry[]): UnsentCounts {
  let sessions = 0;
  const speeds = new Set<string>();
  // Each loop's latest mark waiting, by when it was queued (the outbox is read in no order).
  const statuses = new Map<string, { status: string; queuedAt: number }>();
  const others = new Set<string>();
  const songs = new Set<string>();
  let routineDays = 0;
  let unknown = 0;
  for (const entry of entries) {
    if (entry.kind === 'session') {
      sessions += 1;
    } else if (entry.kind === 'songPlayed') {
      songs.add(entry.songId);
    } else if (entry.kind === 'routineDay') {
      routineDays += 1;
    } else if (entry.kind !== 'loopEdit') {
      unknown += 1;
    } else {
      const fields = Object.keys(entry.changes);
      if (fields.includes('speed_ratio')) speeds.add(entry.loopId);
      const latest = statuses.get(entry.loopId);
      if (entry.changes.status !== undefined && (!latest || entry.queuedAt >= latest.queuedAt)) {
        statuses.set(entry.loopId, { status: entry.changes.status, queuedAt: entry.queuedAt });
      }
      if (fields.some((field) => field !== 'speed_ratio' && field !== 'status')) {
        others.add(entry.loopId);
      }
    }
  }
  const marks = [...statuses.values()].map((mark) => mark.status);
  return {
    sessions,
    loopSpeeds: speeds.size,
    loopsFinished: marks.filter((status) => status === 'finished').length,
    loopsReopened: marks.filter((status) => status !== 'finished').length,
    otherLoopChanges: others.size,
    songsPlayed: songs.size,
    routineDays,
    unknown,
  };
}

/** Said when something is waiting that can't be counted (an unreadable outbox, a write with no entry). */
export const UNSENT_UNKNOWN_LINE = 'Your latest practice or changes';

const SAVE_IN_PROGRESS_LINE = 'A save that is still in progress';

/**
 * One line per kind of thing waiting, for the list under the warning. `counts`
 * is null when the outbox couldn't be read; `savesInProgress` is a write this
 * page is sending that has no outbox entry (an upload, a settings save).
 * Never empty: it is only asked while something is unsent.
 */
export function unsentLines(counts: UnsentCounts | null, savesInProgress: boolean): string[] {
  const lines: string[] = [];
  if (counts === null) {
    lines.push(UNSENT_UNKNOWN_LINE);
  } else {
    if (counts.sessions > 0) {
      lines.push(
        counts.sessions === 1 ? '1 practice session' : `${counts.sessions} practice sessions`,
      );
    }
    if (counts.loopSpeeds > 0) {
      lines.push(
        counts.loopSpeeds === 1
          ? 'The new speed of 1 loop'
          : `The new speeds of ${counts.loopSpeeds} loops`,
      );
    }
    if (counts.loopsFinished > 0) {
      lines.push(
        counts.loopsFinished === 1
          ? '1 loop marked finished'
          : `${counts.loopsFinished} loops marked finished`,
      );
    }
    if (counts.loopsReopened > 0) {
      lines.push(
        counts.loopsReopened === 1 ? '1 loop reopened' : `${counts.loopsReopened} loops reopened`,
      );
    }
    if (counts.otherLoopChanges > 0) {
      lines.push(
        counts.otherLoopChanges === 1
          ? '1 other change to a loop'
          : `${counts.otherLoopChanges} other changes to loops`,
      );
    }
    if (counts.songsPlayed > 0) {
      lines.push(
        counts.songsPlayed === 1
          ? 'The last-played time of 1 song'
          : `The last-played time of ${counts.songsPlayed} songs`,
      );
    }
    if (counts.routineDays > 0) {
      lines.push(
        counts.routineDays === 1
          ? '1 day you played a routine'
          : `${counts.routineDays} days you played a routine`,
      );
    }
    if (counts.unknown > 0) lines.push(UNSENT_UNKNOWN_LINE);
  }
  if (savesInProgress) lines.push(SAVE_IN_PROGRESS_LINE);
  return lines.length > 0 ? lines : [UNSENT_UNKNOWN_LINE];
}
