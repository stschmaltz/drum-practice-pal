import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  buttonClass,
  cardClass,
  focusRing,
  quietButtonClass,
  inputClass,
} from '@/components/styles';
import { isOnline, useOnline } from '@/lib/network';
import { grooveFor, grooveLabel } from '@/features/freePractice/backing';
import { DEFAULT_FREE_METER, meterLabel } from '@/features/freePractice/clickScore';
import { GROOVES } from '@/features/freePractice/grooves/catalogue';
import type { RoutineWrite } from './savedRoutine';
import { useFocusWhenReady } from '@/lib/useFocusWhenReady';
import { PracticeChoices } from './PracticeChoices';
import { SongStepPicker } from './SongStepPicker';
import { timerLabel } from './routine';
import type { RoutineRun, useRoutine } from './useRoutine';

type Routine = ReturnType<typeof useRoutine>;

interface Props {
  routine: Routine;
  controls: RefObject<HTMLDivElement | null>;
  run: RoutineRun;
  eligibleMs: () => number;
  running: boolean;
  ready: boolean;
  bpm: number;
  name: string | null;
}

export function RoutineRunner({
  routine,
  controls,
  run,
  eligibleMs,
  running,
  ready,
  bpm,
  name,
}: Props) {
  const { index, step, prepared } = run;
  const { riff, steps } = routine;
  const next = steps[index + 1];
  const practiceLabel = name ?? (prepared ? 'Just practising' : step.label);
  // Timed steps reset only the timer. The untimed starter restarts the pass paused.
  const repeat = riff ? () => routine.enter(index, step) : routine.repeat;
  const keepFeelFocus = useRef(false);
  const heading = useStepHeading(step, controls, keepFeelFocus);
  const recovery = useRecoveryFocus(step, !!prepared);
  const practiceGone = !!step.practiceId && !name;
  const checkingBacking = !!riff && run.waitingForBacking;
  // A later read may have restored the target since entry failed.
  const canRetry =
    !checkingBacking &&
    !practiceGone &&
    (!step.grooveKey || (ready && !!grooveFor(step.grooveKey)));
  let problem = '';
  if (run.waitingForHistory) problem = 'Finding your last tempo…';
  else if (!prepared && step.unavailable) problem = 'This step is unavailable.';
  else if (!prepared && practiceGone) problem = 'This practice is unavailable.';
  else if (!prepared && checkingBacking) problem = 'Checking backing…';
  else if (!prepared && !canRetry) problem = 'This backing is unavailable.';
  return (
    <section aria-label="Current step" className={`${cardClass} min-w-0 space-y-1 p-2 text-sm`}>
      <div className="flex items-start justify-between gap-2">
        <h2
          className={`${focusRing} min-w-0 font-semibold wrap-anywhere`}
          tabIndex={-1}
          ref={heading}
        >
          {index + 1}/{steps.length} · {riff ? step.label : practiceLabel}
          {step.grooveKey && ' · ' + grooveLabel(step.grooveKey)}
        </h2>
        {riff && <FeelPicker routine={routine} index={index} keepFocus={keepFeelFocus} />}
        {!riff && prepared && (
          <StepTime
            key={step.id + ':' + run.restart}
            run={run}
            eligibleMs={eligibleMs}
            running={running}
          />
        )}
      </div>
      {!riff && prepared && step.label !== practiceLabel && (
        <p className="wrap-anywhere">Block · {step.label}</p>
      )}
      {prepared && (
        <p className="text-ink-soft">
          {meterLabel(prepared.setting.meter)} ·{' '}
          {prepared.setting.bpm === bpm ? prepared.source : 'Adjusted'} · {bpm} BPM
        </p>
      )}
      <div ref={recovery} className={prepared ? 'contents' : 'flex flex-wrap items-center gap-1'}>
        {/* There, empty, from the step's start: a practice removed mid-step is then heard. */}
        <p role="status" className={problem ? undefined : 'sr-only'} data-testid="step-recovery">
          {problem}
        </p>
        {!prepared && !run.waitingForHistory && (
          <StepRecovery
            key={step.id}
            run={run}
            routine={routine}
            practiceGone={practiceGone}
            canRetry={canRetry}
            ready={ready}
          />
        )}
      </div>
      {step.cue && (
        <p
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.stopPropagation();
          }}
          className={`${focusRing} ${riff ? '' : 'max-h-20 overflow-auto'} text-base wrap-anywhere whitespace-pre-wrap`}
        >
          {step.cue}
        </p>
      )}
      {next && !riff && (
        <p className="text-ink-soft wrap-anywhere">
          Next: {next.label}
          {next.grooveKey && ' · ' + grooveLabel(next.grooveKey)}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-1">
        <button
          type="button"
          className={`${quietButtonClass} px-2!`}
          disabled={!index}
          onClick={() => routine.enter(index - 1)}
        >
          Previous
        </button>
        {prepared && (riff || step.minutes !== null) && (
          <button type="button" className={`${quietButtonClass} px-2!`} onClick={repeat}>
            Repeat
          </button>
        )}
        {next && (
          <button
            type="button"
            className={`${buttonClass} text-sm`}
            onClick={() => routine.enter(index + 1)}
          >
            {prepared || run.waitingForHistory ? 'Next' : 'Skip'}
          </button>
        )}
        <button type="button" className={`${quietButtonClass} px-2!`} onClick={routine.end}>
          End
        </button>
      </div>
      {riff && <SaveRiff plan={riff} routine={routine} />}
    </section>
  );
}

