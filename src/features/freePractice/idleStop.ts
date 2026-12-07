/**
 * The idle stop (Unit 23): a click loops for ever, where a song ends. Left on
 * by mistake it would record hours of practice nobody did, and the wake lock
 * would hold a phone's screen on to do it. So after
 * `FREE_PRACTICE_IDLE_MINUTES` with no tap, key or pedal press on the page it
 * pauses itself, and the session's time ends there. Pure: `useIdleStop` keeps
 * the times and asks.
 */

/** How long the click plays on untouched before it pauses itself: an hour (Shane, 2026-12-06). */
export const FREE_PRACTICE_IDLE_MINUTES = 60;

export const FREE_PRACTICE_IDLE_MS = FREE_PRACTICE_IDLE_MINUTES * 60 * 1000;

declare global {
  interface Window {
    /** Outside production builds only: a shorter idle stop, so a test needn't wait an hour. */
    __drumPalFreeIdleMs?: number;
  }
}

/**
 * The idle stop's length. `FREE_PRACTICE_IDLE_MS`, unless a test or QA run set
 * `window.__drumPalFreeIdleMs` in dev, test or the e2e build (`--mode
 * development`). An allow-list of modes written out in full, like
 * debugPractice.ts, so Vite drops the override from every other build.
 */
export function freePracticeIdleMs(): number {
  if (import.meta.env.MODE !== 'development' && import.meta.env.MODE !== 'test') {
    return FREE_PRACTICE_IDLE_MS;
  }
  const override = typeof window === 'undefined' ? undefined : window.__drumPalFreeIdleMs;
  return typeof override === 'number' && override > 0 ? override : FREE_PRACTICE_IDLE_MS;
}

/** What the idle stop goes by, all in wall-clock ms. */
export interface IdleClock {
  /** When the click last started sounding; null while it doesn't. */
  soundingSince: number | null;
  /** The last tap, key or pedal press on the page; null before any. */
  lastInputAt: number | null;
}

/**
 * The moment the click pauses itself if nothing is pressed first: the idle
 * length after the later of its start and the last press. Null while nothing
 * sounds: there is nothing to stop, and no limit on what counts.
 */
export function idleDeadline(
  { soundingSince, lastInputAt }: IdleClock,
  idleMs: number,
): number | null {
  if (soundingSince === null) return null;
  return Math.max(soundingSince, lastInputAt ?? soundingSince) + idleMs;
}

/** Whether the deadline has come. A clock set back only makes the wait longer. */
export function isIdleAt(now: number, deadline: number | null): boolean {
  return deadline !== null && now >= deadline;
}

/**
 * What the page says once it has paused itself. Fixed copy: it names the
 * length in words, so a test keeps it in step with `FREE_PRACTICE_IDLE_MINUTES`.
 * Short on purpose: its row is one line tall and can't grow (freeLayout.ts),
 * and "…Press Play to carry on." wrapped onto the session's line under it in a
 * 360 px window with text at 125% (23 Test round 2, bug 3).
 */
export const IDLE_PAUSED_COPY = 'Paused after an hour. Press Play.';
