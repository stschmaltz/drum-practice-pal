import type { Song } from '@/features/library/songForm';
import { useStepBack } from '@/features/routines/useStepBack';
import { songPath } from '@/lib/routes';
import { BackLink } from './SongGate';

/**
 * The link above a song's or loop's title: up to the song, or on a routine's step back
 * through the routine, as Previous and the browser's own Back go.
 */
export function SongBackLink({ song }: { song: Pick<Song, 'id' | 'title'> }) {
  const step = useStepBack();
  if (!step) return <BackLink to={songPath(song.id)}>{song.title}</BackLink>;
  return (
    <BackLink
      to={step.to}
      onClick={(event) => {
        event.preventDefault();
        step.go();
      }}
    >
      {step.label}
    </BackLink>
  );
}
