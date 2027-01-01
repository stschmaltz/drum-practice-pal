import { useLocation, useNavigate } from 'react-router';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/icons';
import { LoadingLine } from '@/components/StatusMessages';
import { warningNoteClass } from '@/components/styles';
import { DEFAULT_PLAYER_OPTIONS, playerOptionsFromSettings } from '@/features/player/playerOptions';
import { useSettings } from '@/features/settings/useSettings';
import { useSignedInUser } from '@/lib/auth';
import { waitsForNetwork } from '@/lib/network';
import { stackGapClass } from './freeLayout';
import { MetronomePanel } from './MetronomePanel';

/**
 * /practice: free practice (Unit 23), practice with no song. A zone: each
 * kind of practice is a panel of its own in this folder, and the page is
 * where they sit. The metronome is the first, and so far the only one.
 *
 * Like a song's player screens it waits for the user's settings before the
 * player opens (the metronome's volume and sounds are read once, as the
 * player is made), gives way to the defaults when they can't be read, and
 * never takes a running click off the page once it has opened.
 *
 * With no backing, the page is one window (`fillsWindow`, which has the app's shell give it the
 * window's height): the panel puts the tempo and Play at its foot, in reach
 * at arm's length, and what is left over goes to the beat display at the top.
 * So nothing scrolls in the windows phones really give it (measured down to
 * 360 x 640 and 390 x 664, a browser with its bars on show), and the app's
 * offline banner takes its room from the top without moving a control. The
 * heading is drawn only in a `tall` window; the nav says where this is.
 */
export function FreePracticePage() {
  const user = useSignedInUser();
  return <AccountPractice key={user.id} />;
}

function reviewTarget(state: unknown) {
  if (!state || typeof state !== 'object' || !('reviewPractice' in state)) return;
  if (typeof state.reviewPractice !== 'string') return;
  const setup = 'reviewSetup' in state ? state.reviewSetup : undefined;
  return { id: state.reviewPractice, setup: typeof setup === 'string' ? setup : undefined };
}

function AccountPractice() {
  const settings = useSettings();
  const { state } = useLocation() as { state: unknown };
  const openRoutines =
    !!state && typeof state === 'object' && 'openRoutines' in state && state.openRoutines === true;
  const [reviewPractice] = useState(() => reviewTarget(state));
  // The browser keeps navigation state through a reload and Back. Left there, the
  // reviewed exercise would be chosen again over the one practised since.
  const navigate = useNavigate();
  useEffect(() => {
    if (reviewPractice) void navigate('.', { replace: true, state: null });
  }, [reviewPractice, navigate]);
  // Settings are waited for only before the player first opens. Opened offline on the
  // defaults, the settings read that starts on reconnect (pending, now fetching) must
  // not take the click off the page (checklist: a wait that comes back after the start).
  const [opened, setOpened] = useState(false);
  const waiting = settings.isPending && !waitsForNetwork(settings) && !opened;
  if (!waiting && !opened) setOpened(true);

  return (
    <div
      className={`flex w-full flex-1 flex-col md:mx-auto md:max-w-xl md:has-[[data-routine-workspace]]:max-w-5xl xl:has-[[data-routine-run]]:max-w-5xl short:max-w-none ${stackGapClass}`}
    >
      {waiting ? (
        <>
          <h1 className="sr-only text-2xl font-bold tracking-tight tall:not-sr-only md:text-3xl">
            {openRoutines ? 'Routines' : 'Free practice'}
          </h1>
          <LoadingLine>{openRoutines ? 'Loading routines…' : 'Loading the metronome…'}</LoadingLine>
        </>
      ) : (
        <>
          {settings.isLoadingError && (
            <p className={warningNoteClass}>
              <Icon name="alert" className="mt-0.5 size-4" />
              Couldn't load your settings, so the metronome is using the defaults.
            </p>
          )}
          <MetronomePanel
            openRoutines={openRoutines}
            reviewPractice={reviewPractice}
            initialOptions={
              settings.data ? playerOptionsFromSettings(settings.data) : DEFAULT_PLAYER_OPTIONS
            }
          />
        </>
      )}
    </div>
  );
}