function FeelPicker({
  routine,
  index,
  keepFocus,
}: {
  routine: Routine;
  index: number;
  keepFocus: RefObject<boolean>;
}) {
  return (
    <select
      className={`${inputClass} w-auto! py-0!`}
      aria-label="Feel"
      value={index}
      onChange={(e) => {
        keepFocus.current = true;
        routine.enter(Number(e.currentTarget.value));
      }}
    >
      {routine.steps.map((pass, i) => (
        <option key={pass.id} value={i}>
          {pass.label}
        </option>
      ))}
    </select>
  );
}

function SaveRiff({ plan, routine }: { plan: RoutineWrite; routine: Routine }) {
  const online = useOnline();
  const { query, write } = routine.library;
  const saved = write.isSuccess && write.data?.id === plan.id;
  const canSave = !saved && online && !!query.data && !routine.saving;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={`${quietButtonClass} px-2!`}
        aria-disabled={!canSave}
        aria-live="polite"
        onClick={() => {
          if (canSave && isOnline()) write.mutate({ kind: 'save', plan });
        }}
      >
        {saved ? 'Routine saved' : 'Save as routine'}
      </button>
      {saved ? null : !online ? (
        <span>Online only</span>
      ) : query.isLoadingError || query.data === null ? (
        <button type="button" className={buttonClass} onClick={() => void query.refetch()}>
          Retry loading routines
        </button>
      ) : (
        write.isError &&
        write.variables.plan.id === plan.id && <p role="alert">Couldn’t save. Try again.</p>
      )}
    </div>
  );
}

function useStepHeading(
  step: RoutineRun['step'],
  controls: Props['controls'],
  keepFeelFocus: RefObject<boolean>,
) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (keepFeelFocus.current) {
      keepFeelFocus.current = false;
      return;
    }
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: 'nearest' });
  }, [step, keepFeelFocus]);

  // A long cue can push Play under the fixed tabs when a banner arrives or the phone
  // rotates. Move only the covered part into view, leaving the cue and clock together.
  useLayoutEffect(() => {
    const title = heading.current;
    const main = title?.closest('main');
    if (!title || !main || typeof ResizeObserver === 'undefined') return;
    function clearTabs() {
      const tabs = document.querySelector('[data-bottom-tabs]')?.getBoundingClientRect();
      const buttons = controls.current?.getBoundingClientRect();
      if (!tabs?.height || !buttons || buttons.bottom <= tabs.top) return;
      window.scrollBy(0, buttons.bottom - tabs.top + 4);
    }
    const observer = new ResizeObserver(clearTabs);
    observer.observe(main);
    observer.observe(title);
    window.addEventListener('resize', clearTabs);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', clearTabs);
    };
  }, [controls, step]);
  return heading;
}

