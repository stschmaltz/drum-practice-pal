import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Icon } from '@/components/icons';
import { LoadErrorAlert } from '@/components/LoadErrorAlert';
import { PageHeader } from '@/components/PageHeader';
import { EmptyState, LoadingLine } from '@/components/StatusMessages';
import { buttonClass, inputClass, labelClass, linkClass } from '@/components/styles';
import { ListBar } from '@/features/lists/ListBar';
import { ListEditor } from '@/features/lists/ListEditor';
import { findListButton } from '@/features/lists/listFocus';
import { useLists } from '@/features/lists/useLists';
import { songMastery, type Mastery } from '@/features/loops/mastery';
import { usePracticeLoops } from '@/features/loops/useLoops';
import { useHasSavedRoutines } from '@/features/routines/useHasSavedRoutines';
import { StreakBadge } from '@/features/stats/StreakBadge';
import { failureCopy } from '@/lib/errorCopy';
import { findItemControl, isItemListed, neighbourAfterLeaving } from '@/lib/itemFocus';
import { waitsForNetwork } from '@/lib/network';
import { FREE_PRACTICE_PATH } from '@/lib/routes';
import { useFocusWhenReady, type FocusWhenReady } from '@/lib/useFocusWhenReady';
import type { LibrarySong } from './songForm';
import {
  hasBeenPlayed,
  isLibrarySort,
  searchSongs,
  songSections,
  type LibrarySort,
} from './songList';
import { SongListItem } from './SongListItem';
import { UploadPanel } from './UploadPanel';
import { findUploadPicker } from './uploadPicker';
import { useSongs } from './useSongs';

const SORT_LABELS: Record<LibrarySort, string> = {
  practiced: 'Recently practised',
  artist: 'Artist',
  title: 'Title',
  added: 'Recently added',
};

/** Used when the URL names no sort; picking it drops the param. */
const DEFAULT_SORT: LibrarySort = 'practiced';

/**
 * `/`, Songs (Unit 16; the library until then): every song with how much of
 * it is mastered, searched and sorted, plus the upload. The header carries
 * the practice streak.
 */
export function LibraryPage() {
  const songs = useSongs();
  // Every loop, for each song's mastery ring.
  const loops = usePracticeLoops();
  const mastery = loops.data ? songMastery(loops.data) : null;
  // The upload is a button, and the list takes a dropped file, unless the library is known
  // to be empty: only then the big drop box. While the songs load it is the button too, so
  // a library with songs in it draws the same before and after the read, and nothing moves
  // under a pointer on its way to the upload.
  const knownEmpty = songs.data?.length === 0;
  const hasRoutines = useHasSavedRoutines();
  // Here, not in the list: deleting the last song takes the list away, and its
  // focus hand-over with it. The page re-renders when a song leaves the cache.
  const focusAfterDelete = useFocusWhenReady();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <PageHeader title="Songs" />
        <StreakBadge />
      </div>
      {/* Only with something to start: to a new user it is a door to an empty room, above the
          upload they came for. Free practice has the way to a first routine. */}
      {hasRoutines && (
        <Link
          to={FREE_PRACTICE_PATH}
          state={{ openRoutines: true }}
          className={`${buttonClass} justify-start! gap-3! py-3! text-left`}
        >
          <Icon name="calendar" className="size-6 text-brand" />
          <span className="flex-1">
            <span className="block font-bold">Routines</span>
            <span className="block text-sm font-normal text-ink-soft">
              Start a session or resume one
            </span>
          </span>
          <Icon name="chevronDown" className="size-5 -rotate-90" />
        </Link>
      )}
      <UploadPanel compact={!knownEmpty}>
        {waitsForNetwork(songs) ? (
          <EmptyState icon="offline">
            You're offline, and your library hasn't been opened on this device yet. It shows once
            you're back online.
          </EmptyState>
        ) : songs.isPending ? (
          <LoadingLine>Loading your songs…</LoadingLine>
        ) : songs.isLoadingError ? (
          <LoadErrorAlert onRetry={() => void songs.refetch()}>
            Couldn't load your songs. {failureCopy(songs.error)}
          </LoadErrorAlert>
        ) : (
          <SongList songs={songs.data} mastery={mastery} focusAfterDelete={focusAfterDelete} />
        )}
      </UploadPanel>
    </div>
  );
}

