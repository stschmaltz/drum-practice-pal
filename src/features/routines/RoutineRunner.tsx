import { type RefObject, useLayoutEffect, useRef } from 'react';
import { buttonClass, quietButtonClass, inputClass } from '@/components/styles';
import { isOnline, useOnline } from '@/lib/network';
import { grooveFor, grooveLabel } from '@/features/freePractice/backing';
import { DEFAULT_FREE_METER, meterLabel } from '@/features/freePractice/clickScore';
import { GROOVES } from '@/features/freePractice/grooves/catalogue';
import type { RoutineWrite } from './savedRoutine';
import { StepEditor } from './StepEditor';
import type { Exercises } from './exercises';
import { changeMark } from './stepChangeCopy';
import { StepSaveNotice } from './StepSaveNotice';
import { canKeep } from './stepChanges';
import { useEditorFocus } from './useEditorFocus';
import { StepCue, StepHeading, StepNavigation, StepTime, stepCardClass } from './StepPanel';
import type { RoutineRun, useRoutine } from './useRoutine';
import { useStepChanges } from './useStepChanges';
import { useStepPanel } from './useStepPanel';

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
  exercises: Exercises;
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
  exercises,
}: Props) {
  const { index, step, prepared } = run;
  const { riff, steps } = routine;
  const { snapshot: changes } = useStepChanges();
  const editor = useStepPanel(run.entry);
  const editing = editor.panel;
  const changeButton = useRef<HTMLButtonElement>(null);
  useEditorFocus(!!editing, changeButton);
  const practiceLabel = name ?? (prepared ? 'Just practising' : null);
  // Draft labels follow a rename.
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
  const heading = useStepHeading(run.entry, controls, keepFeelFocus, !!prepared);
  const recovery = useRecoveryFocus(run.entry, !!prepared);
  const practiceGone = !!step.practiceId && !name;
  const checkingBacking = !!riff && run.waitingForBacking;
  // A later read may have restored the target since entry failed.
  const canRetry =
    !checkingBacking &&
    !practiceGone &&
    (!step.grooveKey || (ready && !!grooveFor(step.grooveKey)));
  let problem = '';
  if (run.waitingForHistory) problem = 'Finding your last tempo…';
  else if (!prepared && step.unavailable) problem = missingCopy(step);
  else if (!prepared && practiceGone) problem = 'This practice is unavailable.';
  else if (!prepared && checkingBacking) problem = 'Checking backing…';
  else if (!prepared && !canRetry) problem = 'This backing is unavailable.';
  return (
    <section aria-label="Current step" className={stepCardClass}>
      <StepHeading
        heading={heading}
        index={index}
        steps={steps}
        title={title}
        target={target}
        mark={riff ? null : changeMark(changes, step.id)}
      >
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
      {prepared && (
        <p className={`text-ink-soft ${editing ? 'short:hidden' : ''}`}>
          {meterLabel(prepared.setting.meter)} ·{' '}
          {prepared.setting.bpm === bpm ? prepared.source : 'Adjusted'} · {bpm} BPM
        </p>
      )}
      {/* Its key and the notice's count different things and can be equal: siblings with one key
          leave the old one's elements on the page. */}
      {editing ? (
        <StepEditor
          key={`editor-${run.entry}`}
          step={steps[index] ?? step}
          exercises={playsSong(step) ? undefined : exercises}
          swapping={editing.swapping}
          draft={!changes.plan}
          keepable={canKeep(changes)}
          onCancel={editor.close}
          onApply={(edit, keep) => {
            editor.close();
            routine.change(edit, keep);
          }}
        />
      ) : (
        <StepCue step={step} />
      )}
      <div
        ref={recovery}
        className={
          prepared
            ? 'contents'
            : 'flex flex-wrap items-center gap-2 rounded-control bg-canvas p-3 text-ink-soft [&>p]:w-full [&>section]:w-full'
        }
      >
        {/* There, empty, from the step's start: a practice removed mid-step is then heard. */}
        <p role="status" className={problem ? undefined : 'sr-only'} data-testid="step-recovery">
          {problem}
        </p>
        {!prepared && !run.waitingForHistory && !(editing && step.unavailable) && (
          <StepRecovery
            key={step.id}
            run={run}
            routine={routine}
            practiceGone={practiceGone}
            canRetry={canRetry}
            ready={ready}
            replace={() => editor.open(true)}
            replaceButton={changeButton}
          />
        )}
      </div>
      {!riff && <StepSaveNotice key={`notice-${index}`} stepId={step.id} />}
      <StepNavigation
        index={index}
        steps={steps}
        move={routine.enter}
        end={routine.end}
        ready={!!prepared || run.waitingForHistory}
        repeat={prepared && (riff || step.minutes !== null) ? repeat : undefined}
        change={
          // Without its exercise or song a step has Replace, which opens the same choices.
          riff || step.unavailable
            ? undefined
            : {
                label: 'Change',
                open: () => editor.open(false),
                opened: !!editing,
                button: changeButton,
              }
        }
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
  entry: number,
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
  }, [entry, keepFeelFocus]);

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
  }, [controls, entry, prepared]);
  return heading;
}

/** A song's step is only ever here with its song missing: one that can play has its own screen. */
function playsSong({ unavailable }: RoutineRun['step']) {
  return !!unavailable && unavailable !== 'click' && unavailable !== 'groove';
}

/** What an unmatched step lacks, and the ways on. */
function missingCopy(step: RoutineRun['step']) {
  return playsSong(step)
    ? 'No song linked. Replace it or skip it.'
    : `No practice linked. Replace it, or use an unnamed ${step.grooveKey ? 'backing' : 'click'} for this pass.`;
}

/**
 * A practice removed on another device turns Play off and takes the tempo away under
 * whoever is on them. The step is the same one, so its heading takes no focus: hand on
 * only what that change took, to the first way out of it.
 */
function useRecoveryFocus(entry: number, prepared: boolean) {
  const recovery = useRef<HTMLDivElement>(null);
  const before = useRef({ entry, prepared });
  useLayoutEffect(() => {
    const lost = before.current.entry === entry && before.current.prepared && !prepared;
    before.current = { entry, prepared };
    const focused = document.activeElement;
    if (!lost || (focused && focused !== document.body && !focused.matches(':disabled'))) return;
    recovery.current?.querySelector('button')?.focus();
  }, [entry, prepared]);
  return recovery;
}

function StepRecovery({
  run,
  routine,
  practiceGone,
  canRetry,
  ready,
  replace,
  replaceButton,
}: Pick<Props, 'run' | 'routine' | 'ready'> & {
  practiceGone: boolean;
  canRetry: boolean;
  replace: () => void;
  replaceButton: RefObject<HTMLButtonElement | null>;
}) {
  const { step, index } = run;
  if (step.unavailable) {
    return (
      <>
        <button ref={replaceButton} type="button" className={buttonClass} onClick={replace}>
          Replace
        </button>
        {!playsSong(step) && (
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
  if (practiceGone) {
    return (
      <>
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
