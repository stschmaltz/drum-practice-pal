import { useState } from 'react';
import { Icon } from '@/components/icons';
import { LoadingLine } from '@/components/StatusMessages';
import { DEFAULT_PLAYER_OPTIONS, playerOptionsFromSettings } from '@/features/player/playerOptions';
import { useSettings } from '@/features/settings/useSettings';
import { waitsForNetwork } from '@/lib/network';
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
 * On a phone the page is as tall as the window, so the panel can put Play
 * and the tempo at its foot, in reach at arm's length, and nothing scrolls.
 */
export function FreePracticePage() {
  const settings = useSettings();
  // Settings are waited for only before the player first opens. Opened offline on the
  // defaults, the settings read that starts on reconnect (pending, now fetching) must
  // not take the click off the page (checklist: a wait that comes back after the start).
  const [opened, setOpened] = useState(false);
  const waiting = settings.isPending && !waitsForNetwork(settings) && !opened;
  if (!waiting && !opened) setOpened(true);

  return (
    <div className="flex flex-col gap-4 max-md:min-h-[calc(100dvh-6rem-env(safe-area-inset-bottom))] md:mx-auto md:max-w-xl md:gap-6 short:max-w-none short:gap-2">
      {/* In a short window (a phone on its side) the heading is left to screen readers: the nav says where this is. */}
      <h1 className="text-2xl font-bold tracking-tight md:text-3xl short:sr-only">Free practice</h1>
      {waiting ? (
        <LoadingLine>Loading the metronome…</LoadingLine>
      ) : (
        <>
          {settings.isLoadingError && (
            <p className="flex items-start gap-2 text-sm text-warning">
              <Icon name="alert" className="mt-0.5 size-4" />
              Couldn't load your settings, so the metronome is using the defaults.
            </p>
          )}
          <MetronomePanel
            initialOptions={
              settings.data ? playerOptionsFromSettings(settings.data) : DEFAULT_PLAYER_OPTIONS
            }
          />
        </>
      )}
    </div>
  );
}
