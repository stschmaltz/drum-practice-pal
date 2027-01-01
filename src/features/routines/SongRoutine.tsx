import { useCallback, useState, useLayoutEffect, useRef, type ReactNode } from 'react';
import { buttonClass, cardClass, focusRing, quietButtonClass } from '@/components/styles';
import { StepTime } from './RoutineRunner';
import { SongStepPicker } from './SongStepPicker';
import { SongClockContext, SongStripContext, type SongClock } from './songClock';
import type { RoutineStep } from './routine';
import { selectedStep, useRoutineVisit } from './visit';

// Snapshot the tracker at detachment. A failed player no longer ticks, but
// its time still belongs to this step, including when Retry remounts it.
// So does the time before "Open normal tab", whose new screen has a new tracker.
function useStepClock(retryMs: number) {
  const [clock, setClock] = useState<SongClock | null>(null);
  const active = useRef<SongClock | null>(null);
  const counted = useRef(0);
  const [heldMs, hold] = useState(0);
  const [startMs, setStartMs] = useState(-retryMs);
  const attach = useCallback((next: SongClock | null) => {
    if (active.current) {
      counted.current = active.current.eligibleMs();
      hold(counted.current);
    }
    if (next) {
      // One tracker's total only grows. Less than before is another tracker's, counting
      // from nothing: move the baseline so the countdown carries on from where it was.
      const behind = counted.current - next.eligibleMs();
      if (behind > 0) setStartMs((start) => start - behind);
      counted.current = next.eligibleMs();
    }
    active.current = next;
    setClock(next);
  }, []);
  const frozen = useCallback(() => heldMs, [heldMs]);
  return { clock, attach, startMs, setStartMs, frozen };
}

/**
 * The step is drawn in two places, above the player and in its sticky bar, so a move makes
 * new elements. Focus that was in the step (Space plays from any button) goes to the same
 * control in the new place.
 */
function useFocusKeptInStep(compact: boolean) {
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const last = useRef(compact);
  const focused = useRef<string | null>(null);
  // Read while rendering: by the layout effect the old elements, and their focus, are gone.
  if (last.current !== compact) {
    const element = document.activeElement;
    focused.current = element && panel.current?.contains(element) ? element.textContent : null;
  }
  useLayoutEffect(() => {
    if (last.current === compact) return;
    last.current = compact;
    if (focused.current === null) return;
    const same = Array.from(panel.current?.querySelectorAll('button') ?? []).find(
      (button) => button.textContent === focused.current,
    );
    (same ?? heading.current)?.focus({ preventScroll: true });
  }, [compact]);
  return { panel, heading };
}

/** Outside the file and ownership gates, so missing targets can still be skipped. */
export function SongRoutine({ children }: { children: ReactNode }) {
  const navigation = useRoutineVisit();
  const visit = navigation?.visit;
  const step = selectedStep(visit);
  const { clock, attach, startMs, setStartMs, frozen } = useStepClock(visit?.retryMs ?? 0);
  const [replacing, setReplacing] = useState(false);
  // While the tab scrolls into view, move this same step into the player's sticky bar.
  const compact = !!clock?.running && clock.inJamBar && !replacing;
  const { panel: section, heading } = useFocusKeptInStep(compact);
  useLayoutEffect(() => {
    if (!step || replacing) return;
    heading.current?.focus();
    heading.current?.scrollIntoView?.({ block: 'start' });
  }, [step, replacing, heading]);
  if (!navigation || !visit || visit.index === null || !step?.song) return children;
  const { index, steps } = visit;
  const next = steps[index + 1];

  function move(to: number | null, replacement?: RoutineStep) {
    if (!navigation || !visit) return;
    clock?.stop();
    const retryMs = replacement === step ? frozen() - startMs : undefined;
    navigation.move({ ...visit, index: to, replacement, retryMs });
  }

  const panel = (
    <section
      ref={section}
      aria-label="Current step"
      className={
        compact
          ? 'flex w-full min-w-0 flex-col text-sm md:flex-row md:items-center md:gap-2'
          : `${cardClass} mb-3 min-w-0 space-y-1 p-2 text-sm`
      }
    >
      <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
        <h2
          ref={heading}
          tabIndex={-1}
          className={
            compact
              ? step.cue
                ? 'sr-only'
                : 'truncate'
              : `${focusRing} min-w-0 font-semibold wrap-anywhere`
          }
        >
          {index + 1}/{steps.length} · {clock?.label ?? step.label}
        </h2>
        {compact && step.cue && (
          <p className="line-clamp-2 min-w-0 font-semibold wrap-anywhere">{step.cue}</p>
        )}
        <StepTime
          run={{ step, startMs }}
          eligibleMs={clock?.eligibleMs ?? frozen}
          running={!!clock?.running}
        />
      </div>
      {!compact && step.cue && (
        <p className="text-base wrap-anywhere whitespace-pre-wrap">{step.cue}</p>
      )}
      {clock && !clock.onTarget && (
        <p>Step timer paused. Return to the planned part to continue.</p>
      )}
      {!compact && next && <p className="text-ink-soft wrap-anywhere">Next: {next.label}</p>}
      <div
        className={
          compact
            ? 'flex flex-wrap items-center justify-between gap-1 [&>button]:min-w-touch [&>button]:px-2!'
            : 'flex flex-wrap items-center gap-1'
        }
      >
        <button
          type="button"
          className={quietButtonClass}
          disabled={index === 0}
          onClick={() => move(index - 1)}
        >
          Previous
        </button>
        {!clock && (
          <button type="button" className={buttonClass} onClick={() => move(index, step)}>
            Retry
          </button>
        )}
        {clock && step.minutes !== null && (
          <button
            type="button"
            className={quietButtonClass}
            onClick={() => setStartMs(clock.eligibleMs())}
          >
            Repeat
          </button>
        )}
        {!replacing && (
          <button
            type="button"
            className={quietButtonClass}
            onClick={() => {
              clock?.stop();
              setReplacing(true);
            }}
          >
            Replace
          </button>
        )}
        {next && (
          <button type="button" className={buttonClass} onClick={() => move(index + 1)}>
            {clock ? 'Next' : 'Skip'}
          </button>
        )}
        <button type="button" className={quietButtonClass} onClick={() => move(null)}>
          End
        </button>
      </div>
      {replacing && (
        <SongStepPicker
          onCancel={() => setReplacing(false)}
          onPick={(song, label) => move(index, { ...step, song, label })}
        />
      )}
    </section>
  );
  return (
    <SongClockContext.Provider value={attach}>
      <SongStripContext.Provider value={compact ? panel : null}>
        {!compact && panel}
        {children}
      </SongStripContext.Provider>
    </SongClockContext.Provider>
  );
}
