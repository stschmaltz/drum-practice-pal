import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Icon } from '@/components/icons';
import { OverflowMenu } from '@/components/OverflowMenu';
import {
  buttonClass,
  cardClass,
  dangerButtonClass,
  dangerPanelClass,
  focusRing,
  inputClass,
  primaryButtonClass,
  quietButtonClass,
  sectionHeadingClass,
} from '@/components/styles';
import type { AnySession } from '@/features/practice/songSessions';
import { useToday } from '@/features/stats/useToday';
import { playedLine, type Played } from './routineDays';
import { planSummary, routineHints, stepUnavailable, type SavedRoutine } from './savedRoutine';
import { stepTempo } from './stepTempo';

/** A run left part way through, and the step it was left at. */
export interface Unfinished {
  plan: SavedRoutine;
  index: number;
}

interface Props {
  plans: readonly SavedRoutine[];
  played: ReadonlyMap<string, Played>;
  /** What the steps' tempos are read from. */
  sessions: readonly AnySession[];
  /** The routine played last, in a card over the others. Null until one has been played. */
  first: SavedRoutine | null;
  /** Offered in that card, whichever routine it is of. */
  unfinished: Unfinished | null;
  onResume: (plan: SavedRoutine, index: number) => void;
  writable: boolean;
  hasDraft: boolean;
  canStart: (plan: SavedRoutine, index: number) => boolean;
  onStart: (plan: SavedRoutine, index: number) => void;
  onEdit: (plan: SavedRoutine) => void;
  onDuplicate: (plan: SavedRoutine) => void;
  deletion: {
    // A refetch between asking and confirming must not change the revision we delete.
    plan: SavedRoutine | null;
    cancelRef: RefObject<HTMLButtonElement | null>;
    request: (plan: SavedRoutine) => void;
    cancel: (planId: string) => void;
    remove: (plan: SavedRoutine) => void;
  };
}

