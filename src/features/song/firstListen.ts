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
