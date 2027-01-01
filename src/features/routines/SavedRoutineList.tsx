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
  quietButtonClass,
  sectionHeadingClass,
} from '@/components/styles';
import { planSummary, routineHints, stepUnavailable, type SavedRoutine } from './savedRoutine';

interface Props {
  plans: readonly SavedRoutine[];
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
  const { plans, deletion, hasDraft, writable } = props;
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
      {visible.length === 0 ? (
        <p role="status" className="text-ink-soft">
          No routines match your search.
        </p>
      ) : (
        <ul className={`${cardClass} divide-y divide-line px-3 sm:px-4`}>
          {visible.map((plan) => (
            <SavedRoutineRow
              key={plan.id}
              {...props}
              plan={plan}
              hint={hints.get(plan.id)}
              revealMatch={visible.length === 1 && !plan.name.toLowerCase().includes(query)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function SavedRoutineRow({
  plan,
  hint,
  revealMatch,
  writable,
  hasDraft,
  canStart,
  onStart,
  onEdit,
  onDuplicate,
  deletion,
}: Props & { plan: SavedRoutine; hint?: string; revealMatch: boolean }) {
  // With a single exercise match, put the matching instruction and Start in reach.
  // The drummer can still close the outline or keep a manually opened one.
  const [choice, setChoice] = useState<{ revealMatch: boolean; open: boolean } | null>(null);
  const expanded = choice?.revealMatch === revealMatch ? choice.open : revealMatch;
  const description = hint ? `routine-detail-${plan.id}` : undefined;
  const unavailable = plan.steps.filter(stepUnavailable).length;
  const summary = `routine-summary-${plan.id}`;
  const disabledAt = (index: number) => !!deletion.plan || !canStart(plan, index);
  const disabled = !writable || hasDraft || !!deletion.plan;
  const deleting = deletion.plan?.id === plan.id ? deletion.plan : null;
  return (
    <li className="py-1 sm:py-2">
      <div
        data-plan={plan.id}
        tabIndex={-1}
        className={`${focusRing} grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-x-3`}
      >
        <button
          type="button"
          aria-describedby={[summary, description].filter(Boolean).join(' ')}
          disabled={disabledAt(0)}
          className={`${focusRing} group flex min-h-touch min-w-0 max-sm:col-span-full items-center gap-3 rounded-control text-left font-semibold wrap-anywhere hover:text-brand disabled:opacity-50`}
          onClick={() => onStart(plan, 0)}
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-brand group-hover:bg-brand group-hover:text-on-brand">
            <Icon name="play" className="size-6" />
          </span>
          {plan.name}
        </button>
        <button
          type="button"
          className={`${quietButtonClass} min-w-0 justify-self-start px-1! tabular-nums max-sm:ml-11`}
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
      {expanded && <Outline plan={plan} hint={hint} disabledAt={disabledAt} onStart={onStart} />}
      {deleting && (
        <div
          role="group"
          aria-label="Confirm deletion"
          className={`${dangerPanelClass} space-y-2 text-sm wrap-anywhere`}
        >
          <p>Delete {deleting.name}? Your music and practice history stay.</p>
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
              className={buttonClass}
              onClick={() => deletion.cancel(plan.id)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

function Outline({
  plan,
  hint,
  disabledAt,
  onStart,
}: {
  plan: SavedRoutine;
  hint?: string;
  disabledAt: (index: number) => boolean;
  onStart: Props['onStart'];
}) {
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
      className="mb-2 divide-y divide-line rounded-control bg-canvas px-3 text-sm"
    >
      {plan.steps.map((step, index) => (
        <li key={step.id} className="flex items-start gap-2 py-2">
          <span className="pt-1 text-ink-muted tabular-nums">{index + 1}.</span>
          <div className="min-w-0 flex-1 pt-1 wrap-anywhere">
            <p className="font-medium">
              {step.label}
              {stepUnavailable(step) && ' · Unavailable'}
              <span className="text-ink-muted tabular-nums">
                {' · '}
                {step.minutes === null ? 'Untimed' : `${step.minutes} min`}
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
      ))}
    </ol>
  );
}
