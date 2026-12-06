import { useEffect, useId, useRef, useState } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { ExpandButton } from '@/components/ExpandButton';
import { Icon } from '@/components/icons';
import { OfflineNote } from '@/components/OfflineNote';
import {
  buttonClass,
  dangerButtonClass,
  dangerPanelClass,
  quietButtonClass,
  smallHeadingClass,
} from '@/components/styles';
import { minutesLabel } from '@/features/stats/statLabels';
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
import type { OutsideStatsSession } from '@/features/stats/totals';
import { entryDayLabel, newestEntriesFirst } from './outsideForm';
import { useDeleteOutsidePractice } from './useOutsidePractice';

/** How many entries show before "Show all". */
export const ENTRIES_SHOWN = 3;

/**
 * "Added by you" (Unit 22), under the totals: the practice added by hand,
 * newest first, a few and then "Show all", each with Delete confirmed inline.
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
  const [expanded, setExpanded] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  // "Keep it" re-renders this list alone, so its hand-over is the list's own.
  const focusInList = useFocusWhenReady();
  const listId = useId();
  const headingId = useId();
  if (entries.length === 0) return null;

  const sorted = newestEntriesFirst(entries);
  const shown = expanded ? sorted : sorted.slice(0, ENTRIES_SHOWN);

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
        {shown.map((entry) => (
          <EntryRow
            key={entry.id}
            entry={entry}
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
      {sorted.length > ENTRIES_SHOWN && (
        <ExpandButton
          expanded={expanded}
          controls={listId}
          onToggle={() => setExpanded((open) => !open)}
        >
          {expanded ? 'Show fewer' : `Show all ${sorted.length} entries`}
        </ExpandButton>
      )}
    </section>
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
  now,
  confirming,
  onAsk,
  onKeep,
  onDeletePressed,
}: {
  entry: OutsideStatsSession;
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
      className="flex flex-col gap-2 py-2"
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
