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
