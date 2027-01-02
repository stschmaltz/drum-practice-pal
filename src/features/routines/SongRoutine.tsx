import {
  useCallback,
  useState,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { StepCue, StepHeading, StepNavigation, StepTime, stepCardClass } from './StepPanel';
import { StepEditor } from './StepEditor';
import { changeMark } from './stepChangeCopy';
import { StepSaveNotice } from './StepSaveNotice';
import { SongClockContext, SongStripContext, type SongClock } from './songClock';
import { useExercises } from './exercises';
import { hasOwnScreen } from './routine';
import { isGoneDrill } from './savedRoutine';
import { canKeep, keptSteps } from './stepChanges';
import { applyEdit, type StepEdit } from './stepEdit';
import { useEditorFocus } from './useEditorFocus';
import { useStepChanges } from './useStepChanges';
import { useStepPanel } from './useStepPanel';
import { selectedStep, stepsOfVisit, useRoutineVisit } from './visit';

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
    // The step's editor moves it out of the bar and has taken focus already.
    if (focused.current === null || panel.current?.contains(document.activeElement)) return;
    const same = Array.from(panel.current?.querySelectorAll('button') ?? []).find(
      (button) => button.textContent === focused.current,
    );
    (same ?? heading.current)?.focus({ preventScroll: true });
  }, [compact]);
  return { panel, heading };
}

/** A drill is swapped for what a click is. Read only while its editor is open. */
function DrillStepEditor(props: Omit<ComponentProps<typeof StepEditor>, 'exercises'>) {
  return <StepEditor {...props} exercises={useExercises()} />;
}

/**
 * The step above a screen of its own, a song's or a drill's. Outside the file and ownership
 * gates, so missing targets can still be skipped.
 */
export function SongRoutine({ children }: { children: ReactNode }) {
  const navigation = useRoutineVisit();
  const visit = navigation?.visit;
  const { store, snapshot } = useStepChanges();
  const step = selectedStep(visit, snapshot);
  const { clock, attach, startMs, setStartMs, frozen } = useStepClock(visit?.retryMs ?? 0);
  const { panel: editor, open: openEditor, close: closeEditor } = useStepPanel(visit?.entry);
  // While the tab scrolls into view, move this same step into the player's sticky bar.
  const compact = !!clock?.running && clock.inJamBar && !editor;
  const { panel: section, heading } = useFocusKeptInStep(compact);
  const changeButton = useRef<HTMLButtonElement>(null);
  useEditorFocus(!!editor, changeButton);
  // The editor has no room in the sticky bar, so it opens at the page's top with the tab
  // playing on. Closed, the step rejoins the bar and the player brings its score back.
  const editing = !!editor;
  useLayoutEffect(() => {
    if (editing) section.current?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
  }, [editing, section]);
  // Every step opened is mounted afresh. New words on this one leave focus and the page be.
  const opened = !!step;
  useLayoutEffect(() => {
    if (!opened) return;
    heading.current?.focus();
    heading.current?.scrollIntoView?.({ block: 'start' });
  }, [opened, heading]);
  if (!navigation || !visit || !step || !hasOwnScreen(step)) return children;
  const { index } = visit;
  const Editor = step.drillKey ? DrillStepEditor : StepEditor;
  const gone = isGoneDrill(step);
  // A song can turn out to be missing while it opens. A drill is in the app or it isn't.
  const canPlay = step.drillKey ? !gone : !!clock;
  const steps = stepsOfVisit(visit, snapshot);

  function open(to: number, retryMs?: number) {
    clock?.stop();
    navigation?.open(to, retryMs);
  }
  function end() {
    if (!visit) return;
    clock?.stop();
    // An unsaved draft takes what was changed in it home.
    const draft = visit.saved ? visit.draftSteps : keptSteps(visit.steps, store.getSnapshot());
    navigation?.finish(draft ?? []);
  }

  /** At once. Another song or drill opens as any step does, and words alone leave the player alone. */
  function change(edit: StepEdit, keep: boolean) {
    const current = visit && selectedStep(visit, store.getSnapshot());
    closeEditor();
    if (!current) return;
    store.change(applyEdit(current, edit), { keep });
    if (edit.swap) open(index);
  }

  const source = clock?.label ?? step.label;
  // A saved cue can name a task independently of its chart. Drafts follow live renames.
  const title = visit.saved || visit.draftEdit || step.ownLabel ? step.label : source;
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
      ref={section}
      aria-label="Current step"
      className={
        compact
          ? 'flex w-full min-w-0 flex-col text-sm md:flex-row md:items-center md:gap-2'
          : `${stepCardClass} mb-3`
      }
    >
      {compact ? (
        <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <div className="min-w-0">
            {/* A phone on its side has no height for a second line: its bar names the song. */}
            <h2
              ref={heading}
              tabIndex={-1}
              title={compactTitle}
              className={step.cue ? 'truncate text-xs text-ink-soft short:sr-only' : 'truncate'}
            >
              {index + 1}/{steps.length} · {compactTitle}
            </h2>
            <StepCue step={step} compact />
          </div>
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
            mark={changeMark(snapshot, step.id)}
          >
            {timer}
          </StepHeading>
          {editor ? (
            <Editor
              step={step}
              swapping={editor.swapping}
              draft={!visit.saved}
              keepable={canKeep(snapshot)}
              onApply={change}
              onCancel={closeEditor}
            />
          ) : (
            <StepCue step={step} />
          )}
        </>
      )}
      <StepSaveNotice stepId={step.id} compact={compact} />
      {clock && !clock.onTarget && (
        <p>Step timer paused. Return to the planned part to continue.</p>
      )}
      <div className={compact ? 'md:w-[21rem]' : undefined}>
        <StepNavigation
          index={index}
          steps={steps}
          move={open}
          end={end}
          ready={canPlay}
          preview={!compact}
          retry={!clock && !gone ? () => open(index, frozen() - startMs) : undefined}
          repeat={
            clock && step.minutes !== null
              ? () => setStartMs((clock.startTimer ?? clock.eligibleMs)())
              : undefined
          }
          change={{
            label: canPlay ? 'Change' : 'Replace',
            open: () => openEditor(!canPlay),
            opened: !!editor,
            button: changeButton,
          }}
        />
      </div>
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
