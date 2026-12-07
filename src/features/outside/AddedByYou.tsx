import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { Icon } from '@/components/icons';
import { OfflineNote } from '@/components/OfflineNote';
import {
  buttonClass,
  dangerButtonClass,
  dangerPanelClass,
  focusRing,
  ghostButtonAtEdgeClass,
  quietButtonClass,
  smallHeadingClass,
} from '@/components/styles';
import { minutesLabel } from '@/features/stats/statLabels';
import type { OutsideStatsSession } from '@/features/stats/totals';
import { failureCopy } from '@/lib/errorCopy';
import {
  findItemControl,
  isItemListed,
  itemAttributes,
  itemControlAttributes,
  neighbourAfterLeaving,
} from '@/lib/itemFocus';
import { isOnline, useOnline } from '@/lib/network';
import { useFocusWhenReady, type FocusWhenReady } from '@/lib/useFocusWhenReady';
import { findAddPractice } from './outsideFocus';
import {
  entryDayLabel,
  ENTRIES_FIRST_SHOWN,
  moreEntriesCount,
  newestEntriesFirst,
} from './outsideForm';
import { useDeleteOutsidePractice } from './useOutsidePractice';

/**
 * "Added by you" (Unit 22), under the totals: the practice added by hand,
 * newest first, a few and then twenty more a press ("Show 20 more", so a year
 * of entries never becomes one long page: QA fix round 1), each with Delete
 * confirmed inline.
 * A mistake is put right by deleting and adding again; there is no edit.
 * Nothing is drawn while there are no entries.
 */
export function AddedByYou({
  entries,
  now,
  focusWhenReady,
}: {
  entries: readonly OutsideStatsSession[];
  now: Date;
  /**
   * The page's, which outlives this list and is drawn again when the entry
   * has gone from the list of every session: deleting the only practice there
   * was takes the whole Stats page to its empty state, whose "Add practice"
   * then takes focus.
   */
  focusWhenReady: FocusWhenReady;
}) {
  const [shownCount, setShownCount] = useState(ENTRIES_FIRST_SHOWN);
  // The first row the last "Show more" added, which takes focus from the press, as
  // LoopHistory's "Show all" does: the button may have gone with it (the last page).
  const [firstAdded, setFirstAdded] = useState<number | null>(null);
  const firstAddedRef = useRef<HTMLLIElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  // "Keep it" re-renders this list alone, so its hand-over is the list's own.
  const focusInList = useFocusWhenReady();
  const listId = useId();
  const headingId = useId();
  if (entries.length === 0) return null;

  const sorted = newestEntriesFirst(entries);
  const shown = sorted.slice(0, shownCount);
  const more = moreEntriesCount(shown.length, sorted.length);

  // From the list, which outlives the item: once the entry has left, the next one's Delete,
  // or "Add practice" when it was the last.
  const handOverFrom = (entryId: string) => {
    const neighbour = neighbourAfterLeaving(
      shown.map((entry) => entry.id),
      entryId,
    );
    focusWhenReady(() => {
      if (isItemListed(entryId)) return null;
      return neighbour === null ? findAddPractice() : findItemControl(neighbour, 'delete');
    });
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1" data-testid="added-by-you">
      <h3 id={headingId} className={smallHeadingClass}>
        Added by you
      </h3>
      <ul id={listId} className="flex flex-col divide-y divide-line">
        {shown.map((entry, index) => (
          <EntryRow
            key={entry.id}
            entry={entry}
            focusRef={index === firstAdded ? firstAddedRef : undefined}
            now={now}
            confirming={confirming === entry.id}
            onAsk={() => setConfirming(entry.id)}
            onKeep={() => {
              setConfirming(null);
              focusInList(() => findItemControl(entry.id, 'delete'));
            }}
            onDeletePressed={() => handOverFrom(entry.id)}
          />
        ))}
      </ul>
      <PagingButtons
        listId={listId}
        more={more}
        canShowFewer={shown.length > ENTRIES_FIRST_SHOWN}
        moreRef={moreRef}
        onMore={() => {
          setFirstAdded(shown.length);
          setShownCount(shown.length + more);
          focusInList(() => firstAddedRef.current);
        }}
        onFewer={() => {
          setFirstAdded(null);
          setShownCount(ENTRIES_FIRST_SHOWN);
          // The button leaves with the rows; "Show 20 more" stands in for it.
          focusInList(() => moreRef.current);
        }}
      />
    </section>
  );
}

