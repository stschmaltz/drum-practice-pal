import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { OverflowMenu } from '@/components/OverflowMenu';
import {
  buttonClass,
  quietButtonClass,
  quietPressedButtonClass,
  primaryButtonClass,
  dangerButtonClass,
  inputClass,
  smallHeadingClass,
  cardClass,
} from '@/components/styles';
import { failureCopy } from '@/lib/errorCopy';
import { isOnline, useOnline } from '@/lib/network';
import { pointerIsFine } from '@/lib/pointer';
import { randomUuid } from '@/lib/randomUuid';
import { FREE_PRACTICE_NAME_MAX_LENGTH } from '@/lib/schema';
import { matchingPractice, practiceName, type FreePractice } from './freePractices';
import { useEditPractice } from './useFreePractices';

type Panel = 'new' | 'rename' | 'delete' | 'all';
/** A label that fits can report a pixel more than its box (rounding); a hidden line is some 17 px. */
const CLIP_TOLERANCE_PX = 4;
const suggestions = [
  'Single strokes',
  'Double strokes',
  'Paradiddles',
  'Flams',
  'Grooves',
  'Fills',
  'Time',
];

interface Props {
  routines?: ReactNode;
  /** Null until the practices are known, and where there are none to offer: Routines alone. */
  list: FreePractice[] | null;
  active: FreePractice | null;
  choose: (id: string | null, naming: boolean) => void;
}

const NO_PRACTICES: FreePractice[] = [];

