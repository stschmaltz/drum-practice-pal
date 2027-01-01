import { useEffect, useRef, useState } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { Icon } from '@/components/icons';
import { OfflineNote } from '@/components/OfflineNote';
import { OverflowMenu } from '@/components/OverflowMenu';
import {
  buttonClass,
  dangerButtonClass,
  dangerPanelClass,
  ghostButtonClass,
  segmentOffClass,
  sectionHeadingClass,
  segmentOnClass,
} from '@/components/styles';
import { failureCopy } from '@/lib/errorCopy';
import { isOnline, useOnline } from '@/lib/network';
import { useFocusWhenReady, type FocusWhenReady } from '@/lib/useFocusWhenReady';
import { songCountLabel, type NamedList } from './listForm';
import { findListButton, listButtonAttributes } from './listFocus';
import { useDeleteList } from './useLists';

/**
 * What is on show over the songs, and the user's lists: All, then each list,
 * one tap to show only its songs. Changing the one on show is in its "More"
 * menu, as a song's own actions are, so a phone keeps its height for the songs.
 * With no lists it is the heading and "New list".
 */
export function ListBar({
  headingId,
  lists,
  chosen,
  songCount,
  onChoose,
  onNew,
  onEdit,
  focusWhenReady,
}: {
  headingId: string;
  lists: readonly NamedList[];
  /** The list on show; null for the whole library. */
  chosen: NamedList | null;
  /** How many songs the chosen list, or the library, has. */
  songCount: number;
  onChoose: (listId: string | null) => void;
  onNew: () => void;
  onEdit: (listId: string) => void;
  focusWhenReady: FocusWhenReady;
}) {
  const online = useOnline();
  // "Keep it" draws only this bar again, not the page whose hand-over `focusWhenReady` is.
  const focusHere = useFocusWhenReady();
  // The id asked about, so choosing another list while the question is up drops it.
  const [deleting, setDeleting] = useState<string | null>(null);
  const asking = chosen !== null && deleting === chosen.id;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-touch items-center justify-between gap-2">
        <h2 id={headingId} className={`${sectionHeadingClass} min-w-0 wrap-anywhere`}>
          {chosen ? chosen.name : 'Your songs'}{' '}
          <span className="text-ink-muted">({songCount})</span>
        </h2>
        {chosen && (
          <OverflowMenu
            key={chosen.id}
            name={`the list ${chosen.name}`}
            buttonAttributes={listButtonAttributes('more')}
            items={[
              {
                id: 'edit',
                label: 'Edit list',
                icon: 'edit',
                disabled: !online,
                onSelect: () => {
                  if (isOnline()) onEdit(chosen.id);
                },
              },
              {
                id: 'delete',
                label: 'Delete list',
                icon: 'trash',
                danger: true,
                disabled: !online,
                onSelect: () => {
                  if (isOnline()) setDeleting(chosen.id);
                },
              },
            ]}
          />
        )}
      </div>
      <div role="group" aria-label="Lists" className="flex flex-wrap items-center gap-1">
        {lists.length > 0 && (
          <ListButton list="all" on={chosen === null} onPress={() => onChoose(null)}>
            All
          </ListButton>
        )}
        {lists.map((list) => (
          <ListButton
            key={list.id}
            list={list.id}
            on={chosen?.id === list.id}
            onPress={() => onChoose(list.id)}
          >
            {list.name}
          </ListButton>
        ))}
        <button
          type="button"
          className={`${ghostButtonClass} ${lists.length === 0 ? '-ml-4' : ''}`}
          disabled={!online}
          onClick={() => {
            if (isOnline()) onNew();
          }}
          {...listButtonAttributes('new')}
        >
          <Icon name="plus" />
          New list
        </button>
      </div>
      {asking && (
        <ConfirmDeleteList
          key={chosen.id}
          list={chosen}
          songCount={songCount}
          onKeep={() => {
            setDeleting(null);
            focusHere(() => findListButton('more'));
          }}
          onDeleted={() => {
            onChoose(null);
            focusWhenReady(() =>
              findListButton(chosen.id) ? null : (findListButton('all') ?? findListButton('new')),
            );
          }}
        />
      )}
      {!online && (
        <OfflineNote>You're offline. Lists can be changed once you're back online.</OfflineNote>
      )}
    </div>
  );
}

function ListButton({
  list,
  on,
  onPress,
  children,
}: {
  list: string;
  on: boolean;
  onPress: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={children}
      className={`${on ? segmentOnClass : segmentOffClass} min-w-touch max-w-full`}
      onClick={onPress}
      {...listButtonAttributes(list)}
    >
      <span className="truncate">{children}</span>
    </button>
  );
}

function ConfirmDeleteList({
  list,
  songCount,
  onKeep,
  onDeleted,
}: {
  list: NamedList;
  songCount: number;
  onKeep: () => void;
  onDeleted: () => void;
}) {
  const remove = useDeleteList();
  const online = useOnline();
  // The question is read out, and Tab reaches its buttons.
  const groupRef = useRef<HTMLDivElement>(null);
  useEffect(() => groupRef.current?.focus({ preventScroll: true }), []);

  return (
    <div
      ref={groupRef}
      tabIndex={-1}
      role="group"
      aria-label={`Delete the list ${list.name}`}
      className={`${dangerPanelClass} flex flex-col gap-2 focus:outline-none`}
    >
      <p className="wrap-anywhere text-ink">
        Delete the list “{list.name}”?
        {songCount > 0 &&
          ` Its ${songCountLabel(songCount)} ${songCount === 1 ? 'stays' : 'stay'} in your library.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={dangerButtonClass}
          disabled={remove.isPending || !online}
          onClick={() => {
            if (isOnline()) remove.mutate(list.id, { onSuccess: onDeleted });
          }}
        >
          {remove.isPending ? 'Deleting…' : 'Delete list'}
        </button>
        <button type="button" className={buttonClass} disabled={remove.isPending} onClick={onKeep}>
          Keep it
        </button>
      </div>
      {remove.isError && (
        <ErrorAlert>Couldn't delete the list. {failureCopy(remove.error)}</ErrorAlert>
      )}
    </div>
  );
}