/**
 * A practice removed on another device turns Play off and takes the tempo away under
 * whoever is on them. The step is the same one, so its heading takes no focus: hand on
 * only what that change took, to the first way out of it.
 */
function useRecoveryFocus(step: RoutineRun['step'], prepared: boolean) {
  const recovery = useRef<HTMLDivElement>(null);
  const before = useRef({ step, prepared });
  useLayoutEffect(() => {
    const lost = before.current.step === step && before.current.prepared && !prepared;
    before.current = { step, prepared };
    const focused = document.activeElement;
    if (!lost || (focused && focused !== document.body && !focused.matches(':disabled'))) return;
    recovery.current?.querySelector('button')?.focus();
  }, [step, prepared]);
  return recovery;
}

function StepRecovery({
  run,
  routine,
  practiceGone,
  canRetry,
  ready,
}: Pick<Props, 'run' | 'routine' | 'ready'> & { practiceGone: boolean; canRetry: boolean }) {
  const { step, index } = run;
  const [replacing, setReplacing] = useState(false);
  const replace = useRef<HTMLButtonElement>(null);
  const focusWhenReady = useFocusWhenReady();
  function cancelReplacing() {
    setReplacing(false);
    focusWhenReady(() => replace.current);
  }
  if (step.unavailable) {
    const practice = step.unavailable === 'click' || step.unavailable === 'groove';
    return (
      <>
        {!replacing ? (
          <button
            ref={replace}
            type="button"
            className={buttonClass}
            onClick={() => setReplacing(true)}
          >
            Replace
          </button>
        ) : practice ? (
          <PracticeChoices
            cancel={cancelReplacing}
            choose={({ practiceId }) =>
              routine.enter(index, { ...step, unavailable: undefined, practiceId })
            }
          />
        ) : (
          <SongStepPicker
            onCancel={cancelReplacing}
            onPick={(song, label) =>
              routine.enter(index, {
                ...step,
                song,
                label,
                unavailable: undefined,
                grooveKey: null,
                practiceId: null,
                suggestedBpm: null,
              })
            }
          />
        )}
        {practice && (
          <button
            type="button"
            className={buttonClass}
            onClick={() =>
              routine.enter(index, {
                ...step,
                unavailable: undefined,
                practiceId: null,
                label: 'Just practising',
              })
            }
          >
            Use unnamed
          </button>
        )}
      </>
    );
  }
  if (practiceGone) {
    return (
      <button
        type="button"
        className={buttonClass}
        onClick={() =>
          routine.enter(index, { ...step, practiceId: null, label: 'Just practising' })
        }
      >
        Use unnamed
      </button>
    );
  }

  if (canRetry) {
    return (
      <button type="button" className={buttonClass} onClick={() => routine.enter(index, step)}>
        Retry
      </button>
    );
  }

  return (
    <>
      {ready && (
        <select
          aria-label="Choose backing"
          className={inputClass}
          value=""
          onChange={(e) => routine.enter(index, { ...step, grooveKey: e.currentTarget.value })}
        >
          <option disabled value="">
            Choose backing
          </option>
          {GROOVES.map((groove) => (
            <option key={groove.key} value={groove.key}>
              {groove.name}
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        className={buttonClass}
        onClick={() =>
          routine.enter(index, { ...step, grooveKey: null, meter: DEFAULT_FREE_METER })
        }
      >
        Click only
      </button>
    </>
  );
}

/** The interval only redraws the clock. The tracker owns eligibility and the quiet end has no action. */
export function StepTime({
  run,
  eligibleMs,
  running,
}: Pick<Props, 'eligibleMs' | 'running'> & { run: Pick<RoutineRun, 'step' | 'startMs'> }) {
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
  return (
    <div className="shrink-0 font-semibold tabular-nums">
      <span role="timer" className={label === 'Time up' ? 'text-lg text-brand' : 'text-lg'}>
        {label}
      </span>
      <span className="sr-only" role="status">
        {label === 'Time up' ? 'Time up. Keep playing or move on.' : ''}
      </span>
    </div>
  );
}
