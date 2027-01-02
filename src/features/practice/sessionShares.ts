/**
 * Whose practice a session is, when it can begin under one and end under another (Unit
 * 37b). A session too short to log stays open through a pause, so 20 seconds of a click
 * before a routine is started, or after it is ended, are in one session with the routine's
 * own. Each owner (a saved routine's id) is given only the time played under it. Pure.
 */
import { playedMsAt, type TrackerState } from './sessionTracker';

/** What one owner has had of the session, and when that began (ms). */
interface Share {
  ms: number;
  since: number;
}

export interface SessionShares {
  session: string | null;
  /** Whose the time is from here on; null for nobody's. */
  owner: string | null;
  /** When it became theirs, or was last asked: no time given out next was played before it. */
  from: number;
  /** The session's play time already given out. */
  givenMs: number;
  shares: Readonly<Record<string, Share>>;
}

export const NO_SHARES: SessionShares = {
  session: null,
  owner: null,
  from: 0,
  givenMs: 0,
  shares: {},
};

/** Gives what has been played since the last call to the owner it was played under. */
export function giveOut(given: SessionShares, open: TrackerState, now: number): SessionShares {
  if (!open || given.session !== open.id) return given;
  const { owner, givenMs, shares, from } = given;
  const playedMs = playedMsAt(open, now);
  const ms = playedMs - givenMs;
  if (ms <= 0) return given;
  if (!owner) return { ...given, givenMs: playedMs };
  const before = shares[owner];
  // A stretch the machine slept into counts from where it was heard again.
  const began = open.playedMs > givenMs ? from : Math.max(from, open.playingSince ?? from);
  const share = { ms: (before?.ms ?? 0) + ms, since: before?.since ?? began };
  return { ...given, givenMs: playedMs, shares: { ...shares, [owner]: share } };
}

/** From here on the open session's time is `owner`'s. Another session starts from nothing. */
export function ownedBy(
  given: SessionShares,
  open: TrackerState,
  owner: string | null,
  now: number,
): SessionShares {
  if (!open) return NO_SHARES;
  const own = given.session === open.id ? given : { ...NO_SHARES, session: open.id };
  return { ...own, owner, from: now };
}

/**
 * Who was played for as long as a session has to be to be logged, and when their own share
 * of it began. The session itself can have been open since the day before.
 */
export const ownersOf = ({ shares }: SessionShares, minPlaySeconds: number) =>
  Object.entries(shares)
    .filter(([, { ms }]) => ms >= minPlaySeconds * 1000)
    .map(([owner, { since }]) => ({ owner, since }));
