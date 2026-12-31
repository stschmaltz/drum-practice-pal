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
  if (
    !snapshot.tracks.some((t) => t.drums && t.percussion) ||
    !snapshot.tracks.some((t) => isBacking(t) && !t.muted)
  )
    return 'unavailable';
  return snapshot.drumsOnly || snapshot.allMuted || snapshot.songVolume === 0 ? 'confirm' : 'ready';
}