/** One element from the first render, so focus on Routines survives the list's arrival. */
export function PracticePicker({ list: known, active, choose, routines }: Props) {
  const list = known ?? NO_PRACTICES;
  const online = useOnline();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [editingId, setEditingId] = useState<string>();
  const [draft, setDraft] = useState('');
  const [newId, setNewId] = useState('');
  const write = useEditPractice();
  const busy = write.isPending;
  const writable = online && !busy;
  const editing = panel === 'rename' || panel === 'new';
  const duplicate = panel === 'rename' && !!matchingPractice(list, draft, active?.id);
  const { region, shown, showAllButton, showActiveName } = usePracticeRow(list, active, panel);
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (panel === 'new' || panel === 'rename')
      (pointerIsFine() ? field.current : form.current)?.focus();
    else if (panel) region.current?.querySelector<HTMLElement>('[data-expanded]')?.focus();
  }, [panel, region]);

  function open(next: Panel) {
    if (busy) return;
    write.reset();
    setEditingId(active?.id);
    setDraft(next === 'rename' ? (active?.name ?? '') : '');
    if (next === 'new') setNewId(randomUuid());
    setPanel(next);
  }

  function close() {
    setPanel(null);
    write.reset();
    trigger.current?.focus({ preventScroll: true });
  }

  function pick(id: string | null, naming = false) {
    if (busy) return;
    choose(id, naming);
    if (panel) close();
  }

  function save(raw: string) {
    if (!isOnline() || busy) return;
    const name = practiceName(raw);
    if (!name) return;
    if (panel === 'new') {
      const found = matchingPractice(list, name);
      if (found) {
        pick(found.id, true);
        return;
      }
      setDraft(name);
      write.mutate(
        { kind: 'create', id: newId, name },
        {
          onSuccess: (saved) => {
            if (saved) {
              choose(saved.id, true);
              close();
            }
          },
        },
      );
    } else if (panel === 'rename' && active && active.id === editingId && !duplicate) {
      write.mutate({ kind: 'rename', id: active.id, name }, { onSuccess: close });
    }
  }

  function removePractice() {
    if (!active || !writable || !isOnline()) return;
    write.mutate(
      { kind: 'delete', id: active.id },
      {
        onSuccess: () => {
          choose(null, false);
          close();
        },
      },
    );
  }

  if ((panel === 'rename' || panel === 'delete') && editingId !== active?.id) setPanel(null);
  return (
    <div
      ref={region}
      {...(known && { role: 'group', 'aria-label': 'Working on' })}
      className="min-w-0 text-sm"
    >
      <div className="flex flex-wrap items-center gap-1 max-sm:gap-0.5 short:gap-0.5 short:[&>button]:min-w-touch short:[&>button]:text-xs">
        {routines}
        {known && (
          <>
            <span
              className={`${smallHeadingClass} ${routines ? 'hidden tall:md:block' : 'mr-auto max-[24rem]:sr-only'}`}
            >
              Working on
            </span>
            <button
              type="button"
              className={`${active ? quietButtonClass : quietPressedButtonClass} max-sm:max-w-18 max-sm:px-0! max-sm:py-0! short:max-w-18 short:px-0! short:py-0!`}
              disabled={busy}
              aria-pressed={!active}
              onClick={() => pick(null)}
            >
              Just practising
            </button>
            {showAllButton && (
              <button
                type="button"
                className={quietButtonClass}
                disabled={busy}
                aria-expanded={panel === 'all'}
                onClick={() => (panel === 'all' ? close() : open('all'))}
              >
                All
              </button>
            )}
            <button
              type="button"
              ref={trigger}
              aria-label="New"
              className={
                online
                  ? `${buttonClass} max-sm:px-2! short:px-2!`
                  : `${quietButtonClass} flex-col gap-0! px-1! py-0! short:px-0!`
              }
              aria-disabled={!writable}
              aria-expanded={panel === 'new'}
              onClick={() => {
                if (!writable || !isOnline()) return;
                if (panel === 'new') close();
                else open('new');
              }}
            >
              New
              {!online && <span className="text-xs">Offline</span>}
            </button>
            {active && !busy && (
              <OverflowMenu
                compact
                name={active.name}
                items={[
                  {
                    id: 'rename',
                    label: 'Rename',
                    icon: 'edit',
                    disabled: !online,
                    onSelect: () => open('rename'),
                  },
                  {
                    id: 'delete',
                    label: 'Delete',
                    icon: 'trash',
                    danger: true,
                    disabled: !online,
                    onSelect: () => open('delete'),
                  },
                ]}
              />
            )}
          </>
        )}
      </div>

      {shown.length > 0 && (
        <div
          className={panel === 'all' ? 'grid grid-cols-1 gap-1' : 'flex gap-1'}
          {...(panel === 'all' ? { 'data-expanded': '', tabIndex: -1 } : {})}
        >
          {shown.map((p) => (
            <button
              type="button"
              key={p.id}
              disabled={busy}
              title={p.name}
              className={`${active?.id === p.id ? quietPressedButtonClass : quietButtonClass} min-w-0 flex-1`}
              aria-pressed={active?.id === p.id}
              onClick={() => pick(p.id)}
            >
              <span
                data-practice-label={p.id}
                className={
                  panel === 'all' ? 'wrap-anywhere' : 'line-clamp-2 wrap-anywhere leading-tight'
                }
              >
                {p.name}
              </span>
            </button>
          ))}
        </div>
      )}
      {active && showActiveName && (
        <p aria-hidden="true" className="mt-1 text-center font-medium wrap-anywhere">
          {active.name}
        </p>
      )}
      {editing && (
        <form
          ref={form}
          tabIndex={-1}
          className={`${cardClass} mt-1 space-y-2 p-3`}
          aria-label={panel === 'new' ? 'New practice' : 'Rename practice'}
          onSubmit={(e) => {
            e.preventDefault();
            save(draft);
          }}
        >
          <label className="block">
            Practice name
            <input
              ref={field}
              className={`${inputClass} mt-1 block w-full`}
              disabled={busy}
              value={draft}
              maxLength={FREE_PRACTICE_NAME_MAX_LENGTH}
              onChange={(e) => {
                setDraft(e.target.value);
                write.reset();
              }}
            />
          </label>
          {panel === 'new' && (
            <div className="flex flex-wrap gap-1">
              {suggestions.map((name) => (
                <button
                  type="button"
                  key={name}
                  className={quietButtonClass}
                  disabled={!writable}
                  onClick={() => save(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {duplicate && <ErrorAlert>That name is already in use.</ErrorAlert>}
          <div className="flex gap-2">
            <button
              type="submit"
              className={primaryButtonClass}
              disabled={!writable || !practiceName(draft) || duplicate}
            >
              Save
            </button>
            <button type="button" className={quietButtonClass} onClick={close} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {panel === 'delete' && active && (
        <div
          className={`${cardClass} p-3`}
          data-expanded=""
          tabIndex={-1}
          role="group"
          aria-label="Delete practice"
        >
          <p className="wrap-anywhere">
            Delete {active.name}? Your time will stay under Free practice.
          </p>
          <button
            type="button"
            className={dangerButtonClass}
            disabled={!writable}
            onClick={removePractice}
          >
            Delete
          </button>
          <button type="button" className={quietButtonClass} onClick={close} disabled={busy}>
            Cancel
          </button>
        </div>
      )}
      {write.failure && (
        <ErrorAlert>
          Couldn't save this change. {failureCopy(write.failure)}
          {!panel && (
            <button type="button" className={quietButtonClass} onClick={close}>
              Dismiss
            </button>
          )}
        </ErrorAlert>
      )}
    </div>
  );
}

function usePracticeRow(list: FreePractice[], active: FreePractice | null, panel: Panel | null) {
  const region = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(3);
  const [clipping, setClipping] = useState<'none' | 'active' | 'other'>('none');

  useLayoutEffect(() => {
    const box = region.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      setLimit(Math.max(2, Math.floor(box.clientWidth / 104)));
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // Keep the selected practice visible even if it falls outside the recent choices.
  const recent = list.slice(0, limit);
  if (active && !recent.some((p) => p.id === active.id)) recent[recent.length - 1] = active;
  const shown = panel === 'all' ? list : recent;

  // Count alone cannot tell whether the names can be distinguished on a touch
  // screen. Measure the rendered labels again after a rename, resize or font change.
  useLayoutEffect(() => {
    const box = region.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const labels = Array.from(box.querySelectorAll<HTMLElement>('[data-practice-label]'));
    const measure = () => {
      const clipped = labels.filter(
        (label) => label.scrollHeight > label.clientHeight + CLIP_TOLERANCE_PX,
      );
      setClipping(
        clipped.some((label) => label.dataset.practiceLabel === active?.id)
          ? 'active'
          : clipped.length
            ? 'other'
            : 'none',
      );
    };
    const observer = new ResizeObserver(measure);
    labels.forEach((label) => observer.observe(label));
    return () => observer.disconnect();
  }, [active, list, panel, limit]);

  return {
    region,
    shown,
    showAllButton:
      list.length > limit || panel === 'all' || (list.length > 0 && clipping !== 'none'),
    showActiveName: clipping === 'active' && panel !== 'all',
  };
}