export function SavedRoutineList(props: Props) {
  const { plans, first, deletion, hasDraft, writable } = props;
  const now = useToday();
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  // Keep Cancel reachable if the plan is renamed remotely during confirmation.
  const visible = plans.filter(
    (plan) =>
      plan.id === deletion.plan?.id ||
      plan.name.toLowerCase().includes(query) ||
      plan.steps.some(
        (step) =>
          step.label.toLowerCase().includes(query) || step.cue.toLowerCase().includes(query),
      ),
  );
  const top = visible.find((plan) => plan.id === first?.id);
  const others = visible.filter((plan) => plan !== top);
  const revealMatch = (plan: SavedRoutine) =>
    visible.length === 1 && !plan.name.toLowerCase().includes(query);
  // Disambiguate against the full collection, even if the user has narrowed the list.
  const hints = routineHints(plans);
  return (
    <section aria-label="Saved routines" tabIndex={-1} className={`${focusRing} min-w-0 space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={sectionHeadingClass}>
          Saved routines{' '}
          <span className="ml-1 text-sm font-medium text-ink-muted">
            {query ? visible.length + ' of ' + plans.length : plans.length}
          </span>
        </h2>
        {(plans.length >= 6 || search) && (
          <input
            type="search"
            aria-label="Search routines"
            placeholder="Find a routine or exercise"
            autoComplete="off"
            className={`${inputClass} w-full sm:w-72`}
            disabled={!!deletion.plan}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
        )}
      </div>
      {!writable ? (
        <p className="text-sm text-ink-soft">
          Connect to save or edit routines. Cached routines can still play.
        </p>
      ) : hasDraft ? (
        <p className="text-sm text-ink-soft">
          Finish or cancel your draft before making changes to saved routines.
        </p>
      ) : null}
      {visible.length === 0 && (
        <p role="status" className="text-ink-soft">
          No routines match your search.
        </p>
      )}
      {top && (
        <div className={`${cardClass} p-3 sm:p-4`}>
          <SavedRoutineItem
            {...props}
            plan={top}
            now={now}
            hint={hints.get(top.id)}
            revealMatch={revealMatch(top)}
            playAgain
          />
        </div>
      )}
      {others.length > 0 && (
        <ul className={`${cardClass} divide-y divide-line px-3 sm:px-4`}>
          {others.map((plan) => (
            <li key={plan.id} className="py-1 sm:py-2">
              <SavedRoutineItem
                {...props}
                plan={plan}
                now={now}
                hint={hints.get(plan.id)}
                revealMatch={revealMatch(plan)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SavedRoutineItem({
  plan,
  now,
  hint,
  revealMatch,
  playAgain = false,
  played,
  sessions,
  unfinished,
  onResume,
  writable,
  hasDraft,
  canStart,
  onStart,
  onEdit,
  onDuplicate,
  deletion,
}: Props & {
  plan: SavedRoutine;
  now: Date;
  hint?: string;
  revealMatch: boolean;
  /** The one played last: a card with its own buttons, where the others are rows. */
  playAgain?: boolean;
}) {
  // With a single exercise match, put the matching instruction and Start in reach.
  // The drummer can still close the outline or keep a manually opened one.
  const [choice, setChoice] = useState<{ revealMatch: boolean; open: boolean } | null>(null);
  const expanded = choice?.revealMatch === revealMatch ? choice.open : revealMatch;
  const description = hint ? `routine-detail-${plan.id}` : undefined;
  const unavailable = plan.steps.filter(stepUnavailable).length;
  const summary = `routine-summary-${plan.id}`;
  const name = `routine-name-${plan.id}`;
  const days = played.get(plan.id);
  const daysId = days && `routine-days-${plan.id}`;
  const disabledAt = (index: number) => !!deletion.plan || !canStart(plan, index);
  const disabled = !writable || hasDraft || !!deletion.plan;
  const deleting = deletion.plan?.id === plan.id ? deletion.plan : null;
  return (
    <>
      <div
        data-plan={plan.id}
        tabIndex={-1}
        className={`${focusRing} grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-x-3`}
      >
        <div className="min-w-0 max-sm:col-span-full">
          {playAgain ? (
            <h3 id={name} className="text-lg font-semibold wrap-anywhere">
              {plan.name}
            </h3>
          ) : (
            <button
              type="button"
              aria-describedby={[summary, daysId, description].filter(Boolean).join(' ')}
              disabled={disabledAt(0)}
              className={`${focusRing} group flex min-h-touch w-full min-w-0 items-center gap-3 rounded-control text-left font-semibold wrap-anywhere hover:text-brand disabled:opacity-50`}
              onClick={() => onStart(plan, 0)}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-brand group-hover:bg-brand group-hover:text-on-brand">
                <Icon name="play" className="size-6" />
              </span>
              {plan.name}
            </button>
          )}
          {days && (
            <p
              id={daysId}
              className={`text-sm text-ink-soft tabular-nums ${playAgain ? '' : 'ml-12'}`}
            >
              {playedLine(days, now)}
            </p>
          )}
        </div>
        <button
          type="button"
          className={`${quietButtonClass} min-w-0 justify-self-start px-1! tabular-nums ${playAgain ? 'max-sm:-ml-1' : 'max-sm:ml-11'}`}
          aria-label={`Steps in ${plan.name}`}
          aria-expanded={expanded}
          aria-describedby={description}
          onClick={() => setChoice({ revealMatch, open: !expanded })}
        >
          <span id={summary} className="text-left text-balance">
            {planSummary(plan.steps)}
            {unavailable > 0 && <span className="text-ink-soft"> · {unavailable} unavailable</span>}
          </span>
          <Icon name={expanded ? 'chevronUp' : 'chevronDown'} className="size-4" />
        </button>
        <OverflowMenu
          name={plan.name}
          buttonAttributes={description ? { 'aria-describedby': description } : undefined}
          items={[
            { id: 'edit', label: 'Edit', icon: 'edit', disabled, onSelect: () => onEdit(plan) },
            {
              id: 'duplicate',
              label: 'Duplicate',
              icon: 'plus',
              disabled,
              onSelect: () => onDuplicate(plan),
            },
            {
              id: 'delete',
              label: 'Delete',
              icon: 'trash',
              disabled,
              danger: true,
              onSelect: () => deletion.request(plan),
            },
          ]}
        />
      </div>
      {hint && (
        <p id={description} className="pb-2 text-sm wrap-anywhere">
          {hint}
        </p>
      )}
      {playAgain && (
        <PlayAgain
          plan={plan}
          describedBy={[name, description].filter(Boolean).join(' ')}
          unfinished={unfinished}
          disabledAt={(from, index) => !!deletion.plan || !canStart(from, index)}
          onStart={onStart}
          onResume={onResume}
        />
      )}
      {expanded && (
        <Outline
          {...{ plan, hint, sessions, disabledAt, onStart }}
          className={playAgain ? 'mt-3' : 'mb-2'}
        />
      )}
      {deleting && (
        <div
          role="group"
          aria-label="Confirm deletion"
          className={`${dangerPanelClass} space-y-2 text-sm wrap-anywhere ${playAgain ? 'mt-3' : ''}`}
        >
          <p>
            Delete {deleting.name}? {days && 'The days it was played go with it. '}Your music and
            practice history stay.
          </p>
          {hint && <p>{hint}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={dangerButtonClass}
              disabled={!writable}
              onClick={() => deletion.remove(deleting)}
            >
              Delete routine
            </button>
            <button
              type="button"
              ref={deletion.cancelRef}
              // It takes focus, which brings it, and Delete beside it, over a phone's tab bar.
              className={`${buttonClass} max-md:scroll-mb-[calc(6rem+env(safe-area-inset-bottom))]`}
              onClick={() => deletion.cancel(plan.id)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * The card's own buttons. One of them is the main one: Resume, where this is the routine
 * that was left part way, and Play again otherwise, which takes in one left at its last
 * step: most likely it was finished there. Another routine left part way is a
 * line under them, so the card is still the one place to go on from.
 */
function PlayAgain({
  plan,
  describedBy,
  unfinished,
  disabledAt,
  onStart,
  onResume,
}: {
  plan: SavedRoutine;
  describedBy: string;
  unfinished: Unfinished | null;
  disabledAt: (plan: SavedRoutine, index: number) => boolean;
} & Pick<Props, 'onStart' | 'onResume'>) {
  const own = unfinished?.plan.id === plan.id;
  const goesOn = own && unfinished.index < plan.steps.length - 1;
  const leftAt = unfinished && (
    <>
      Step {unfinished.index + 1} of {unfinished.plan.steps.length} ·{' '}
      {unfinished.plan.steps[unfinished.index]?.label}
    </>
  );
  const resume = unfinished && (
    <button
      type="button"
      className={goesOn ? primaryButtonClass : buttonClass}
      aria-describedby={own ? describedBy : 'routine-left'}
      disabled={disabledAt(unfinished.plan, unfinished.index)}
      onClick={() => onResume(unfinished.plan, unfinished.index)}
    >
      Resume
    </button>
  );
  return (
    <div className={`mt-2 text-sm ${own ? '' : 'sm:flex sm:items-center sm:gap-4'}`}>
      {own && <p className="mb-2 text-ink-soft wrap-anywhere">{leftAt}</p>}
      <div className="flex flex-wrap gap-2">
        {goesOn && resume}
        <button
          type="button"
          className={goesOn ? buttonClass : primaryButtonClass}
          aria-describedby={describedBy}
          disabled={disabledAt(plan, 0)}
          onClick={() => onStart(plan, 0)}
        >
          Play again
        </button>
        {own && !goesOn && resume}
      </div>
      {unfinished && !own && (
        <div className="flex min-w-0 flex-1 items-center gap-3 border-line max-sm:mt-3 max-sm:border-t max-sm:pt-3 sm:border-l sm:pl-4">
          <p id="routine-left" className="mr-auto min-w-0 text-ink-soft wrap-anywhere">
            <span className="font-semibold text-ink">{unfinished.plan.name}</span> · {leftAt}
          </p>
          {resume}
        </div>
      )}
    </div>
  );
}

function Outline({
  plan,
  hint,
  sessions,
  disabledAt,
  onStart,
  className,
}: {
  plan: SavedRoutine;
  hint?: string;
  disabledAt: (index: number) => boolean;
  className: string;
} & Pick<Props, 'sessions' | 'onStart'>) {
  const outline = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    // A unique match opens while the player is typing. Keep the search field in view.
    if (document.activeElement?.matches('input[type="search"]')) return;
    const first = outline.current?.firstElementChild;
    if (!first) return;
    const tabs = document.querySelector('[data-bottom-tabs]')?.getBoundingClientRect();
    if (first.getBoundingClientRect().bottom > (tabs?.height ? tabs.top : window.innerHeight)) {
      outline.current?.parentElement?.scrollIntoView?.({ block: 'start' });
    }
  }, []);
  return (
    <ol
      ref={outline}
      aria-label={`Steps in ${plan.name}`}
      className={`${className} divide-y divide-line rounded-control bg-canvas px-3 text-sm`}
    >
      {plan.steps.map((step, index) => {
        const tempo = stepTempo(step, sessions);
        return (
          <li key={step.id} className="flex items-start gap-2 py-2">
            <span className="pt-1 text-ink-muted tabular-nums">{index + 1}.</span>
            <div className="min-w-0 flex-1 pt-1 wrap-anywhere">
              <p className="font-medium">
                {step.label}
                {stepUnavailable(step) && ' · Unavailable'}
                <span className="text-ink-muted tabular-nums">
                  {' · '}
                  {step.minutes === null ? 'Untimed' : `${step.minutes} min`}
                  {tempo && (
                    <>
                      {' · '}
                      <span className="whitespace-nowrap">{tempo}</span>
                    </>
                  )}
                </span>
              </p>
              {step.cue && <p className="text-ink-soft whitespace-pre-wrap">{step.cue}</p>}
            </div>
            <button
              type="button"
              disabled={disabledAt(index)}
              aria-label={[`Start at step ${index + 1}`, step.label, plan.name, hint]
                .filter(Boolean)
                .join(' · ')}
              className={`${quietButtonClass} shrink-0 px-2!`}
              onClick={() => onStart(plan, index)}
            >
              <Icon name="play" className="size-4 text-brand" />
              Start
            </button>
          </li>
        );
      })}
    </ol>
  );
}
