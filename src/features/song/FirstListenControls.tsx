import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useFocusWhenReady } from '@/lib/useFocusWhenReady';
import { buttonClass, cardClass, ghostButtonClass, sectionHeadingClass } from '@/components/styles';
import { COUNT_IN_BARS_LABELS } from '@/features/player/countInLabels';
import { PlayPauseButton } from '@/features/player/PlayerControls';
import {
  isRunning,
  type PlayerService,
  type PlayerSnapshot,
} from '@/features/player/PlayerService';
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
  const transport = useRef<HTMLDivElement>(null);
  const focusWhenReady = useFocusWhenReady();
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
          <button
            type="button"
            className={buttonClass}
            onClick={() => {
              if (listen.accept())
                focusWhenReady(
                  () =>
                    transport.current?.querySelector<HTMLButtonElement>('button:enabled') ?? null,
                );
            }}
          >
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
          <div ref={transport} className="flex flex-wrap gap-2">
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
          <Link to={songPlayPath(songId)} replace className={buttonClass}>
            Open normal tab
          </Link>
        )}
        <Link to={songPath(songId)} replace className={ghostButtonClass}>
          Cancel
        </Link>
      </div>
    </section>
  );
}
