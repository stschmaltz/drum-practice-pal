import type { Loop } from '@/features/loops/loopForm';
import { isLoopSessionRecord } from '@/features/practice/sessionTracker';
import type { PracticeTracker } from '@/features/practice/usePracticeTracker';

/** Which of its lines `SessionNotice` shows; null for none. */
export type SessionNoticeKind = 'unsaved' | 'waiting' | 'logged' | null;

/**
 * What `SessionNotice` has to say about the last practice session, in the
 * order it says it: a session that couldn't be saved first, then one waiting
 * for the connection, then the one just logged. One rule for the notice and
 * for a screen that draws it above its score and must know, in the render
 * that draws it, that the page above the score is about to change
 * (`useStaysOnScreen`'s `layout` on the practice screen).
 *
 * `showLogged` false where a pause shows nothing (the practice screen). A
 * logged session whose loop has been deleted since (here or on another
 * device) says nothing: it would be about nothing on show. Nor does a whole
 * song's or free practice's: the notice is a loop's.
 */
export function sessionNoticeKind(
  { unsaved, waiting, lastLogged }: Pick<PracticeTracker, 'unsaved' | 'waiting' | 'lastLogged'>,
  {
    online,
    showLogged,
    loops,
  }: { online: boolean; showLogged: boolean; loops: readonly Loop[] | undefined },
): SessionNoticeKind {
  if (unsaved.length > 0) return 'unsaved';
  if (waiting.length > 0 && !online) return 'waiting';
  if (!lastLogged || !showLogged) return null;
  // A whole song's session says nothing as it is logged (Unit 21): nothing appears while
  // playing, and the song's overview sums it up. Nor does free practice's (Unit 23).
  // Only a loop's has its line here.
  if (!isLoopSessionRecord(lastLogged)) return null;
  if (loops !== undefined && !loops.some((loop) => loop.id === lastLogged.loopId)) return null;
  return 'logged';
}