/** "Show 20 more" (the next page, or what is left) and "Show fewer" (back to the first few). */
function PagingButtons({
  listId,
  more,
  canShowFewer,
  moreRef,
  onMore,
  onFewer,
}: {
  listId: string;
  /** How many "Show more" adds: 0 offers none. */
  more: number;
  canShowFewer: boolean;
  moreRef: RefObject<HTMLButtonElement | null>;
  onMore: () => void;
  onFewer: () => void;
}) {
  if (more === 0 && !canShowFewer) return null;
  return (
    <div className="flex flex-wrap gap-x-4">
      {more > 0 && (
        <button
          ref={moreRef}
          type="button"
          className={ghostButtonAtEdgeClass}
          aria-controls={listId}
          onClick={onMore}
        >
          <Icon name="chevronDown" />
          Show {more} more
        </button>
      )}
      {canShowFewer && (
        <button
          type="button"
          className={ghostButtonAtEdgeClass}
          aria-controls={listId}
          onClick={onFewer}
        >
          <Icon name="chevronUp" />
          Show fewer
        </button>
      )}
    </div>
  );
}

/** "Today · 30 min · Drumeo: paradiddles". */
function entryLine(entry: OutsideStatsSession, now: Date): string {
  const parts = [entryDayLabel(entry.practised_on, now), minutesLabel(entry.duration_seconds)];
  if (entry.note !== null) parts.push(entry.note);
  return parts.join(' · ');
}

function EntryRow({
  entry,
  focusRef,
  now,
  confirming,
  onAsk,
  onKeep,
  onDeletePressed,
}: {
  entry: OutsideStatsSession;
  /** Given to the one row that takes focus from the last "Show more". */
  focusRef: RefObject<HTMLLIElement | null> | undefined;
  now: Date;
  confirming: boolean;
  onAsk: () => void;
  onKeep: () => void;
  onDeletePressed: () => void;
}) {
  const line = entryLine(entry, now);
  return (
    <li
      {...itemAttributes(entry.id)}
      ref={focusRef}
      tabIndex={focusRef ? -1 : undefined}
      className={`flex flex-col gap-2 py-2 ${focusRing}`}
      data-testid="added-entry"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 wrap-anywhere text-ink-soft">{line}</span>
        {!confirming && (
          <button
            type="button"
            className={`${quietButtonClass} shrink-0`}
            aria-label={`Delete ${line}`}
            onClick={onAsk}
            {...itemControlAttributes(entry.id, 'delete')}
          >
            <Icon name="trash" />
            <span className="max-md:sr-only">Delete</span>
          </button>
        )}
      </div>
      {confirming && (
        <ConfirmDelete
          entry={entry}
          line={line}
          onKeep={onKeep}
          onDeletePressed={onDeletePressed}
        />
      )}
    </li>
  );
}

function ConfirmDelete({
  entry,
  line,
  onKeep,
  onDeletePressed,
}: {
  entry: OutsideStatsSession;
  line: string;
  onKeep: () => void;
  onDeletePressed: () => void;
}) {
  const remove = useDeleteOutsidePractice();
  const online = useOnline();
  // In place of the Delete that asked: the question is read out, and Tab reaches its buttons.
  const groupRef = useRef<HTMLDivElement>(null);
  useEffect(() => groupRef.current?.focus({ preventScroll: true }), []);
  return (
    <div
      ref={groupRef}
      tabIndex={-1}
      role="group"
      aria-label={`Delete ${line}`}
      className={`${dangerPanelClass} flex flex-col gap-2 focus:outline-none`}
    >
      <p className="text-ink">
        Delete this practice? Your stats go back to how they were without it.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={dangerButtonClass}
          disabled={!online}
          aria-disabled={remove.isPending || undefined}
          onClick={() => {
            if (remove.isPending || !isOnline()) return;
            remove.mutate(entry.id);
            onDeletePressed();
          }}
        >
          {remove.isPending ? 'Deleting…' : 'Delete'}
        </button>
        <button
          type="button"
          className={buttonClass}
          aria-disabled={remove.isPending || undefined}
          onClick={() => {
            if (!remove.isPending) onKeep();
          }}
        >
          Keep it
        </button>
      </div>
      {!online && (
        <OfflineNote>You're offline. Practice can be deleted once you're back online.</OfflineNote>
      )}
      {remove.isError && (
        <ErrorAlert>Couldn't delete the practice. {failureCopy(remove.error)}</ErrorAlert>
      )}
    </div>
  );
}
