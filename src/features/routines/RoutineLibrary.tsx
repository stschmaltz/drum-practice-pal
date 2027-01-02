import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  buttonClass,
  cardClass,
  quietButtonClass,
  primaryButtonClass,
  inputClass,
  dangerButtonClass,
  dangerPanelClass,
  focusRing,
  smallHeadingClass,
} from '@/components/styles';
import { ErrorAlert } from '@/components/ErrorAlert';
import { LoadErrorAlert } from '@/components/LoadErrorAlert';
import { useFocusWhenReady } from '@/lib/useFocusWhenReady';
import { randomUuid } from '@/lib/randomUuid';
import { useOnline, isOnline } from '@/lib/network';
import { useSignedInUser } from '@/lib/auth';
import { pointerIsFine } from '@/lib/pointer';
import type { AnySession } from '@/features/practice/songSessions';
import type { RoutineStep } from './routine';
import { Icon } from '@/components/icons';
import { SavedRoutineList, type Unfinished } from './SavedRoutineList';
import { PlanTransfer } from './PlanTransfer';
import { RoutineDraft } from './RoutineDraft';
import { UnsavedChanges } from './UnsavedChanges';
import { usePlayedRoutines } from './useRoutineDays';
import { useStepChanges } from './useStepChanges';
import {
  resumeIndex,
  validatePlan,
  writeFor,
  MAX_ROUTINE_NAME,
  type SavedRoutine,
} from './savedRoutine';
import { BackToRun } from './BackToRoutine';
import { RIFF_SUMMARY, RIFF_TITLE } from './riff';
import { isConflict } from './routinesApi';
import { clearPosition } from './routinePosition';
import type { useRoutine } from './useRoutine';

type Routine = ReturnType<typeof useRoutine>;
type Props = { routine: Routine };

function CachedPlansNotice() {
  return (
    <p role="status" className="text-sm text-ink-soft">
      Using routines saved on this device while checking for changes.
    </p>
  );
}

/** The saved run left part way through, as far as the copy here can say. */
function unfinishedRun({ live, position, library: { query } }: Routine): Unfinished | null {
  if (live && !live.saved) return null;
  const plan = query.data?.find((saved) => saved.id === position?.routineId);
  const index = plan && position ? resumeIndex(plan, position) : null;
  return plan && index !== null ? { plan, index } : null;
}

/** `carded`: the card of the routine played last has Resume, so only what it can't say is here. */
export function ResumeRoutine({
  routine,
  disabled = false,
  carded = false,
}: Props & { disabled?: boolean; carded?: boolean }) {
  const { id } = useSignedInUser();
  const {
    position,
    library: { query },
    canStartSaved,
    startSaved,
    forgetPosition,
  } = routine;
  const online = useOnline();
  const { live } = routine;
  const saved = query.data?.find((plan) => plan.id === position?.routineId);
  const checking = online && query.isFetching;
  useLayoutEffect(() => {
    if (online && position && query.data && !checking && !query.isError && !saved) {
      clearPosition(id, position.routineId);
      forgetPosition();
    }
  }, [online, id, position, query.data, query.isError, checking, saved, forgetPosition]);
  // A saved routine keeps its Resume card. A draft has only this to go back by.
  if (live && !live.saved) return <BackToRun run={live} onOpen={routine.reopen} />;
  if (!position || routine.waitingForPlans) return null;
  if (routine.editing && query.isLoadingError) return null;
  const refused = online && query.isError && !routine.usingCachedPlans && (
    <LoadErrorAlert compact onRetry={() => void query.refetch()}>
      Couldn’t check the saved routine.
    </LoadErrorAlert>
  );
  if (!saved) return refused || null;
  const index = resumeIndex(saved, position);
  if (index === null)
    return (
      <>
        {refused}
        <p className="text-sm">
          This routine changed.{' '}
          {routine.editing ? 'Choose a routine below.' : 'Open Routines for the updated list.'}
        </p>
      </>
    );
  if (carded) return refused || null;
  return (
    <div className={`${cardClass} flex flex-wrap items-center gap-2 p-3 text-sm`}>
      <div className="mr-auto min-w-0 basis-full grow wrap-anywhere sm:basis-48">
        {/* A refused check leaves the copy here playable, as a hung one and the list do. */}
        {refused}
        {!routine.editing && routine.usingCachedPlans && <CachedPlansNotice />}
        <p className="text-base font-semibold">{saved.name}</p>
        <p className="text-ink-soft">
          Step {index + 1} of {saved.steps.length} · {saved.steps[index]?.label}
        </p>
      </div>
      <button
        type="button"
        className={primaryButtonClass}
        disabled={disabled || !canStartSaved(saved, index)}
        onClick={() => routine.resume(saved, index)}
      >
        Resume
      </button>
      <button
        type="button"
        className={quietButtonClass}
        disabled={disabled || !canStartSaved(saved, 0)}
        onClick={() => startSaved(saved, 0)}
      >
        Start over
      </button>
    </div>
  );
}

