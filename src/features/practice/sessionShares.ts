/**
 * Whose practice a session is, when it can begin under one and end under another (Unit
 * 37b). A session too short to log stays open through a pause, so 20 seconds of a click
 * before a routine is started, or after it is ended, are in one session with the routine's
 * own. Each owner (a saved routine's id) is given only the time played under it. Pure.
 */
import { playedMsAt, type TrackerState } from './sessionTracker';

export interface SessionShares {
  session: string | null;
  /** Whose the time is from here on; null for nobody's. */
  owner: string | null;
  /** The session's play time already given out. */
  givenMs: number;
  ms: Readonly<Record<string, number>>;
}

export const NO_SHARES: SessionShares = { session: null, owner: null, givenMs: 0, ms: {} };

/** Gives what has been played since the last call to the owner it was played under. */
export function giveOut(shares: SessionShares, open: TrackerState, now: number): SessionShares {
  if (!open || shares.session !== open.id) return shares;
  const playedMs = playedMsAt(open, now);
  const { owner, givenMs, ms } = shares;
  const since = Math.max(0, playedMs - givenMs);
  return {
    ...shares,
    givenMs: Math.max(playedMs, givenMs),
    ms: owner ? { ...ms, [owner]: (ms[owner] ?? 0) + since } : ms,
  };
}

/** From here on the open session's time is `owner`'s. Another session starts from nothing. */
export function ownedBy(
  shares: SessionShares,
  open: TrackerState,
  owner: string | null,
): SessionShares {
  if (!open) return NO_SHARES;
  return shares.session === open.id
    ? { ...shares, owner }
    : { ...NO_SHARES, session: open.id, owner };
}

/** Who was played for as long as a session has to be to be logged. */
export const ownersOf = ({ ms }: SessionShares, minPlaySeconds: number): string[] =>
  Object.keys(ms).filter((owner) => ms[owner]! >= minPlaySeconds * 1000);
