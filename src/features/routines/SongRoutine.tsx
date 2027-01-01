import { useState, useLayoutEffect, useRef, type ReactNode } from 'react';
import { buttonClass, cardClass, focusRing, quietButtonClass } from '@/components/styles';
import { StepTime } from './RoutineRunner';
import { SongStepPicker } from './SongStepPicker';
import { SongClockContext, type SongClock } from './songClock';
import { selectedStep, useRoutineVisit } from './visit';

const noTime = () => 0;

/** Outside the file and ownership gates, so missing targets can still be skipped. */
export function SongRoutine({ children }: { children: ReactNode }) {
  const navigation = useRoutineVisit();
  const visit = navigation?.visit;
  const step = selectedStep(visit ?? null);
  const [clock, attach] = useState<SongClock | null>(null);
  const [startMs, reset] = useState(0);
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

  function move(to: number | null, replacement?: typeof step) {
    if (!navigation || !visit) return;
    clock?.stop();
    navigation.move({ ...visit, index: to, replacement: replacement ?? undefined });
  }

  return (
    <SongClockContext.Provider value={attach}>
      <section
        aria-label="Current step"
        className={`${cardClass} mb-3 min-w-0 space-y-1 p-2 text-sm`}
      >
        <div className="flex items-start justify-between gap-2">
          <h2
            ref={heading}
            tabIndex={-1}
            className={`${focusRing} min-w-0 font-semibold wrap-anywhere`}
          >
            {index + 1}/{steps.length} · {step.label}
          </h2>
          <StepTime
            run={{ step, startMs }}
            eligibleMs={clock?.eligibleMs ?? noTime}
            running={!!clock?.running}
          />
        </div>
        {step.cue && <p className="text-base wrap-anywhere whitespace-pre-wrap">{step.cue}</p>}
        {clock && !clock.onTarget && (
          <p>Step timer paused. Return to the planned part to continue.</p>
        )}
        {next && <p className="text-ink-soft wrap-anywhere">Next: {next.label}</p>}
        <div className="flex flex-wrap items-center gap-1">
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
              onClick={() => reset(clock.eligibleMs())}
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
      {children}
    </SongClockContext.Provider>
  );
}