function copyOf(plan: SavedRoutine): SavedRoutine {
  return {
    id: randomUuid(),
    name: ('Copy of ' + plan.name).slice(0, MAX_ROUTINE_NAME),
    revision: 0,
    steps: plan.steps.map((step) => ({ ...step, id: randomUuid() })),
  };
}

export function RoutineLibrary({
  routine,
  current,
  header,
  sessions = [],
}: Props & {
  current: Omit<RoutineStep, 'id'>;
  header?: ReactNode;
  /** Every session read, for where each step's tempo began and is now. */
  sessions?: readonly AnySession[];
}) {
  const {
    steps,
    editor,
    edit,
    setEditor,
    previousWrite,
    library: { query, write, busy, failures, dismissFailure },
    saving,
  } = routine;
  const [deleting, confirmDelete] = useState<SavedRoutine | null>(null);
  const [creating, setCreating] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [loading, setLoading] = useState(false);
  const online = useOnline();
  const writable = online && !!query.data;
  const locked = busy || loading;
  const hasDraft = !!editor || steps.length > 0;
  const plans = query.data ?? [];
  const showDraft = hasDraft || creating || !plans.length;
  const unfinished = unfinishedRun(routine);
  const days = usePlayedRoutines(plans, unfinished?.plan.id ?? null, routine.waitingForPlans);
  if (deleting && !plans.some((plan) => plan.id === deleting.id)) confirmDelete(null);
  const saveField = useRef<HTMLInputElement>(null);
  const submit = useRef<HTMLDivElement>(null);
  const focusWhenReady = useFocusWhenReady();
  const fieldset = useRef<HTMLFieldSetElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const discardButton = useRef<HTMLButtonElement>(null);
  const { id } = useSignedInUser();

  // Close can leave the editor and its draft mounted above this library.
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const editorId = editor?.id;
  useLayoutEffect(() => {
    if (editorId) (pointerIsFine() ? saveField.current : submit.current)?.focus();
  }, [editorId]);

  function focusPlan(id?: string) {
    focusWhenReady(() => {
      const panel = fieldset.current;
      if (!panel || panel.disabled) return null;
      const row = id && panel.querySelector<HTMLElement>(`[data-plan="${CSS.escape(id)}"]`);
      return row || panel.querySelector<HTMLElement>('section');
    });
  }

  function load(plan: SavedRoutine | null) {
    setError('');
    if (conflict && editor) dismissFailure(editor.id);
    setConflict(false);
    confirmDelete(null);
    setCreating(false);
    setDiscarding(false);
    previousWrite.current = null;
    edit(plan);
  }
  function save() {
    if (locked || !editor || !writable || !isOnline() || conflict) return;
    const invalid = validatePlan(editor.name, steps);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError('');
    const plan = writeFor({ ...editor, steps }, previousWrite.current);
    previousWrite.current = plan;
    // The promise, not mutate's callbacks: those go with the page, and a routine left in the
    // middle is offered from every other one.
    write.mutateAsync({ kind: 'save', plan }).then(
      () => {
        // Gone back into meanwhile, the draft is being played: it is put away at the end.
        if (routine.forgetRun(plan.id)) return;
        load(null);
        if (active.current) focusPlan(plan.id);
      },
      (e: unknown) => {
        if (isConflict(e)) setConflict(true);
      },
    );
  }
  async function reload() {
    if (!editor || !writable || locked || !isOnline()) return;
    setLoading(true);
    const fresh = await query.refetch();
    if (!active.current) return;
    setLoading(false);
    const plan = fresh.data?.find((row) => row.id === editor.id);
    if (fresh.isError || !plan)
      setError('Couldn’t reload this routine. Keep the draft or save a copy.');
    else load(plan);
  }
  function remove(plan: SavedRoutine) {
    if (locked || !writable || !isOnline() || hasDraft) return;
    setError('');
    write.mutateAsync({ kind: 'delete', plan }).then(
      () => {
        routine.forgetRun(plan.id);
        // With the routine gone there is nothing for a change to it to be saved in.
        store.discard(plan.id);
        if (routine.position?.routineId === plan.id) {
          clearPosition(id, plan.id);
          routine.forgetPosition();
        }
        if (active.current) focusPlan();
        confirmDelete(null);
      },
      () => confirmDelete(null),
    );
  }
  function discard() {
    load(null);
    focusPlan(editor?.id);
  }

  const discardControls = discarding ? (
    <div
      role="group"
      aria-label="Confirm discard"
      className={`${dangerPanelClass} flex w-full flex-wrap items-center gap-2`}
    >
      <p className="mr-auto">Discard your unsaved changes?</p>
      <button type="button" className={dangerButtonClass} onClick={discard}>
        Discard changes
      </button>
      <button
        type="button"
        ref={cancel}
        className={buttonClass}
        onClick={() => {
          setDiscarding(false);
          focusWhenReady(() => discardButton.current);
        }}
      >
        Cancel
      </button>
    </div>
  ) : (
    <button
      type="button"
      className={quietButtonClass}
      ref={discardButton}
      onClick={() => {
        if (!hasDraft) return discard();
        setDiscarding(true);
        focusWhenReady(() => cancel.current);
      }}
    >
      {hasDraft ? 'Discard draft' : 'Cancel draft'}
    </button>
  );
  const saveControls = (
    <>
      {!online && !plans.length ? (
        <p>Connect to save or edit routines.</p>
      ) : query.data === null ? (
        <p>Routine saving is unavailable. You can still start this draft.</p>
      ) : query.isLoadingError ? (
        <LoadErrorAlert compact onRetry={() => void query.refetch()}>
          Couldn’t load routines.
        </LoadErrorAlert>
      ) : null}
      {editor ? (
        <div className="space-y-1">
          <div ref={submit} tabIndex={-1} className={`${focusRing} flex flex-wrap gap-1`}>
            <input
              ref={saveField}
              className={`${inputClass} min-w-0 basis-full sm:flex-1`}
              maxLength={MAX_ROUTINE_NAME}
              aria-label="Routine name"
              value={editor.name}
              onChange={(event) => {
                setError('');
                setEditor({ ...editor, name: event.currentTarget.value });
              }}
            />
            <button
              type="button"
              className={primaryButtonClass}
              disabled={!writable || !steps.length || conflict}
              onClick={save}
            >
              Save routine
            </button>
            {discardControls}
          </div>
          {conflict && (
            <div>
              <p role="alert">This routine changed on another device. Your draft is still here.</p>
              <button
                type="button"
                className={buttonClass}
                disabled={!writable}
                onClick={() => void reload()}
              >
                Reload routine
              </button>
              <button
                type="button"
                className={buttonClass}
                disabled={!writable}
                onClick={() => load(copyOf({ ...editor, steps }))}
              >
                Save a copy
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {steps.length > 0 && (
            <button
              type="button"
              className={buttonClass}
              disabled={!writable}
              onClick={() =>
                load({
                  id: randomUuid(),
                  name: steps[0]?.label.slice(0, MAX_ROUTINE_NAME) ?? 'Practice',
                  revision: 0,
                  steps,
                })
              }
            >
              Save
            </button>
          )}
          {!!plans.length && discardControls}
        </div>
      )}
      {error && <ErrorAlert>{error}</ErrorAlert>}
    </>
  );
  const { store, snapshot: changes } = useStepChanges();
  const notices = failures.map((failure) => {
    // A change made while playing says its own failure, with a way to save it again.
    if (failure.kind === 'save' && changes.unsaved.some(({ planId }) => planId === failure.id))
      return null;
    if (conflict && editor?.id === failure.id && failure.kind === 'save') return null;
    return (
      <div key={failure.id} className="flex flex-wrap items-center gap-1 wrap-anywhere">
        <ErrorAlert>
          {failure.conflict
            ? `“${failure.name}” changed. Check the updated list before trying to ${failure.kind} it again.`
            : failure.targetGone
              ? `“${failure.name}” wasn’t saved. A song, loop, recording or practice in it was deleted or changed. Remove that step and save again.`
              : failure.drillRefused
                ? `“${failure.name}” wasn’t saved. A drill can’t be saved in a routine yet. The draft still plays as it is.`
                : `Couldn’t confirm the ${failure.kind === 'save' ? 'save' : 'deletion'} of “${failure.name}”. Check the list before trying again.`}
        </ErrorAlert>
        <button
          type="button"
          className={quietButtonClass}
          onClick={() => {
            dismissFailure(failure.id);
            focusPlan(failure.id);
          }}
        >
          Dismiss
        </button>
      </div>
    );
  });

  // Something to play before anything is built; under the drummer's own routines once there are any.
  const readyMade = (
    <section
      aria-label="Ready to play"
      className={`${cardClass} flex flex-wrap items-center gap-2 p-3 text-sm`}
    >
      <div className="mr-auto min-w-0 basis-full grow sm:basis-48">
        <p className={smallHeadingClass}>Ready to play</p>
        <h2 className="text-base font-semibold">{RIFF_TITLE}</h2>
        <p className="text-ink-soft">{RIFF_SUMMARY}</p>
      </div>
      <button
        type="button"
        className={buttonClass}
        aria-label={`Try it: ${RIFF_TITLE}`}
        disabled={!routine.canStartRiff || !!deleting}
        onClick={routine.startRiff}
      >
        Try it
      </button>
    </section>
  );

  return (
    <PlanTransfer
      key={id}
      header={header}
      routine={routine}
      locked={locked || !!deleting}
      create={
        !showDraft && (
          <button
            type="button"
            disabled={locked || !!deleting}
            className={buttonClass}
            onClick={() => {
              setCreating(true);
              focusWhenReady(() => fieldset.current?.querySelector<HTMLElement>('section') ?? null);
            }}
          >
            <Icon name="plus" className="size-4" />
            New routine
          </button>
        )
      }
    >
      <fieldset ref={fieldset} disabled={locked} className="min-w-0 space-y-5">
        <UnsavedChanges
          onDiscard={(planId) => {
            dismissFailure(planId);
            focusPlan(planId);
          }}
        />
        {notices}
        {routine.usingCachedPlans && <CachedPlansNotice />}
        <ResumeRoutine
          routine={routine}
          // Off while the days are checked, as the list is: they can put the card in its place.
          disabled={!!deleting || locked || days.checking}
          carded={!!days.first || days.loading}
        />
        {!plans.length && readyMade}
        {showDraft && (
          // A late list response must not close the song picker after Add song.
          <div
            onClickCapture={() => {
              if (!plans.length && !hasDraft) setCreating(true);
            }}
          >
            <RoutineDraft
              steps={steps}
              current={current}
              onChange={routine.setSteps}
              onStart={routine.startDraft}
              startDisabled={saving || locked}
              saveControls={saveControls}
            />
          </div>
        )}
        {online && (query.isLoading || (plans.length > 0 && days.loading)) && (
          <p role="status">Loading routines…</p>
        )}
        {/* The days decide which is on top, so a first read of them is waited for, a moment at most. */}
        {!!plans.length && !days.loading && (
          <SavedRoutineList
            key={editorId}
            plans={plans}
            played={days.played}
            sessions={sessions}
            first={days.first}
            unfinished={unfinished}
            onResume={routine.resume}
            writable={writable}
            hasDraft={hasDraft || creating}
            canStart={(plan, index) => !days.checking && routine.canStartSaved(plan, index)}
            onStart={routine.startSaved}
            onEdit={load}
            onDuplicate={(plan) => load(copyOf(plan))}
            deletion={{
              plan: deleting,
              cancelRef: cancel,
              request(plan) {
                confirmDelete(plan);
                focusWhenReady(() => cancel.current);
              },
              cancel(planId) {
                confirmDelete(null);
                focusPlan(planId);
              },
              remove,
            }}
          />
        )}
        {!!plans.length && !days.loading && readyMade}
      </fieldset>
    </PlanTransfer>
  );
}
