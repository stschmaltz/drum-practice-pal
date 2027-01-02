import type { PlayerSnapshot, TrackMix } from '@/features/player/PlayerService';

export type ListenGate = 'waiting' | 'unavailable' | 'confirm' | 'ready';

export function isBacking(track: TrackMix) {
  return !track.drums && track.percussion === false && track.playable === true;
}

/** The click alone cannot stand in for the band, even while the score loads. */
export function listenGate(
  snapshot: Pick<PlayerSnapshot, 'status' | 'tracks' | 'drumsOnly' | 'allMuted' | 'songVolume'>,
): ListenGate {
  if (snapshot.status === 'loading' || snapshot.status === 'error') return 'waiting';
  const hasKit = snapshot.tracks.some(
    (track) => track.drums && track.percussion && track.hasNotes && track.playable,
  );
  const hasBacking = snapshot.tracks.some((track) => isBacking(track) && !track.muted);
  if (!hasKit || !hasBacking) return 'unavailable';
  return snapshot.drumsOnly || snapshot.allMuted || snapshot.songVolume === 0 ? 'confirm' : 'ready';
}

/** What tips off a change comes before it, so a replay starts this many bars early. */
const LEAD_IN_BARS = 2;

/** The bar "Replay with drums" starts at for a change at `bar`, never before the first. */
export const replayStart = (bar: number) => Math.max(1, bar - LEAD_IN_BARS);

export function replayLeadIn(bar: number): string {
  const start = replayStart(bar);
  if (start === bar) return `Starts at bar ${start}`;
  return `Starts at bar ${start}, ${bar - start === 1 ? 'one bar' : 'two bars'} before bar ${bar}`;
}
