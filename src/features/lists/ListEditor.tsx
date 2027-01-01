import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { OfflineNote } from '@/components/OfflineNote';
import {
  buttonClass,
  inputClass,
  labelClass,
  primaryButtonClass,
  sectionHeadingClass,
} from '@/components/styles';
import type { LibrarySong } from '@/features/library/songForm';
import { searchSongs, songSections } from '@/features/library/songList';
import { failureCopy } from '@/lib/errorCopy';
import { isOnline, useOnline } from '@/lib/network';
import { pointerIsFine } from '@/lib/pointer';
import { randomUuid } from '@/lib/randomUuid';
import {
  isTicked,
  listNameProblem,
  songCountLabel,
  suggestedNames,
  tickChanges,
  withTicks,
  type NamedList,
  type Ticks,
} from './listForm';
import { useSaveList } from './useLists';

const NO_SONGS: ReadonlySet<string> = new Set();
const NO_TICKS: Ticks = new Map();

/**
 * Names a list and ticks its songs, over the whole library by artist, in place
 * of the songs. `listId` null makes a new one. It keeps only what the user
 * changed (the name once touched, the ticks that differ), so a list another
 * device changed meanwhile shows, and keeps, those changes too.
 */
export function ListEditor({
  listId,
  lists,
  songs,
  onSaved,
  onCancel,
}: {
  listId: string | null;
  lists: readonly NamedList[];
  songs: readonly LibrarySong[];
  onSaved: (listId: string) => void;
  onCancel: () => void;
}) {
  const save = useSaveList();
  const online = useOnline();
  // A new list's id, the same at every press of Save (`saveList`).
  const [newId] = useState(() => randomUuid());
  const id = listId ?? newId;
  // A new list found here had its row saved by a press that then failed: the next one finishes it.
  const saved = lists.find((list) => list.id === id);
  const savedSongs = saved ? new Set(saved.songIds) : NO_SONGS;
  const [typedName, setTypedName] = useState<string | null>(null);
  const [ticks, setTicks] = useState<Ticks>(NO_TICKS);
  // What a failed save may have changed all the same (`tickChanges`), the name among it.
  const [unsure, setUnsure] = useState<{ name: boolean; songs: ReadonlySet<string> }>({
    name: false,
    songs: NO_SONGS,
  });
  const [query, setQuery] = useState('');
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const name = typedName ?? saved?.name ?? '';
  const others = lists.filter((list) => list.id !== id);
  const saving = save.isPending;
  const tickedCount = songs.filter((song) => isTicked(savedSongs, ticks, song.id)).length;

  const headingId = useId();
  const nameId = useId();
  const nameErrorId = useId();
  const searchId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  // In place of the button that opened it. The name only where that brings up no keyboard.
  const formRef = useRef<HTMLFormElement>(null);
  const startsWithName = useRef(listId === null && pointerIsFine());
  useEffect(() => {
    if (startsWithName.current) nameRef.current?.focus();
    else formRef.current?.focus();
  }, []);

  // Every input is locked while a save is out: success closes the form, and would take a
  // later change with it.
  const changeName = (value: string) => {
    if (saving) return;
    setTypedName(value);
    setNameProblem(null);
    save.reset();
  };
  const tick = (ids: readonly string[], on: boolean) => {
    if (saving) return;
    setTicks((current) => withTicks(current, ids, on));
    save.reset();
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (saving || !isOnline()) return;
    const problem = listNameProblem(name, others);
    setNameProblem(problem);
    if (problem) {
      nameRef.current?.focus();
      return;
    }
    const trimmed = name.trim();
    const changes = {
      // A deleted song's tick goes with it.
      ...tickChanges(
        savedSongs,
        new Map([...ticks].filter(([song]) => songs.some((s) => s.id === song))),
        unsure.songs,
      ),
      name: trimmed === saved?.name && !unsure.name ? null : trimmed,
    };
    if (saved && changes.name === null && changes.add.length + changes.remove.length === 0) {
      onSaved(id);
      return;
    }
    save.mutate(
      { id, isNew: listId === null && !saved, ...changes },
      {
        onSuccess: () => onSaved(id),
        onError: () =>
          setUnsure((before) => ({
            name: before.name || changes.name !== null,
            songs: new Set([...before.songs, ...changes.add, ...changes.remove]),
          })),
      },
    );
  };

  /** Enter puts a phone's keyboard away; only Save saves, so no list is made before its songs are ticked. */
  const enterLeavesField = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    event.currentTarget.blur();
  };

  const sections = songSections(searchSongs(songs, query), 'artist', () => false);

  return (
    <form
      ref={formRef}
      tabIndex={-1}
      aria-labelledby={headingId}
      className="flex flex-col gap-4 focus:outline-none"
      onSubmit={onSubmit}
      noValidate
    >
      <h2 id={headingId} className={`${sectionHeadingClass} wrap-anywhere`}>
        {listId === null ? 'New list' : `Edit ${saved?.name ?? 'list'}`}
      </h2>
      <div className="flex flex-col gap-1">
        <label htmlFor={nameId} className={labelClass}>
          Name
        </label>
        <input
          ref={nameRef}
          id={nameId}
          className={inputClass}
          value={name}
          readOnly={saving}
          enterKeyHint="done"
          aria-invalid={nameProblem ? true : undefined}
          aria-describedby={nameProblem ? nameErrorId : undefined}
          onChange={(event) => changeName(event.target.value)}
          onKeyDown={enterLeavesField}
        />
        {nameProblem && (
          <span id={nameErrorId} role="alert" className="text-sm text-danger">
            {nameProblem}
          </span>
        )}
      </div>
      {listId === null && suggestedNames(others).length > 0 && (
        <div role="group" aria-label="Suggested names" className="flex flex-wrap gap-2">
          {suggestedNames(others).map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className={buttonClass}
              disabled={saving}
              onClick={() => changeName(suggestion)}
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor={searchId} className={labelClass}>
          Find songs to tick
        </label>
        <input
          id={searchId}
          type="search"
          className={inputClass}
          value={query}
          enterKeyHint="done"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={enterLeavesField}
        />
      </div>
      {sections.length === 0 && <p className="text-ink-muted">No songs match your search.</p>}
      {sections.map((section) => (
        <ArtistSongs
          key={section.key}
          artist={section.heading ?? ''}
          songs={section.songs}
          ticked={(songId) => isTicked(savedSongs, ticks, songId)}
          locked={saving}
          onTick={tick}
        />
      ))}
      {/* Stays in reach however long the library: over a phone's tab bar, at the window's foot from md. */}
      <div className="sticky bottom-[calc(3.5rem+1px+env(safe-area-inset-bottom))] z-10 -mx-4 flex flex-col gap-2 border-t border-line bg-canvas px-4 py-3 md:bottom-0 md:mx-0 md:px-0">
        {!online && (
          <OfflineNote>You're offline. The list can be saved once you're back online.</OfflineNote>
        )}
        {save.isError && <ErrorAlert>Couldn't save the list. {failureCopy(save.error)}</ErrorAlert>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className={primaryButtonClass} disabled={saving || !online}>
            {saving ? 'Saving…' : 'Save list'}
          </button>
          <button type="button" className={buttonClass} disabled={saving} onClick={onCancel}>
            Cancel
          </button>
          <span className="ml-auto text-sm text-ink-muted" data-testid="ticked-count">
            {songCountLabel(tickedCount)}
          </span>
        </div>
      </div>
    </form>
  );
}

const tickClass = 'size-5 shrink-0 scroll-my-40 accent-brand';

function ArtistSongs({
  artist,
  songs,
  ticked,
  locked,
  onTick,
}: {
  artist: string;
  songs: readonly LibrarySong[];
  ticked: (songId: string) => boolean;
  locked: boolean;
  onTick: (songIds: readonly string[], on: boolean) => void;
}) {
  const headingId = useId();
  const count = songs.filter((song) => ticked(song.id)).length;
  const all = count === songs.length;
  return (
    <div role="group" aria-labelledby={headingId}>
      <div className="border-b border-line pb-1">
        {songs.length > 1 ? (
          <label className="flex min-h-touch cursor-pointer items-center gap-3 font-bold">
            <input
              // Some but not all: a state of the element, with no attribute for it.
              ref={(box) => {
                if (box) box.indeterminate = count > 0 && !all;
              }}
              type="checkbox"
              className={tickClass}
              checked={all}
              aria-disabled={locked || undefined}
              // Only the songs on show: with a search, never ones that can't be seen.
              onChange={() =>
                onTick(
                  songs.map((song) => song.id),
                  !all,
                )
              }
            />
            <span id={headingId} className="wrap-anywhere">
              {artist} <span className="font-normal text-ink-muted">(all {songs.length})</span>
            </span>
          </label>
        ) : (
          <p id={headingId} className="flex min-h-touch items-center font-bold wrap-anywhere">
            {artist}
          </p>
        )}
      </div>
      <ul className="divide-y divide-line">
        {songs.map((song) => (
          <li key={song.id}>
            <label className="flex min-h-touch cursor-pointer items-center gap-3 py-1">
              <input
                type="checkbox"
                className={tickClass}
                checked={ticked(song.id)}
                aria-disabled={locked || undefined}
                onChange={(event) => onTick([song.id], event.target.checked)}
              />
              <span className="wrap-anywhere">{song.title}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
