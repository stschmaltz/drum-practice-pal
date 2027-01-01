import { type ReactNode, type RefObject, useEffect, useState } from 'react';
import { Icon } from '@/components/icons';
import { buttonClass, cardClass, focusRing, quietButtonClass } from '@/components/styles';
import { grooveLabel } from '@/features/freePractice/backing';
import { timerLabel, type RoutineStep } from './routine';
import type { RoutineRun } from './useRoutine';

export const stepCardClass = `${cardClass} min-w-0 space-y-1.5 px-3 py-2 text-sm tall:space-y-3 tall:p-4 short:p-2`;

interface Position {
  index: number;
  steps: readonly RoutineStep[];
}

export function StepHeading({
  heading,
  index,
  steps,
  title,
  target,
  children,
}: Position & {
  heading: RefObject<HTMLHeadingElement | null>;
  title: string;
  target?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-2">
      <h2 ref={heading} tabIndex={-1} className={`${focusRing} min-w-0 flex-1`}>
        <span className="flex items-center gap-2 text-xs font-semibold text-brand tabular-nums">
          {index + 1}/{steps.length}
          {/* A visit can start anywhere. Mark only the current position. */}
          {steps.length > 1 && steps.length <= 16 && (
            <span aria-hidden="true" className="flex max-w-44 flex-1 gap-1">
              {steps.map((step, i) => (
                <span
                  key={step.id}
                  className={`h-1 flex-1 rounded-full ${i === index ? 'bg-brand' : 'bg-line-strong'}`}
                />
              ))}
            </span>
          )}
        </span>
        <span className="sr-only"> · </span>
        <span
          title={title}
          className="line-clamp-2 text-lg leading-tight font-bold tracking-tight wrap-anywhere tall:mt-1 tall:line-clamp-3 tall:text-2xl tall:leading-tight"
        >
          {title}
        </span>
        {target && (
          <span title={target} className="block wrap-anywhere font-medium text-ink-soft">
            {target}
          </span>
        )}
      </h2>
      {children}
    </div>
  );
}

export function StepCue({ step, compact = false }: { step: RoutineStep; compact?: boolean }) {
  if (!step.cue) return null;
  // A new occurrence must open at the start of its cue, even after reading a long one.
  const size = compact
    ? 'max-h-[2lh] font-semibold'
    : 'max-h-[4lh] text-base leading-snug tall:max-h-[7lh] tall:text-lg tall:leading-snug short:max-h-[3lh]';
  return (
    <p
      key={step.id}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.stopPropagation();
      }}
      className={`${focusRing} ${size} min-w-0 overflow-auto wrap-anywhere whitespace-pre-wrap [scrollbar-width:thin]`}
    >
      {step.cue}
    </p>
  );
}

const control = `${quietButtonClass} min-w-touch px-1! @[24rem]:px-2!`;

export function StepNavigation({
  index,
  steps,
  move,
  end,
  repeat,
  replace,
  retry,
  ready,
  preview = true,
}: Position & {
  move: (index: number) => void;
  end: () => void;
  repeat?: () => void;
  replace?: () => void;
  retry?: () => void;
  ready: boolean;
  preview?: boolean;
}) {
  const next = steps[index + 1];
  const upcoming =
    next && (next.grooveKey ? next.label + ' · ' + grooveLabel(next.grooveKey) : next.label);
  return (
    <div className={`@container min-w-0 ${preview ? 'border-t border-line pt-1 tall:pt-2' : ''}`}>
      {preview && next && (
        <div className="mb-1 flex items-baseline justify-between gap-2 text-sm text-ink-soft">
          <p className="line-clamp-2 min-w-0 wrap-anywhere" title={upcoming}>
            Next: {upcoming}
          </p>
          {next.minutes !== null && (
            <span className="shrink-0 tabular-nums">{next.minutes} min</span>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1 @max-[18rem]:gap-0">
        <button
          type="button"
          className={control}
          title="Previous"
          disabled={index === 0}
          onClick={() => move(index - 1)}
        >
          <Icon name="chevronDown" className="rotate-90 @[20rem]:hidden" />
          <span className="@max-[20rem]:sr-only">Previous</span>
        </button>
        {retry && (
          <button type="button" className={control} onClick={retry}>
            Retry
          </button>
        )}
        {repeat && (
          <button type="button" className={control} title="Repeat" onClick={repeat}>
            <Icon name="loop" className="@[20rem]:hidden" />
            <span className="@max-[20rem]:sr-only">Repeat</span>
          </button>
        )}
        {replace && (
          <button type="button" className={control} onClick={replace}>
            Replace
          </button>
        )}
        <button type="button" className={control} onClick={end}>
          End
        </button>
        {next && (
          <button
            type="button"
            className={`${buttonClass} ml-auto min-w-touch gap-1! px-2! font-semibold! ring-1 ring-line-strong ring-inset @[20rem]:px-3! @[24rem]:px-4!`}
            onClick={() => move(index + 1)}
          >
            {ready ? 'Next' : 'Skip'}
            <Icon name="chevronDown" className="size-4 -rotate-90 text-brand @max-[18rem]:hidden" />
          </button>
        )}
      </div>
    </div>
  );
}

/** The interval only redraws the clock. The tracker owns eligibility and the quiet end has no action. */
export function StepTime({
  run,
  eligibleMs,
  running,
  compact = false,
}: {
  eligibleMs: () => number;
  running: boolean;
  compact?: boolean;
  run: Pick<RoutineRun, 'step' | 'startMs'>;
}) {
  const { minutes } = run.step;
  const [label, setLabel] = useState(() => timerLabel(minutes, 0));
  useEffect(() => {
    if (minutes === null) return;
    const read = () => setLabel(timerLabel(minutes, eligibleMs() - run.startMs));
    read();
    if (!running) return;
    const timer = window.setInterval(read, 250);
    return () => window.clearInterval(timer);
  }, [eligibleMs, minutes, run.startMs, running]);
  const size = compact || minutes === null ? 'text-lg' : 'text-3xl tall:text-4xl short:text-2xl';
  return (
    <div className="shrink-0 font-bold tabular-nums">
      <span
        role="timer"
        className={
          label === 'Time up'
            ? 'rounded-control bg-brand px-2 py-1 text-lg text-on-brand'
            : `${size} tracking-tight ${minutes === null ? 'text-ink-soft' : 'text-brand'}`
        }
      >
        {label}
      </span>
      <span className="sr-only" role="status">
        {label === 'Time up' ? 'Time up. Keep playing or move on.' : ''}
      </span>
    </div>
  );
}
