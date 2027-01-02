import { useRef, type CSSProperties, type ReactNode, type Ref } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { Icon } from '@/components/icons';
import {
  buttonClass,
  dangerCardClass,
  ghostButtonClass,
  inlineIconClass,
  quietButtonClass,
} from '@/components/styles';
import type { Loop } from '@/features/loops/loopForm';
import { CountInCounter } from '@/features/player/CountInCounter';
import { PLAYER_ERROR_MESSAGES } from '@/features/player/playerMessages';
import type { PlayerSnapshot } from '@/features/player/PlayerService';
import { ratioToPercent } from '@/features/player/speed';
import { durationLabel } from '@/features/practice/sessions';
import { isLoopSessionRecord } from '@/features/practice/sessionTracker';
import type { PracticeTracker } from '@/features/practice/usePracticeTracker';
import { useOnline } from '@/lib/network';
import { sessionNoticeKind } from './sessionNotice';
import { useHeightOf } from './useHeightOf';

/*
 * The parts every screen that plays a song shares: the whole song (SongPage)
 * and a loop's practice screen (LoopPracticePage).
 */

/**
 * Opens the shortcut overlay, which `?` also does. From 768 px only: a tablet
 * or laptop is where a keyboard is likely, and the phone's row has no room.
 */
export function ShortcutsButton({
  onOpen,
  compact = false,
}: {
  onOpen: () => void;
  /**
   * In a header band beside Play (the practice screen): quiet, the icon alone
   * below 1024 px, and gone in a short window, a phone on its side.
   */
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      className={
        compact
          ? `max-md:hidden short:hidden ${quietButtonClass} whitespace-nowrap`
          : `max-md:hidden ${ghostButtonClass} whitespace-nowrap`
      }
      aria-haspopup="dialog"
      onClick={onOpen}
    >
      <Icon name="keyboard" />
      {compact ? <span className="max-lg:sr-only">Shortcuts</span> : 'Shortcuts'}
    </button>
  );
}

function scoreHeightClass(fitsScore: boolean, scrollsInside: boolean): string {
  if (!fitsScore) return 'md:h-[60dvh]';
  return scrollsInside ? 'max-h-[45dvh] md:max-h-[60dvh]' : 'md:max-h-[60dvh]';
}

/** The scrolling box alphaTab renders the score into, with the count-in counter over it. */
export function ScoreBox({
  scrollRef,
  scoreRef,
  snapshot,
  hidden,
  concealed = false,
  fitsScore = false,
  scrollsInside = false,
  readOnly = false,
  tappable = false,
}: {
  scrollRef: Ref<HTMLDivElement>;
  scoreRef: Ref<HTMLDivElement>;
  snapshot: PlayerSnapshot;
  hidden: boolean;
  concealed?: boolean;
  /**
   * From 768 px the box is as tall as what is drawn, up to its usual height:
   * a loop's few bars, not a fixed 60% of the window of blank paper under them.
   */
  fitsScore?: boolean;
  /**
   * With `fitsScore`, below 768 px too: a score in page layout there (a drill,
   * Unit 33) scrolls inside its box, or the bar being played would leave the
   * window with nothing to bring it back. Leave it out for one line of music.
   */
  scrollsInside?: boolean;
  /**
   * The score is only read, under something else that plays (a recording,
   * Unit 14): the paused player's bar and beat cursor aren't drawn, since
   * they would stand still and read as a playhead, and a bar doesn't look
   * tappable (`score-read-only` in index.css). A drawing change only: the
   * player keeps its bar, and the cursor is back where it was without it.
   */
  readOnly?: boolean;
  /**
   * Under `readOnly`, a tap on a bar still does something (it moves a
   * lined-up video there, Unit 19), so bars keep the pointer cursor. The
   * player's own cursor stays hidden.
   */
  tappable?: boolean;
}) {
  return (
    // The counter covers the score box without scrolling with what's inside it.
    <div className="relative">
      <CountInCounter snapshot={snapshot} />
      {/* Both layouts scroll inside this box, so the cursor's auto-scroll is one code path. */}
      <div
        ref={scrollRef}
        data-testid="score-viewport"
        // Hidden, not unmounted: alphaTab keeps its elements until the player is disposed.
        hidden={hidden}
        // Keep a measured viewport for alphaTab while practising by ear.
        inert={concealed || undefined}
        aria-hidden={concealed || undefined}
        style={concealed ? { visibility: 'hidden', height: '11rem' } : undefined}
        // jam-score: the cursor, highlight and tap styles in index.css. The bottom scroll
        // margin keeps the box clear of the loop sheet's header (and on a phone the
        // fixed tab bar under it) when playback scrolls it into view (useJamMode sets the
        // top one from the sticky bar's height).
        // Below 768 px the score is one line of music scrolling sideways, so the box is as tall
        // as that line (alphaTab sizes it) rather than a fixed height of blank paper under it.
        // At least as tall as the count-in number drawn over it.
        className={`jam-score ${readOnly ? 'score-read-only ' : ''}${tappable ? 'score-tappable ' : ''}relative min-h-44 scroll-mb-[calc(7.5rem+env(safe-area-inset-bottom))] overflow-auto rounded-card shadow-card ${scoreHeightClass(fitsScore, scrollsInside)} ${scrollsInside ? 'flex flex-col ' : ''}md:scroll-mb-[calc(4rem+env(safe-area-inset-bottom))]`}
      >
        {/* An exercise is often one line, lower than the count-in number needs: in the middle of
            the paper, by margins, which give way (and hide nothing) when it is taller. */}
        <div ref={scoreRef} className={scrollsInside ? 'my-auto' : undefined} />
      </div>
    </div>
  );
}

