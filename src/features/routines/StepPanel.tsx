import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '@/components/icons';
import { buttonClass, cardClass, focusRing, quietButtonClass } from '@/components/styles';
import { grooveLabel } from '@/features/freePractice/backing';
import { timerLabel, type RoutineStep } from './routine';
import type { RoutineRun } from './useRoutine';

export const stepCardClass = `${cardClass} min-w-0 space-y-1.5 px-3 py-2 text-sm tall:space-y-3 tall:py-4 sm:tall:px-4 short:p-2`;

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
  mark,
  children,
}: Position & {
  heading: RefObject<HTMLHeadingElement | null>;
  title: string;
  target?: string;
  /** What became of a change to the step. The notice says it aloud. */
  mark?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-2">
      {/* Scrolled to as a step starts: the room above keeps the clock beside it whole. */}
      <h2 ref={heading} tabIndex={-1} className={`${focusRing} min-w-0 flex-1 scroll-mt-5`}>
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
          {mark && (
            <span aria-hidden="true" className="shrink-0 font-medium text-ink-soft">
              {mark}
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
  return step.cue ? <Instruction key={step.id} cue={step.cue} compact={compact} /> : null;
}

// A touch screen hides its scrollbar at rest. Show when there is more to read
// without increasing the height of the transport or moving Play on scroll.
function Instruction({ cue, compact }: { cue: string; compact: boolean }) {
  const content = useRef<HTMLParagraphElement>(null);
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    const element = content.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    function measure() {
      if (element) setMore(element.scrollHeight - element.clientHeight - element.scrollTop > 1);
    }
    const resize = new ResizeObserver(measure);
    resize.observe(element);
    element.addEventListener('scroll', measure);
    return () => {
      resize.disconnect();
      element.removeEventListener('scroll', measure);
    };
  }, [cue]);
  const size = compact
    ? 'max-h-[2lh] font-semibold'
    : 'max-h-[4lh] text-base leading-snug tall:max-h-[7lh] tall:text-lg tall:leading-snug short:max-h-[3lh]';
  return (
    <div className="relative min-w-0">
      <p
        ref={content}
        tabIndex={0}
        onKeyDown={(e) => {
          if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)) e.stopPropagation();
        }}
        className={`${focusRing} ${size} min-w-0 overflow-auto wrap-anywhere whitespace-pre-wrap [scrollbar-width:thin]`}
      >
        {cue}
      </p>
      {more && (
        <Icon
          name="chevronDown"
          className="pointer-events-none absolute -right-2 -bottom-2 size-4 rounded-full bg-raised text-brand"
        />
      )}
    </div>
  );
}

const control = `${quietButtonClass} min-w-touch px-1! @max-[20.7rem]:text-[0.8125rem] @[24rem]:px-2!`;
// Previous and Next, as plain to see as each other. The words take up to a fifth more room in
// another system's font. What gives way first is Next's arrow with a little of the type, then
// Previous's word: 296 px of row is a phone 354 px wide.
const step = `${buttonClass} min-w-touch gap-1! px-1.5! text-sm font-semibold! @max-[20.7rem]:text-[0.8125rem] ring-1 ring-line-strong ring-inset @[24rem]:px-3! @[28rem]:text-base`;

export function StepNavigation({
  index,
  steps,
  move,
  end,
  repeat,
  change,
  retry,
  ready,
  preview = true,
}: Position & {
  move: (index: number) => void;
  end: () => void;
  repeat?: () => void;
  change?: {
    /** A step with nothing to play opens on the choices at once. */
    label: 'Change' | 'Replace';
    open: () => void;
    /** Open: the button keeps its room, so that End stays under the finger. */
    opened: boolean;
    button: RefObject<HTMLButtonElement | null>;
  };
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
      <div className="flex flex-wrap items-center gap-1 @max-[23rem]:gap-0">
        <button
          type="button"
          className={step}
          title="Previous"
          disabled={index === 0}
          onClick={() => move(index - 1)}
        >
          <Icon name="chevronDown" className="size-4 rotate-90 text-brand" />
          <span className="@max-[18.5rem]:sr-only">Previous</span>
        </button>
        {retry && (
          <button type="button" className={control} onClick={retry}>
            Retry
          </button>
        )}
        {repeat && (
          <button type="button" className={control} title="Repeat" onClick={repeat}>
            <Icon name="loop" className="@[23rem]:hidden" />
            <span className="@max-[23rem]:sr-only">Repeat</span>
          </button>
        )}
        {change && (
          <button
            ref={change.button}
            type="button"
            className={`${control} ${change.opened ? 'invisible' : ''}`}
            onClick={change.open}
          >
            {change.label}
          </button>
        )}
        <button type="button" className={control} onClick={end}>
          End
        </button>
        {next && (
          <button type="button" className={`${step} ml-auto`} onClick={() => move(index + 1)}>
            {ready ? 'Next' : 'Skip'}
            <Icon
              name="chevronDown"
              className="size-4 -rotate-90 text-brand @max-[20.7rem]:hidden"
            />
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
  const [counted, setCounted] = useState(() => timerLabel(minutes, 0));
  // Without minutes there is nothing to count. Given some again, the step has still been
  // going since its start. Before the paint, or the count from back then shows for a moment.
  const label = minutes === null ? timerLabel(null, 0) : counted;
  useLayoutEffect(() => {
    if (minutes === null) return;
    const read = () => setCounted(timerLabel(minutes, eligibleMs() - run.startMs));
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
