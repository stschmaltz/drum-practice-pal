import { type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { buttonClass, quietButtonClass, inputClass } from '@/components/styles';
import { isOnline, useOnline } from '@/lib/network';
import { grooveFor, grooveLabel } from '@/features/freePractice/backing';
import { DEFAULT_FREE_METER, meterLabel } from '@/features/freePractice/clickScore';
import { GROOVES } from '@/features/freePractice/grooves/catalogue';
import type { RoutineWrite } from './savedRoutine';
import { PracticeChoices } from './PracticeChoices';
import { SongStepPicker } from './SongStepPicker';
import { StepCue, StepHeading, StepNavigation, StepTime, stepCardClass } from './StepPanel';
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
  const practiceLabel = name ?? (prepared ? 'Just practising' : null);
  // Draft labels follow a rename. A replacement applies only to this pass.
  const title = steps[index]?.label ?? step.label;
  const target = [
    !riff && title !== practiceLabel && practiceLabel,
    step.grooveKey && grooveLabel(step.grooveKey),
  ]
    .filter(Boolean)
    .join(' · ');
  // Timed steps reset only the timer. The untimed starter restarts the pass paused.
  const repeat = riff ? () => routine.enter(index, step) : routine.repeat;
  const keepFeelFocus = useRef(false);
  const heading = useStepHeading(step, controls, keepFeelFocus, !!prepared);
  return (
    <section aria-label="Current step" className={stepCardClass}>
      <StepHeading heading={heading} index={index} steps={steps} title={title} target={target}>
        {riff && <FeelPicker routine={routine} index={index} keepFocus={keepFeelFocus} />}
        {!riff && !prepared && (
          <span className="shrink-0 text-lg font-semibold text-ink-soft tabular-nums">
            {step.minutes === null ? 'Untimed' : `${step.minutes} min`}
          </span>
        )}
        {!riff && prepared && (
          <StepTime
            key={step.id + ':' + run.restart}
            run={run}
            eligibleMs={eligibleMs}
            running={running}
          />
        )}
      </StepHeading>
      {prepared ? (
        <p className="text-ink-soft">
          {meterLabel(prepared.setting.meter)} ·{' '}
          {prepared.setting.bpm === bpm ? prepared.source : 'Adjusted'} · {bpm} BPM
        </p>
      ) : null}
      <StepCue step={step} />
      {!prepared && (
        <div className="flex flex-wrap items-center gap-2 rounded-control bg-canvas p-3 text-ink-soft [&>p]:w-full [&>section]:w-full">
          <StepRecovery key={step.id} run={run} routine={routine} name={name} ready={ready} />
        </div>
      )}
      <StepNavigation
        index={index}
        steps={steps}
        move={routine.enter}
        end={routine.end}
        ready={!!prepared}
        repeat={prepared && (riff || step.minutes !== null) ? repeat : undefined}
        preview={!riff}
      />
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
  prepared: boolean,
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
    if (!prepared || !title || !main || typeof ResizeObserver === 'undefined') return;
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
  }, [controls, step, prepared]);
  return heading;
}

function StepRecovery({
  run,
  routine,
  name,
  ready,
}: Pick<Props, 'run' | 'routine' | 'name' | 'ready'>) {
  const { step, index } = run;
  const [replacing, setReplacing] = useState(false);
  if (step.unavailable) {
    const practice = step.unavailable === 'click' || step.unavailable === 'groove';
    return (
      <>
        <p>
          {practice
            ? `No practice linked. Choose one for this pass or use an unnamed ${step.grooveKey ? 'backing' : 'click'}.`
            : 'No song linked. Replace it for this pass.'}
        </p>
        {!replacing ? (
          <button type="button" className={buttonClass} onClick={() => setReplacing(true)}>
            Replace
          </button>
        ) : practice ? (
          <PracticeChoices
            cancel={() => setReplacing(false)}
            choose={({ practiceId }) =>
              routine.enter(index, { ...step, unavailable: undefined, practiceId })
            }
          />
        ) : (
          <SongStepPicker
            onCancel={() => setReplacing(false)}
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
              })
            }
          >
            Use unnamed
          </button>
        )}
      </>
    );
  }
  if (step.practiceId && !name) {
    return (
      <>
        <p>This practice is unavailable.</p>
        <p>Use the {step.grooveKey ? 'backing' : 'click'} without a practice name for this pass.</p>
        <button
          type="button"
          className={buttonClass}
          onClick={() => routine.enter(index, { ...step, practiceId: null })}
        >
          Use unnamed
        </button>
      </>
    );
  }

  // A later read may have restored the target since entry failed.
  const checking = routine.riff && run.waitingForBacking;
  if (!checking && (!step.grooveKey || (ready && grooveFor(step.grooveKey)))) {
    return (
      <button type="button" className={buttonClass} onClick={() => routine.enter(index, step)}>
        Retry
      </button>
    );
  }

  return (
    <>
      {checking ? <p role="status">Checking backing…</p> : <p>This backing is unavailable.</p>}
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
