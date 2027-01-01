import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { OfflineNote } from '@/components/OfflineNote';
import { buttonClass, primaryButtonClass } from '@/components/styles';
import { failureCopy } from '@/lib/errorCopy';
import { isOnline, useOnline } from '@/lib/network';
import { isTicked, tickChanges, withTicks, type NamedList, type Ticks } from './listForm';
import { useSaveSongLists } from './useLists';

/** Which lists one song is in, in the song's own row. */
export function SongListsForm({
  songId,
  title,
  lists,
  onDone,
}: {
  songId: string;
  title: string;
  lists: readonly NamedList[];
  onDone: () => void;
}) {
  const save = useSaveSongLists();
  const online = useOnline();
  const [ticks, setTicks] = useState<Ticks>(new Map());
  // Lists a failed save may have changed all the same (`tickChanges`).
  const [unsure, setUnsure] = useState<ReadonlySet<string>>(new Set());
  const savedIn = new Set(lists.filter((l) => l.songIds.includes(songId)).map((l) => l.id));
  const saving = save.isPending;
  // In place of the button that opened it.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.focus({ preventScroll: true });
    // Its Save too: a row at the foot of a phone's window opens behind the tab bar. jsdom has none.
    formRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (saving || !isOnline()) return;
    // A list deleted on another device meanwhile is off the form, and its tick with it.
    const known = new Map([...ticks].filter(([id]) => lists.some((list) => list.id === id)));
    const { add, remove } = tickChanges(savedIn, known, unsure);
    if (add.length + remove.length === 0) onDone();
    else {
      save.mutate(
        { songId, add, remove },
        {
          onSuccess: onDone,
          onError: () => setUnsure((before) => new Set([...before, ...add, ...remove])),
        },
      );
    }
  };

  return (
    <form
      ref={formRef}
      tabIndex={-1}
      aria-label={`Lists with ${title}`}
      className="flex scroll-mt-4 scroll-mb-[calc(4.5rem+env(safe-area-inset-bottom))] flex-col gap-2 focus:outline-none md:scroll-mb-4"
      onSubmit={onSubmit}
    >
      <p className="font-semibold wrap-anywhere">{title}</p>
      <ul>
        {lists.map((list) => (
          <li key={list.id}>
            <label className="flex min-h-touch cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-brand"
                checked={isTicked(savedIn, ticks, list.id)}
                aria-disabled={saving || undefined}
                onChange={(event) => {
                  if (saving) return;
                  const { checked } = event.target;
                  setTicks((current) => withTicks(current, [list.id], checked));
                  save.reset();
                }}
              />
              <span className="wrap-anywhere">{list.name}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={primaryButtonClass} disabled={saving || !online}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className={buttonClass} disabled={saving} onClick={onDone}>
          Cancel
        </button>
      </div>
      {!online && (
        <OfflineNote>You're offline. Lists can be changed once you're back online.</OfflineNote>
      )}
      {save.isError && (
        <ErrorAlert>Couldn't save the song's lists. {failureCopy(save.error)}</ErrorAlert>
      )}
    </form>
  );
}
