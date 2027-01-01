import { useLayoutEffect, useRef, useState } from 'react';
import { LoadErrorAlert } from '@/components/LoadErrorAlert';
import { buttonClass, focusRing, inputClass, quietButtonClass } from '@/components/styles';
import { songFactsLabel, type Song } from '@/features/library/songForm';
import { searchSongs, sortSongs } from '@/features/library/songList';
import { FIRST_LISTEN_DRUM_NOTE } from '@/features/library/songMetadata';
import { useSongs } from '@/features/library/useSongs';
import { useLoops } from '@/features/loops/useLoops';
import { ratioToPercent } from '@/features/player/speed';
import { SONG_LINK_KIND_LABELS, videoSources } from '@/features/recordings/songLinks';
import { useSongLinks, useUsableLinks } from '@/features/recordings/useSongLinks';
import { waitsForNetwork } from '@/lib/network';
import { currentSongLabel, loopLabel, songLabel, type SongTarget } from './songStep';

interface Props {
  required?: { kind: SongTarget['kind']; source?: 'original' | 'drumless' };
  onPick: (target: SongTarget, label: string) => void;
  onCancel: () => void;
}

const choiceClass = `${buttonClass} min-w-0 text-left wrap-anywhere`;

export function SongStepPicker({ onPick, onCancel, required }: Props) {
  const songs = useSongs({ verify: !!required });
  const [query, setQuery] = useState('');
  const [songId, select] = useState<string | null>(null);
  const song = songs.data?.find((row) => row.id === songId);
  if (songId && !song) select(null);
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => panel.current?.focus(), [songId]);
  const matches = sortSongs(searchSongs(songs.data ?? [], query), 'practiced');
  const title = song ? 'Choose a source' : 'Choose a song';
  return (
    <section
      ref={panel}
      aria-label={title}
      tabIndex={-1}
      className={`${focusRing} min-w-0 space-y-2 rounded-lg text-sm`}
    >
      <div className="flex items-center justify-between">
        <p className="font-semibold">{title}</p>
        <button type="button" className={quietButtonClass} onClick={onCancel}>
          Cancel
        </button>
      </div>
      {song ? (
        <>
          <button type="button" className={quietButtonClass} onClick={() => select(null)}>
            Change song
          </button>
          <Sources key={song.id} song={song} onPick={onPick} required={required} />
        </>
      ) : songs.isLoadingError ? (
        <LoadErrorAlert compact onRetry={() => void songs.refetch()}>
          Couldn't load songs.
        </LoadErrorAlert>
      ) : waitsForNetwork(songs) ? (
        <p>Connect to load songs.</p>
      ) : !songs.data ? (
        <p>Loading songs…</p>
      ) : !songs.data.length ? (
        <p>Add a song in Songs to use it in a routine.</p>
      ) : (
        <>
          <input
            type="search"
            aria-label="Find a song"
            placeholder="Title or artist"
            className={`${inputClass} w-full`}
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
          <div className="flex max-h-64 flex-col gap-1 overflow-y-auto p-1">
            {matches.map((row) => (
              <button
                key={row.id}
                type="button"
                className={`${choiceClass} shrink-0`}
                onClick={() => select(row.id)}
              >
                {songLabel(row)}
              </button>
            ))}
            {!matches.length && <p>No matching songs.</p>}
          </div>
        </>
      )}
    </section>
  );
}

function Sources({ song, onPick, required }: Pick<Props, 'onPick' | 'required'> & { song: Song }) {
  const loops = useLoops(song.id, { verify: required?.kind === 'loop' });
  const links = useSongLinks(song.id, { verify: required?.kind === 'recording' });
  const videos = videoSources(useUsableLinks(links) ?? []);
  const songId = song.id;
  function accepts(target: SongTarget) {
    return (
      !required ||
      (required.kind === target.kind &&
        (target.kind !== 'recording' || !required.source || required.source === target.kindName))
    );
  }
  function pick(target: SongTarget) {
    if (!accepts(target)) return;
    const label = currentSongLabel(song, target, loops.data);
    if (label) onPick(target, label);
  }
  return (
    <>
      <p className="font-semibold wrap-anywhere">
        {songLabel(song)} · {songFactsLabel(song)}
      </p>
      <div className="flex flex-wrap gap-1">
        {accepts({ kind: 'tab', songId }) && (
          <button
            type="button"
            className={choiceClass}
            onClick={() => pick({ kind: 'tab', songId })}
          >
            Whole tab
          </button>
        )}
        {accepts({ kind: 'first', songId }) && song.drum_track_index !== null && (
          <button
            type="button"
            className={choiceClass}
            onClick={() => pick({ kind: 'first', songId })}
          >
            First listen
          </button>
        )}
        {videos.map(({ source, link }) => {
          const videoId = link.mediaId;
          if (
            !videoId ||
            !accepts({ kind: 'recording', songId, kindName: source, linkId: link.id, videoId })
          )
            return null;
          const name = SONG_LINK_KIND_LABELS[source];
          return (
            <button
              key={link.id}
              type="button"
              className={choiceClass}
              onClick={() =>
                pick({ kind: 'recording', songId, kindName: source, linkId: link.id, videoId })
              }
            >
              {name}
            </button>
          );
        })}
        {(!required || required.kind === 'loop') &&
          loops.data?.map((loop) => (
            <button
              key={loop.id}
              type="button"
              className={choiceClass}
              onClick={() => pick({ kind: 'loop', songId, loopId: loop.id })}
            >
              {loopLabel(loop)} · {ratioToPercent(loop.speed_ratio)}%
            </button>
          ))}
      </div>
      {required?.kind === 'first' && song.drum_track_index === null && (
        <p>{FIRST_LISTEN_DRUM_NOTE}</p>
      )}
      {required?.kind === 'loop' && loops.data?.length === 0 && (
        <p>This song has no saved loops.</p>
      )}
      {required?.kind === 'recording' &&
        links.data &&
        !videos.some(({ source }) => !required.source || source === required.source) && (
          <p>No matching in-app recording.</p>
        )}
      {loops.isLoadingError && (
        <LoadErrorAlert compact onRetry={() => void loops.refetch()}>
          Couldn't load loops.
        </LoadErrorAlert>
      )}
      {links.isLoadingError && (
        <LoadErrorAlert compact onRetry={() => void links.refetch()}>
          Couldn't load recordings.
        </LoadErrorAlert>
      )}
      {(waitsForNetwork(loops) || waitsForNetwork(links)) && (
        <p>Connect to load the remaining choices.</p>
      )}
      {(loops.isLoading || links.isLoading) && <p>Loading more choices…</p>}
    </>
  );
}
