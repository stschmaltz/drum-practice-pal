import type { Song } from '@/features/library/songForm';
import { StepBackLink } from '@/features/routines/StepBackLink';
import { useStepBack } from '@/features/routines/useStepBack';
import { songPath } from '@/lib/routes';
import { BackLink } from './SongGate';

/** The link above a song's or loop's title: up to the song, or the routine's own way back. */
export function SongBackLink({ song }: { song: Pick<Song, 'id' | 'title'> }) {
  const step = useStepBack();
  if (step) return <StepBackLink step={step} />;
  return <BackLink to={songPath(song.id)}>{song.title}</BackLink>;
}