/**
 * What became of the last practice session: logged, kept on the device until
 * the connection is back, or refused with a way to send it again. On the page,
 * not in the loop panel, which is a closed sheet while practising; on the Tab
 * page under the score, so its coming never moves the score (13.30).
 *
 * `underScore` (the Tab page) keeps it readable there: see `UnderScore`.
 */
export function SessionNotice({
  tracker,
  loops,
  showLogged = true,
  underScore = false,
}: {
  tracker: PracticeTracker;
  loops: readonly Loop[] | undefined;
  /** False on the practice screen, where a pause shows nothing: the song's overview sums up. */
  showLogged?: boolean;
  underScore?: boolean;
}) {
  const line = useSessionNoticeLine({ tracker, loops, showLogged });
  if (line === null || !underScore) return line;
  return <UnderScore>{line}</UnderScore>;
}

/**
 * A line under the score that stays readable there. The loop sheet's header
 * is fixed over the foot of the window, and a score box that ends just above
 * it (a tablet in portrait, a phone at the top of the page) left the line
 * behind that header (20 batch 3 QA, issue 1). So it sticks above the header
 * (`--under`: the header's height, and on a phone the tab bar's under it),
 * rising over the score's lower edge as far as that takes.
 *
 * A sticky box can't leave its wrapper, so the wrapper starts `--rise` up the
 * score, a negative margin filled by a spacer of the same length: in the
 * page's flow the line is still the one under the score, and its coming moves
 * nothing. The rise is the line's own height as drawn, the gap above it and
 * `--under`: enough for all of the line to clear the header for as long as
 * the score's end is in the window, however many lines a long loop name or
 * the reader's text size makes it (Copilot review on #49: a fixed 4rem let a
 * line taller than that run behind the header). With the score's end below
 * the window it is below the window too, like anything under the score.
 *
 * Rendered only while there is something to say, so it measures the line it
 * mounts with. Nothing of the wrapper is drawn or takes a press but the line:
 * taps on the bars under its spacer go to the score.
 */
function UnderScore({ children }: { children: ReactNode }) {
  const lineRef = useRef<HTMLDivElement>(null);
  const height = useHeightOf(lineRef);
  return (
    <div
      className="pointer-events-none [--under:calc(6.75rem+env(safe-area-inset-bottom))] md:[--under:calc(3.25rem+env(safe-area-inset-bottom))]"
      style={
        {
          '--rise': `calc(${height}px + 0.75rem + var(--under))`,
          marginTop: 'calc(var(--rise) * -1)',
        } as CSSProperties
      }
    >
      <div style={{ height: 'var(--rise)' }} aria-hidden="true" />
      <div
        ref={lineRef}
        className="pointer-events-auto sticky bottom-(--under) w-fit max-w-full rounded-control bg-canvas px-2 py-1"
        data-testid="session-notice-under-score"
      >
        {children}
      </div>
    </div>
  );
}

