/**
 * What "Sign out anyway" would throw away, in words: the user's queued writes
 * (the outbox), counted by what they are to a drummer, not by row. Pure, so
 * the wording is tested without a database; `useUnsentLines`
 * (unsentWrites.ts) feeds it.
 *
 * A loop's speed nudged five times is five entries and one thing lost (only
 * the last would have stayed), so loops and songs are counted, not entries.
 * Practice sessions are each their own.
 */
import type { OutboxEntry } from './offlineDb';

export interface UnsentCounts {
  sessions: number;
  /** Loops with a speed waiting. */
  loopSpeeds: number;
  /** Loops marked finished or reopened. */
  loopStatuses: number;
  /** Loops with any other change waiting (a replayed edit of a name or bars). */
  otherLoopChanges: number;
  /** Songs whose "last played" is waiting. */
  songsPlayed: number;
}

export function countUnsent(entries: readonly OutboxEntry[]): UnsentCounts {
  let sessions = 0;
  const speeds = new Set<string>();
  const statuses = new Set<string>();
  const others = new Set<string>();
  const songs = new Set<string>();
  for (const entry of entries) {
    if (entry.kind === 'session') {
      sessions += 1;
    } else if (entry.kind === 'songPlayed') {
      songs.add(entry.songId);
    } else {
      const fields = Object.keys(entry.changes);
      if (fields.includes('speed_ratio')) speeds.add(entry.loopId);
      if (fields.includes('status')) statuses.add(entry.loopId);
      if (fields.some((field) => field !== 'speed_ratio' && field !== 'status')) {
        others.add(entry.loopId);
      }
    }
  }
  return {
    sessions,
    loopSpeeds: speeds.size,
    loopStatuses: statuses.size,
    otherLoopChanges: others.size,
    songsPlayed: songs.size,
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
          ? 'The speed of 1 loop'
          : `The speeds of ${counts.loopSpeeds} loops`,
      );
    }
    if (counts.loopStatuses > 0) {
      lines.push(
        counts.loopStatuses === 1
          ? '1 loop marked finished or reopened'
          : `${counts.loopStatuses} loops marked finished or reopened`,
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
          ? 'When you last played 1 song'
          : `When you last played ${counts.songsPlayed} songs`,
      );
    }
  }
  if (savesInProgress) lines.push(SAVE_IN_PROGRESS_LINE);
  return lines.length > 0 ? lines : [UNSENT_UNKNOWN_LINE];
}
