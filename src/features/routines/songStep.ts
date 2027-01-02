import {
  drillPath,
  FREE_PRACTICE_PATH,
  firstListenPath,
  loopPracticePath,
  songPlayPath,
  songSourcePath,
} from '@/lib/routes';
import { loopTarget, wholeSongTarget } from '@/features/practice/sessionTracker';
import type { Song } from '@/features/library/songForm';
import { barsLabel, type Loop } from '@/features/loops/loopForm';
import { SONG_LINK_KIND_LABELS, type RecordingSource } from '@/features/recordings/songLinks';
import type { RoutineStep } from './routine';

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

/** Keep the cue, but show the song and planned bars as they are on entry. */
export function currentSongLabel(
  song: Pick<Song, 'title' | 'artist'>,
  target: SongTarget,
  loops?: readonly Loop[],
): string | null {
  const title = songLabel(song);
  switch (target.kind) {
    case 'loop': {
      const loop = loops?.find((row) => row.id === target.loopId);
      return loop ? `${title} · ${loopLabel(loop)}` : null;
    }
    case 'recording':
      return `${title} · ${SONG_LINK_KIND_LABELS[target.kindName]}`;
    case 'tab':
    case 'first':
      return `${title} · ${target.kind === 'tab' ? 'Whole tab' : 'First listen'}`;
  }
}

/** The screen a step is played on. */
export function pathFor(step: Pick<RoutineStep, 'song' | 'drillKey'> | null | undefined) {
  if (step?.drillKey) return drillPath(step.drillKey);
  const target = step?.song;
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