/** The notice's line itself; null when there is nothing to say. */
function useSessionNoticeLine({
  tracker,
  loops,
  showLogged,
}: {
  tracker: PracticeTracker;
  loops: readonly Loop[] | undefined;
  showLogged: boolean;
}) {
  const { lastLogged, unsaved, retryUnsaved } = tracker;
  const online = useOnline();
  const kind = sessionNoticeKind(tracker, { online, showLogged, loops });
  if (kind === 'unsaved') {
    return (
      <div
        role="alert"
        className={`${dangerCardClass} flex flex-wrap items-center gap-x-4 gap-y-2 py-1 pr-1 pl-3`}
      >
        <p className="flex flex-1 items-start gap-2 text-sm text-danger">
          <Icon name="alert" className="mt-0.5 size-4" />
          {unsaved.length === 1
            ? "Couldn't save your last practice session."
            : `Couldn't save your last ${unsaved.length} practice sessions.`}
        </p>
        <button type="button" className={buttonClass} onClick={retryUnsaved}>
          Try again
        </button>
      </div>
    );
  }
  if (kind === 'waiting') {
    return (
      <p
        role="status"
        className="flex items-start gap-2 text-sm text-ink-muted"
        data-testid="session-waiting"
      >
        <Icon name="offline" className="mt-0.5 size-4 text-warning" />
        Practice saved on this device. It's logged when you're back online.
      </p>
    );
  }
  if (kind !== 'logged' || !lastLogged || !isLoopSessionRecord(lastLogged)) return null;
  const loopName = loops?.find((loop) => loop.id === lastLogged.loopId)?.name;
  return (
    <p role="status" className="text-sm text-ink-muted" data-testid="session-logged">
      <Icon name="check" className={`${inlineIconClass} size-4 text-success`} />
      Practice logged: {durationLabel(lastLogged.durationSeconds)}
      {loopName !== undefined && <> of {loopName}</>} at {ratioToPercent(lastLogged.speedRatio)}%.
    </p>
  );
}

/** The player's error as fixed copy, otherwise where playback is. */
export function PlayerStatusLine({ snapshot }: { snapshot: PlayerSnapshot }) {
  if (snapshot.status === 'error' && snapshot.error) {
    return <ErrorAlert>{PLAYER_ERROR_MESSAGES[snapshot.error]}</ErrorAlert>;
  }
  return (
    <p className="text-sm text-ink-muted" aria-live="polite" data-testid="player-status">
      {playerStatusText(snapshot)}
    </p>
  );
}

/**
 * The same words inline, for a line that says more (the practice screen's
 * meta line). A failure isn't said here: the screen shows `PlayerStatusLine`'s
 * alert for it.
 */
export function PlayerStatusText({
  snapshot,
  after,
  oneBar = false,
}: {
  snapshot: PlayerSnapshot;
  /** What stands before it on its line, with a dot between the two while it says anything. */
  after?: string;
  /** There is only one bar (a drill's): which one is playing says nothing. */
  oneBar?: boolean;
}) {
  const text = playerStatusText(snapshot, oneBar);
  return (
    <>
      {after}
      {after && text && ' · '}
      <span aria-live="polite" data-testid="player-status">
        {text}
      </span>
    </>
  );
}

function playerStatusText(snapshot: PlayerSnapshot, oneBar = false): string {
  if (snapshot.status === 'error') return "Can't play";
  if (snapshot.status === 'loading') return 'Loading the score and sounds…';
  const where = oneBar ? [] : [`Bar ${snapshot.barNumber ?? 1} of ${snapshot.barCount ?? '?'}`];
  return [...where, ...(snapshot.status === 'countingIn' ? ['Counting in…'] : [])].join(' · ');
}

/** A bar that sticks at the top of the window, full-bleed over the page gutter. */
export const fullBleedBarClass =
  'z-10 -mx-4 border-b border-line bg-canvas px-4 md:-mx-gutter md:px-gutter';