/** Search, sort and the list on show live in the URL, so coming back from a song keeps them. */
function useLibraryView() {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const sortParam = params.get('sort');
  const sort: LibrarySort = isLibrarySort(sortParam) ? sortParam : DEFAULT_SORT;

  const set = (key: 'q' | 'sort' | 'list', value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  return {
    query,
    sort,
    listId: params.get('list'),
    setList: (listId: string | null) => set('list', listId ?? ''),
    /** A list just saved: all of it, whatever was being searched for before. */
    showWholeList: (listId: string) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set('list', listId);
          next.delete('q');
          return next;
        },
        { replace: true },
      ),
    setQuery: (value: string) => set('q', value),
    setSort: (value: LibrarySort) => set('sort', value === DEFAULT_SORT ? '' : value),
  };
}

/**
 * Songs with their edit form open, each as it was when the form opened. The
 * list finds and files them by that, so an optimistic rename that no longer
 * matches the search doesn't unmount the form (and lose its draft or error)
 * before the save settles, and one that belongs under another artist doesn't
 * move it away; the song takes its new place once the form closes.
 */
function useSongsInEdit(songs: readonly LibrarySong[]) {
  const [held, setHeld] = useState<ReadonlyMap<string, LibrarySong>>(new Map());
  // The same map for a handler that runs before the next render.
  const heldNow = useRef(held);
  // As last drawn, for the focus hand-over: a song just let go is still in its old place.
  const heldShown = useRef(held);
  useEffect(() => {
    heldShown.current = held;
  }, [held]);
  const songsNow = useRef(songs);
  useEffect(() => {
    songsNow.current = songs;
  }, [songs]);

  const onEditingChange = useCallback((songId: string, editing: boolean) => {
    if (heldNow.current.has(songId) === editing) return;
    const next = new Map(heldNow.current);
    const song = songsNow.current.find(({ id }) => id === songId);
    if (!editing) next.delete(songId);
    else if (song) next.set(songId, song);
    heldNow.current = next;
    setHeld(next);
  }, []);
  const isHeld = useCallback((songId: string) => heldShown.current.has(songId), []);
  return { held, isHeld, onEditingChange };
}

function EmptyLibrary() {
  return (
    <EmptyState
      icon="library"
      // A way to sound before any upload (Unit 23): quiet, never the only door.
      action={
        <Link to={FREE_PRACTICE_PATH} className={linkClass}>
          Or start with free practice
        </Link>
      }
    >
      No songs yet. Upload a Guitar Pro file to start your library.
    </EmptyState>
  );
}

/** A song with no loops: no entry in the mastery map. */
const NO_LOOPS: Mastery = { finished: 0, total: 0 };

