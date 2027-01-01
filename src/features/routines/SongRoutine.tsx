import { useCallback, useState, useLayoutEffect, useRef, type ReactNode } from 'react';
import { StepCue, StepHeading, StepNavigation, StepTime, stepCardClass } from './StepPanel';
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

  function move(to: number | null, replacement?: RoutineStep) {
    if (!navigation || !visit) return;
    clock?.stop();
    const retryMs = replacement === step ? frozen() - startMs : undefined;
    navigation.move({ ...visit, index: to, replacement, retryMs });
  }

  // While the tab scrolls into view, move this same step into the player's sticky bar.
  const compact = clock?.running && clock.inJamBar && !replacing;
  const source = clock?.label ?? step.label;
  const original = steps[index];
  // A saved cue can name a task independently of its chart. Drafts follow live renames.
  const replacement = visit.replacement && visit.replacement !== original;
  const title =
    (visit.saved || visit.draftEdit || replacement) && original ? original.label : source;
  const compactTitle = title === source ? title : title + ' · ' + source;
  const timer = (
    <StepTime
      run={{ step, startMs }}
      eligibleMs={clock?.eligibleMs ?? frozen}
      running={!!clock?.running}
      compact={compact}
    />
  );
  const panel = (
    <section
      aria-label="Current step"
      className={
        compact
          ? 'flex w-full min-w-0 flex-col text-sm md:flex-row md:items-center md:gap-2'
          : `${stepCardClass} mb-3`
      }
    >
      {compact ? (
        <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <h2 title={compactTitle} className={step.cue ? 'sr-only' : 'truncate'}>
            {index + 1}/{steps.length} · {compactTitle}
          </h2>
          <StepCue step={step} compact />
          {timer}
        </div>
      ) : (
        <>
          <StepHeading
            heading={heading}
            index={index}
            steps={steps}
            title={title}
            target={title === source ? undefined : source}
          >
            {timer}
          </StepHeading>
          <StepCue step={step} />
        </>
      )}
      {clock && !clock.onTarget && (
        <p>Step timer paused. Return to the planned part to continue.</p>
      )}
      <div className={compact ? 'md:w-[21rem]' : undefined}>
        <StepNavigation
          index={index}
          steps={steps}
          move={move}
          end={() => move(null)}
          ready={!!clock}
          preview={!compact}
          retry={!clock ? () => move(index, step) : undefined}
          repeat={clock && step.minutes !== null ? () => setStartMs(clock.eligibleMs()) : undefined}
          replace={
            !replacing
              ? () => {
                  clock?.stop();
                  setReplacing(true);
                }
              : undefined
          }
        />
      </div>
      {replacing && (
        <>
          <p className="text-ink-soft">This replacement is for this pass only.</p>
          <SongStepPicker
            onCancel={() => setReplacing(false)}
            onPick={(song, label) => move(index, { ...step, song, label })}
          />
        </>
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
