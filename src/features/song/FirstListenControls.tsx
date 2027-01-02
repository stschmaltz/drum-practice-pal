import { useRef, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { useFocusWhenReady } from '@/lib/useFocusWhenReady';
import { buttonClass, cardClass, ghostButtonClass, sectionHeadingClass } from '@/components/styles';
import { COUNT_IN_BARS_LABELS } from '@/features/player/countInLabels';
import { PlayPauseButton } from '@/features/player/PlayerControls';
import {
  isRunning,
  type PlayerService,
  type PlayerSnapshot,
} from '@/features/player/PlayerService';
import { usePlannedSong } from '@/features/routines/visit';
import { songPath, songPlayPath } from '@/lib/routes';
import { listenGate } from './firstListen';
import { PlayerStatusLine } from './playerScreen';
import type { useFirstListen } from './useFirstListen';

export function FirstListenControls({
  songId,
  player,
  snapshot,
  listen,
  children,
}: {
  songId: string;
  player: PlayerService | null;
  snapshot: PlayerSnapshot;
  listen: ReturnType<typeof useFirstListen>;
  children: ReactNode;
}) {
  const gate = listenGate(snapshot);
  // The same step of a routine goes on in the normal tab.
  const { state } = useLocation();
  const planned = !!usePlannedSong();
  const transport = useRef<HTMLDivElement>(null);
  const focusWhenReady = useFocusWhenReady();

  function acceptTemporaryMix() {
    if (!listen.accept()) return;
    focusWhenReady(
      () => transport.current?.querySelector<HTMLButtonElement>('button:enabled') ?? null,
    );
  }

  return (
    <section aria-label="First listen" className={`${cardClass} flex flex-col gap-4 p-4 md:p-6`}>
      <div>
        <h2 className={sectionHeadingClass}>First listen</h2>
        <p className="text-sm text-ink-muted">
          Tab · Count-in {COUNT_IN_BARS_LABELS[snapshot.countInBars]}
        </p>
      </div>
      {gate === 'waiting' && <PlayerStatusLine snapshot={snapshot} />}
      {gate === 'unavailable' && (
        <p>First listen needs a drum part and an audible backing track.</p>
      )}
      {gate === 'confirm' && (
        <div className="space-y-3">
          <p>
            Your current mix silences the band. Use a temporary mix to hear the backing without the
            drums?
          </p>
          <button type="button" className={buttonClass} onClick={acceptTemporaryMix}>
            Use temporary mix
          </button>
        </div>
      )}
      {gate !== 'unavailable' && (
        <>
          {children}
          {gate === 'ready' && (
            <p className="text-ink-soft" aria-live="polite">
              {snapshot.status === 'countingIn'
                ? 'Counting in…'
                : 'Drums out. Listen for a change, then reveal the part when you’re ready.'}
            </p>
          )}
          {/* In a short window Play waits at the window's foot, so reaching it never scrolls
              a routine's cue and clock away. Below 768 px the foot is above the tab bar. */}
          <div
            ref={transport}
            className="flex flex-wrap gap-2 short:sticky short:bottom-0 short:-mx-4 short:bg-surface short:px-4 short:py-2 short:max-md:bottom-[calc(3.5rem+1px+env(safe-area-inset-bottom))] short:md:-mx-6 short:md:px-6"
          >
            <PlayPauseButton
              player={player}
              snapshot={snapshot}
              gate={(_, s) => listenGate(s) === 'ready' || isRunning(s.status)}
              onToggle={listen.toggle}
            />
            <button
              type="button"
              className={buttonClass}
              disabled={gate !== 'ready'}
              onClick={listen.reveal}
            >
              Reveal
            </button>
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {gate !== 'ready' && (
          <Link to={songPlayPath(songId)} state={state} replace className={buttonClass}>
            Open normal tab
          </Link>
        )}
        {/* A routine's step has its own ways on, and this one would leave the routine. */}
        {!planned && (
          <Link to={songPath(songId)} replace className={ghostButtonClass}>
            Cancel
          </Link>
        )}
      </div>
    </section>
  );
}