function SongList({
  songs,
  mastery,
  focusAfterDelete,
}: {
  songs: LibrarySong[];
  /** Null while the loops are read. */
  mastery: Map<string, Mastery> | null;
  focusAfterDelete: FocusWhenReady;
}) {
  const { query, sort, listId, setQuery, setSort, setList, showWholeList } = useLibraryView();
  const lists = useLists();
  // An id from the URL: one that names no list (deleted, or never was) is the whole library.
  const chosen = lists.data?.find((list) => list.id === listId) ?? null;
  const awaitsList = listId !== null && lists.isPending && !waitsForNetwork(lists);
  // The list being named and ticked, in place of the songs; its id null for a new one.
  const [editor, setEditor] = useState<{ listId: string | null } | null>(null);
  const searchId = useId();
  const sortId = useId();
  const { held, isHeld, onEditingChange } = useSongsInEdit(songs);
  const current = new Map(songs.map((song) => [song.id, song]));
  const inChosen = chosen && new Set(chosen.songIds);
  const chosenCount = songs.filter((song) => inChosen?.has(song.id)).length;
  const filed = songs
    .filter((song) => !inChosen || inChosen.has(song.id) || held.has(song.id))
    .map((song) => held.get(song.id) ?? song);
  const sections = songSections(
    searchSongs(filed, query, new Set(held.keys())),
    sort,
    (song) => hasBeenPlayed(song) || (mastery?.get(song.id)?.total ?? 0) > 0,
  );
  const shown = sections.flatMap((section) => section.songs);
  const searchRef = useRef<HTMLInputElement>(null);
  // The list's own: a Cancel re-renders the list (its editing ids), not the page.
  const focusWhenReady = useFocusWhenReady();

  // Closing the edit form brings back the song's Edit, wherever its new name files it,
  // unless a saved rename no longer matches the search: the song leaves the list once the
  // form has closed, so focus goes to the next song's Edit, or to the search that hid it.
  const followEditClosed = (songId: string) => {
    const nextId = neighbourAfterLeaving(
      shown.map((song) => song.id),
      songId,
    );
    focusWhenReady(() => {
      // Not in its new place yet, and being moved there would take focus off it.
      if (isHeld(songId)) return null;
      const own = findItemControl(songId, 'edit');
      if (own) return own;
      if (isItemListed(songId)) return null;
      return (nextId === null ? null : findItemControl(nextId, 'edit')) ?? searchRef.current;
    });
  };

  // A deleted song takes its buttons with it: focus goes to the next song's Delete
  // (the one before, for the last), once the song has left the list; with none
  // left on show, to the search, or to the upload when the library is empty.
  const followDelete = (songId: string) => {
    const nextId = neighbourAfterLeaving(
      shown.map((song) => song.id),
      songId,
    );
    focusAfterDelete(() => {
      if (isItemListed(songId)) return null;
      if (nextId !== null) return findItemControl(nextId, 'delete');
      return searchRef.current ?? findUploadPicker();
    });
  };

  // A list deleted on another device takes its editor with it.
  const editorOpen =
    editor !== null &&
    (editor.listId === null || (lists.data ?? []).some((list) => list.id === editor.listId));
  if (editorOpen) {
    return (
      <ListEditor
        listId={editor.listId}
        lists={lists.data ?? []}
        songs={songs}
        onSaved={(savedId) => {
          setEditor(null);
          showWholeList(savedId);
          focusWhenReady(() => findListButton(savedId));
        }}
        onCancel={() => {
          setEditor(null);
          focusWhenReady(() => findListButton(editor.listId ?? 'new'));
        }}
      />
    );
  }

  // No songs: nothing to search or sort. The lists outlive them, to be renamed or deleted.
  const noSongs = songs.length === 0;
  if (noSongs && !lists.data?.length) return <EmptyLibrary />;

  return (
    <section aria-labelledby="songs-heading" className="flex flex-col gap-4">
      <ListBar
        headingId="songs-heading"
        lists={lists.data ?? []}
        chosen={chosen}
        songCount={chosen ? chosenCount : songs.length}
        onChoose={setList}
        onNew={() => setEditor({ listId: null })}
        onEdit={(id) => setEditor({ listId: id })}
        focusWhenReady={focusWhenReady}
      />
      {lists.isLoadingError && (
        <LoadErrorAlert onRetry={() => void lists.refetch()}>
          Couldn't load your lists. {failureCopy(lists.error)}
        </LoadErrorAlert>
      )}
      {!noSongs && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex flex-1 flex-col gap-1">
            <label htmlFor={searchId} className={labelClass}>
              Search title or artist
            </label>
            <input
              ref={searchRef}
              id={searchId}
              type="search"
              className={inputClass}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={sortId} className={labelClass}>
              Sort by
            </label>
            <select
              id={sortId}
              className={inputClass}
              value={sort}
              onChange={(event) => {
                if (isLibrarySort(event.target.value)) setSort(event.target.value);
              }}
            >
              {Object.entries(SORT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {noSongs ? (
        <EmptyLibrary />
      ) : awaitsList ? (
        <LoadingLine>Loading the list…</LoadingLine>
      ) : chosen && chosenCount === 0 && shown.length === 0 ? (
        <p className="text-ink-muted">
          No songs in this list yet. Choose More, then Edit list, to add some.
        </p>
      ) : shown.length === 0 ? (
        // Not the query itself: it comes from the URL.
        <p className="text-ink-muted">
          {chosen ? 'No songs in this list match your search.' : 'No songs match your search.'}
        </p>
      ) : (
        // One list, its headings items of it, rather than a list a section: a row that
        // changes section (another order, a search, a song started) then stays the same
        // element, and an edit form open in it keeps what was typed.
        <ul className="divide-y divide-line border-y border-line">
          {sections.flatMap((section) => [
            section.heading !== null && (
              <SectionHeading key={section.key} count={section.songs.length}>
                {section.heading}
              </SectionHeading>
            ),
            ...section.songs.map((song) => (
              <SongListItem
                key={song.id}
                song={current.get(song.id) ?? song}
                mastery={mastery ? (mastery.get(song.id) ?? NO_LOOPS) : null}
                showArtist={!section.isArtist}
                lists={lists.data}
                onEditingChange={onEditingChange}
                onEditClosed={followEditClosed}
                onDeletePressed={followDelete}
              />
            )),
          ])}
        </ul>
      )}
    </section>
  );
}

function SectionHeading({ count, children }: { count: number; children: string }) {
  return (
    <li className="pt-8 pb-2 first:pt-4">
      <h3 className="font-bold wrap-anywhere text-ink">
        {children}
        {count > 1 && <span className="text-ink-muted"> ({count})</span>}
      </h3>
    </li>
  );
}
