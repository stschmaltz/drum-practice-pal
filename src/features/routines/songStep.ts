import {
  FREE_PRACTICE_PATH,
  firstListenPath,
  loopPracticePath,
  songPlayPath,
  songSourcePath,
} from '@/lib/routes';
import { loopTarget, wholeSongTarget } from '@/features/practice/sessionTracker';
import type { Song } from '@/features/library/songForm';
import { barsLabel, type Loop } from '@/features/loops/loopForm';
import type { RecordingSource } from '@/features/recordings/songLinks';

/** A recording can be replaced without changing the link row's id. Keep both identities. */
export type SongTarget = { songId: string } & (
  | { kind: 'tab' | 'first' }
  | { kind: 'loop'; loopId: string }
  | { kind: 'recording'; kindName: RecordingSource; linkId: string; videoId: string }
);

export function songLabel(song: Pick<Song, 'title' | 'artist'>) {
  return song.artist ? `${song.title} · ${song.artist}` : song.title;
}

export function loopLabel(loop: Pick<Loop, 'name' | 'start_bar' | 'end_bar'>) {
  return `${loop.name} · ${barsLabel(loop.start_bar, loop.end_bar)}`;
}

export function pathFor(target: SongTarget | undefined) {
  if (!target) return FREE_PRACTICE_PATH;
  switch (target.kind) {
    case 'tab':
      return songPlayPath(target.songId);
    case 'first':
      return firstListenPath(target.songId);
    case 'loop':
      return loopPracticePath(target.songId, target.loopId);
    case 'recording':
      return songSourcePath(target.songId, target.kindName);
  }
}

export function practiceFor(song: SongTarget) {
  if (song.kind === 'loop') return loopTarget(song.loopId);
  return wholeSongTarget(song.songId, song.kind === 'recording' ? song.kindName : 'tab');
}

export function matchesRecording(
  required: Extract<SongTarget, { kind: 'recording' }>,
  source: RecordingSource,
  link: { id: string; mediaId: string | null },
) {
  return (
    source === required.kindName && link.id === required.linkId && link.mediaId === required.videoId
  );
}
