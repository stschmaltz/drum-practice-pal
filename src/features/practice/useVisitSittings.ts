import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import { sessionMinPlaySeconds } from './debugPractice';
import {
  loopTarget,
  targetKey,
  wholeSongTarget,
  type PracticeTarget,
  type SongSource,
} from './sessionTracker';
import type { SittingProgress } from './sittings';
import { songSourceName } from './songSessions';
import {
  clearVisitSittingsOf,
  keepVisitSittingsOf,
  readVisitSittings,
  recordVisitSitting,
  subscribeVisitSittings,
} from './visitSittings';

/** What a screen is practising, and the name its sitting goes by on the overview. */
export interface Practised {
  target: PracticeTarget;
  /** The loop's name, or the source's (`songSourceName`). */
  name: string;
}

/** A loop as what is practised: the loop's practice screen, and a loop set on the play screen. */
export function loopPractised(loop: { id: string; name: string } | null): Practised | null {
  return loop === null ? null : { target: loopTarget(loop.id), name: loop.name };
}

/** The whole song from one source as what is practised (Unit 21), named as its source. */
export function songPractised(songId: string, source: SongSource): Practised {
  return { target: wholeSongTarget(songId, source), name: songSourceName(source) };
}

/**
 * Tells the visit's store of each sitting as it ends: when another loop or
 * source becomes the one open, and when the screen goes. `readSitting` is the
 * tracker's `sitting`, read at that moment.
 *
 * In a layout effect's cleanup on purpose. It runs while the screen is being
 * taken off the page, before the tracker's own (passive) effects end the open
 * session or start the next one's tally, and before the song overview that
 * replaces the screen is painted: the overview's summary is there in its
 * first frame, so it never arrives late and pushes a loop out from under a tap.
 */
export function useSittingRecorder(
  songId: string,
  practised: Practised | null,
  readSitting: () => SittingProgress | null,
): void {
  const key = practised === null ? null : targetKey(practised.target);
  // What is practised as last drawn. Set after the cleanup below has run (effects of one
  // component clean up before any of them runs again), so the cleanup reads the name of
  // what is being left, not of what is arriving.
  const last = useRef(practised);
  useLayoutEffect(() => {
    if (key === null) return;
    return () => {
      const left = last.current;
      const sitting = readSitting();
      // The tracker hasn't heard of it yet (left in the render that opened it).
      if (left === null || sitting === null || targetKey(sitting.target) !== key) return;
      recordVisitSitting({ ...sitting, songId, name: left.name }, sessionMinPlaySeconds());
    };
  }, [songId, key, readSitting]);
  useLayoutEffect(() => {
    last.current = practised;
  });
}

// The overview on show now. A token per mount, so a mount that was only StrictMode's
// rehearsal (cleaned up and mounted again at once) doesn't empty the store as it "leaves".
let showing: object | null = null;

/**
 * This visit's sittings on one song, for its overview: read from the first
 * render (the store is synchronous), emptied by `dismiss` and when the
 * overview is left, and rid of other songs' sittings once this one shows.
 */
export function useVisitSittings(songId: string) {
  const all = useSyncExternalStore(subscribeVisitSittings, readVisitSittings);
  const sittings = useMemo(() => all.filter((sitting) => sitting.songId === songId), [all, songId]);

  useEffect(() => {
    const token = {};
    showing = token;
    keepVisitSittingsOf(songId);
    return () => {
      // Not at once: StrictMode cleans up and mounts again in the same task.
      queueMicrotask(() => {
        if (showing !== token) return;
        showing = null;
        clearVisitSittingsOf(songId);
      });
    };
  }, [songId]);

  const dismiss = useCallback(() => clearVisitSittingsOf(songId), [songId]);
  return { sittings, dismiss };
}
