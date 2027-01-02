import { useState } from 'react';
import {
  DEFAULT_PLAYER_OPTIONS,
  playerOptionsFromSettings,
  type PlayerOptions,
} from '@/features/player/playerOptions';
import { useSettings } from '@/features/settings/useSettings';
import { waitsForNetwork } from '@/lib/network';

/**
 * The account's player options for a screen with no song file to wait for (the
 * metronome, and a drill from Unit 33), and whether to wait for them. They are
 * waited for only before the player first opens: opened offline on the
 * defaults, the settings read that starts on reconnect (pending, now fetching)
 * must not take a running click off the page.
 */
export function useOpeningOptions(): {
  waiting: boolean;
  /** The settings couldn't be read, so these are the defaults. */
  failed: boolean;
  options: PlayerOptions;
} {
  const settings = useSettings();
  const [opened, setOpened] = useState(false);
  const waiting = settings.isPending && !waitsForNetwork(settings) && !opened;
  if (!waiting && !opened) setOpened(true);
  return {
    waiting,
    failed: settings.isLoadingError,
    options: settings.data ? playerOptionsFromSettings(settings.data) : DEFAULT_PLAYER_OPTIONS,
  };
}
