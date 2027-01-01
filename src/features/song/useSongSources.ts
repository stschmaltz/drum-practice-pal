import { matchesRecording } from '@/features/routines/songStep';
import { useCallback, useEffect, useRef } from 'react';
import { selectedStep, useRoutineVisit } from '@/features/routines/visit';
import { useLocation, useSearchParams } from 'react-router';
import { useMarkSongPlayed } from '@/features/library/songPlayed';
import {
  chooseSource,
  SONG_LINK_KIND_LABELS,
  videoSources,
  type PlaySource,
  isRecordingSource,
  type SourceChoice,
} from '@/features/recordings/songLinks';
import { useSongLinks, useUsableLinks } from '@/features/recordings/useSongLinks';
import { useOnline } from '@/lib/network';
import { SOURCE_PARAM } from '@/lib/routes';
import { linkedLoopFormOf } from './linkedLoopForm';
import { useGaveUpWaiting } from './useGaveUpWaiting';

const TAB_OPTION: { value: PlaySource; label: string } = { value: 'tab', label: 'Tab' };

/**
 * Which of the song's sources the play screen is on, from `?source=` and the
 * song's links (`chooseSource` has the rules), and the switch between them.
 * The source lives in the URL, replaced at each change, so Back leaves the
 * screen and never steps through the sources. Not offered on a visit that
 * came for the loop form (`?new=1`, `?edit=`): that visit ends with the form.
 *
 * Opening a recording counts as playing the song (`last_played_at`), once per
 * source per visit to a song, and only when its video can show.
 */
export function useSongSources(songId: string, firstListen = false) {
  const { state } = useLocation();
  const target = selectedStep(useRoutineVisit()?.visit ?? null)?.song;
  const required = target?.kind === 'recording' ? target : null;
  const [params, setParams] = useSearchParams();
  const links = useSongLinks(songId, { verify: !!required });
  const usable = useUsableLinks(links);
  const tabOnly = firstListen || linkedLoopFormOf(params) !== null;
  const requested = params.get(SOURCE_PARAM);
  // The read that would say whether the song has the recording is waited for, but not for
  // ever: on a connection that hangs the screen would say "Loading the recording…" over a
  // tab that needs no network. Once the wait is over the read counts as not coming, which
  // is the tab with the request dropped from the URL, so the answer, if it comes after
  // all, offers the recording in the switch and never takes the tab from someone playing it.
  // The wait is this song's: the screen can stay mounted from one song to the next (both
  // rows on the device), and the last song's wait, long over, must not be the next one's.
  const gaveUpWaiting = useGaveUpWaiting(
    !tabOnly && isRecordingSource(requested) ? `${songId}:${requested}` : null,
  );

  const found: SourceChoice = tabOnly
    ? { state: 'tab', dropRequest: false }
    : chooseSource(
        requested,
        {
          data: usable,
          fetching: links.fetchStatus === 'fetching' && !gaveUpWaiting,
          fetchedAfterMount: links.isFetchedAfterMount,
        },
        // The player answers this page and no other (Unit 19).
        window.location.origin,
      );
  // A saved row can point at a different video after an edit. A mixed step
  // must never fall through to that video or to the tab underneath it.
  const missing =
    required &&
    !(
      (!links.isFetching || links.isFetchedAfterMount) &&
      found.state === 'recording' &&
      matchesRecording(required, found.video.source, found.video.link)
    );
  const choice: SourceChoice = missing ? { state: 'waiting', source: required.kindName } : found;
  const videos = tabOnly || required ? [] : videoSources(usable ?? [], window.location.origin);
  const shown = sourceShown(choice);

  const setSource = useCallback(
    (source: PlaySource) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (source === 'tab') next.delete(SOURCE_PARAM);
          else next.set(SOURCE_PARAM, source);
          return next;
        },
        { replace: true, state },
      ),
    [setParams, state],
  );

  // The URL named a recording the song doesn't have (settled on a read made since the page
  // opened): it is the tab, and the URL says so, so a link saved later can't switch the
  // source under someone already playing the tab.
  const dropRequest = choice.state === 'tab' && choice.dropRequest;
  useEffect(() => {
    if (dropRequest) setSource('tab');
  }, [dropRequest, setSource]);

  useMarkedPlayed(songId, choice, shown);

  return {
    choice,
    missing: !!missing && (links.fetchStatus !== 'fetching' || gaveUpWaiting),
    shown,
    choose: setSource,
    /** Tab and each video the song has; a switch is drawn only when there is a choice. */
    options: [
      TAB_OPTION,
      ...videos.map((video): { value: PlaySource; label: string } => ({
        value: video.source,
        label: SONG_LINK_KIND_LABELS[video.source],
      })),
    ],
  };
}

/** The source the switch shows as chosen: a recording still waited for counts as chosen. */
function sourceShown(choice: SourceChoice): PlaySource {
  if (choice.state === 'recording') return choice.video.source;
  return choice.state === 'waiting' ? choice.source : 'tab';
}

/**
 * Records that the song was played along to (`markPlayed`) each time a
 * recording is opened: once per opening of a source, not at each render, and
 * not while offline, when no video is opened (one that had loaded stays on
 * show, and is still the opening already recorded).
 */
function useMarkedPlayed(songId: string, choice: SourceChoice, shown: PlaySource) {
  const online = useOnline();
  const markPlayed = useMarkSongPlayed();
  // Kept across StrictMode's second run of the effect, so one opening is one write. It names
  // the song as well as the source: the screen can stay mounted from one song to the next,
  // and the same source of another song is another opening.
  const marked = useRef<string | null>(null);
  const playing = choice.state === 'recording' && online ? choice.video.source : null;
  useEffect(() => {
    if (playing === null) {
      // Back on the tab: opening the recording again is another opening.
      if (shown === 'tab') marked.current = null;
      return;
    }
    const opening = `${songId}:${playing}`;
    if (marked.current === opening) return;
    marked.current = opening;
    markPlayed(songId);
  }, [playing, shown, songId, markPlayed]);
}
