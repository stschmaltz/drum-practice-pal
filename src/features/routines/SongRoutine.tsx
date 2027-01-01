import { useCallback, useState, useLayoutEffect, useRef, type ReactNode } from 'react';
import { buttonClass, cardClass, focusRing, quietButtonClass } from '@/components/styles';
import { StepTime } from './RoutineRunner';
import { SongStepPicker } from './SongStepPicker';
import { SongClockContext, SongStripContext, type SongClock } from './songClock';
import type { RoutineStep } from './routine';
import { selectedStep, useRoutineVisit } from './visit';

// Snapshot the tracker at detachment. A failed player no longer ticks, but
// its time still belongs to this step, including when Retry remounts it.
function useStepClock(retryMs: number) {
  const [clock, setClock] = useState<SongClock | null>(null);
  const active = useRef<SongClock | null>(null);
  const [heldMs, hold] = useState(0);
  const [startMs, setStartMs] = useState(-retryMs);
  const attach = useCallback((next: SongClock | null) => {
    if (!next && active.current) hold(active.current.eligibleMs());
    active.current = next;
    setClock(next);
  }, []);
  const frozen = useCallback(() => heldMs, [heldMs]);
  return { clock, attach, startMs, setStartMs, frozen };
}

/** Outside the file and ownership gates, so missing targets can still be skipped. */
export function SongRoutine({ children }: { children: ReactNode }) {
  const navigation = useRoutineVisit();
  const visit = navigation?.visit;
  const step = selectedStep(visit);
  const { clock, attach, startMs, setStartMs, frozen } = useStepClock(visit?.retryMs ?? 0);
  const [replacing, setReplacing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (!step || replacing) return;
    heading.current?.focus();
    heading.current?.scrollIntoView?.({ block: 'start' });
  }, [step, replacing]);
  if (!navigation || !visit || visit.index === null || !step?.song) return children;
  const { index, steps } = visit;
  const next = steps[index + 1];

  function move(to: number | null, replacement?: RoutineStep) {
    if (!navigation || !visit) return;
    clock?.stop();
    const retryMs = replacement === step ? frozen() - startMs : undefined;
    navigation.move({ ...visit, index: to, replacement, retryMs });
  }

  // While the tab scrolls into view, move this same step into the player's sticky bar.
  const compact = clock?.running && clock.inJamBar && !replacing;
  const panel = (
    <section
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
