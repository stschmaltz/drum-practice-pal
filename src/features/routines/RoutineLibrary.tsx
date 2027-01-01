import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import {
  buttonClass,
  quietButtonClass,
  primaryButtonClass,
  inputClass,
  dangerButtonClass,
  cardClass,
  focusRing,
} from '@/components/styles';
import { ErrorAlert } from '@/components/ErrorAlert';
import { LoadErrorAlert } from '@/components/LoadErrorAlert';
import { useFocusWhenReady } from '@/lib/useFocusWhenReady';
import { randomUuid } from '@/lib/randomUuid';
import { useOnline, isOnline } from '@/lib/network';
import { useSignedInUser } from '@/lib/auth';
import { pointerIsFine } from '@/lib/pointer';
import type { RoutineStep } from './routine';
import { PlanTransfer } from './PlanTransfer';
import { RoutineDraft } from './RoutineDraft';
import {
  resumeIndex,
  validatePlan,
  planSummary,
  routineHints,
  MAX_ROUTINE_NAME,
  type SavedRoutine,
  type RoutineWrite,
} from './savedRoutine';
import { isConflict } from './routinesApi';
import { clearPosition } from './routinePosition';
import type { useRoutine } from './useRoutine';

type Routine = ReturnType<typeof useRoutine>;
type Props = { routine: Routine };

export function ResumeRoutine({ routine }: Props) {
  const { id } = useSignedInUser();
  const {
    position,
    library: { query },
    saving,
    startSaved,
    forgetPosition,
  } = routine;
  const online = useOnline();
  const saved = query.data?.find((plan) => plan.id === position?.routineId);
  const checking = online && query.isFetching;
  useLayoutEffect(() => {
    if (online && position && query.data && !checking && !query.isError && !saved) {
      clearPosition(id, position.routineId);
      forgetPosition();
    }
  }, [online, id, position, query.data, query.isError, checking, saved, forgetPosition]);
  if (!position || checking) return null;
  // A failed refresh leaves the plan already on this device playable, as offline.
  if (online && query.isError && !saved)
    return (
      <LoadErrorAlert compact onRetry={() => void query.refetch()}>
        Couldn’t check the saved routine.
      </LoadErrorAlert>
    );
  if (!saved) return null;
  const index = resumeIndex(saved, position);
  if (index === null)
    return <p className="text-sm">This routine changed. Open Routines for the updated list.</p>;
  return (
    <div className="flex flex-wrap items-center gap-1 text-sm">
      <span className="mr-auto min-w-0 truncate">
        {saved.name} · {index + 1}/{saved.steps.length}
      </span>
      <button
        type="button"
        className={primaryButtonClass}
        disabled={saving}
        onClick={() => startSaved(saved, index)}
      >
        Resume
      </button>
      <button
        type="button"
        className={quietButtonClass}
        disabled={saving}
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

// A lost response can leave a committed save. Retry the same draft with the original write ID.
function writeFor(draft: SavedRoutine, previous: RoutineWrite | null): RoutineWrite {
  const unchanged =
    previous &&
    previous.id === draft.id &&
    previous.name === draft.name &&
    JSON.stringify(previous.steps) === JSON.stringify(draft.steps);
  return { ...draft, writeId: unchanged ? previous.writeId : randomUuid() };
}

export function RoutineLibrary({ routine, current }: Props & { current: Omit<RoutineStep, 'id'> }) {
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
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [loading, setLoading] = useState(false);
  const online = useOnline();
  const writable = online && !!query.data;
  const locked = busy || loading;
  const saveField = useRef<HTMLInputElement>(null);
  const submit = useRef<HTMLDivElement>(null);
  const focusWhenReady = useFocusWhenReady();
  const fieldset = useRef<HTMLFieldSetElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const { id } = useSignedInUser();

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
    write.mutate(
      { kind: 'save', plan },
      {
        onSuccess: () => {
          load(null);
          focusPlan(plan.id);
        },
        onError: (e) => {
          if (isConflict(e)) setConflict(true);
        },
      },
    );
  }
  async function reload() {
    if (!editor || !writable || locked || !isOnline()) return;
    setLoading(true);
    const fresh = await query.refetch();
    setLoading(false);
    const plan = fresh.data?.find((row) => row.id === editor.id);
    if (fresh.isError || !plan)
      setError('Couldn’t reload this routine. Keep the draft or save a copy.');
    else load(plan);
  }
  function remove(plan: SavedRoutine) {
    if (locked || !writable || !isOnline()) return;
    setError('');
    write.mutate(
      { kind: 'delete', plan },
      {
        onSuccess: () => {
          if (routine.position?.routineId === plan.id) {
            clearPosition(id, plan.id);
            routine.forgetPosition();
          }
          if (editor?.id === plan.id) load(null);
          focusPlan();
          confirmDelete(null);
        },
        onError: () => confirmDelete(null),
      },
    );
  }
  const saveControls = (
    <>
      {!online ? (
        <p>Connect to save or edit routines. Cached routines can still play.</p>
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
              className={`${inputClass} min-w-0 flex-1`}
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
            <button
              type="button"
              className={quietButtonClass}
              onClick={() => {
                load(null);
                focusPlan(editor.id);
              }}
            >
              Discard draft
            </button>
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
        steps.length > 0 && (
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
        )
      )}
      {error && <ErrorAlert>{error}</ErrorAlert>}
      {failures.map((failure) => {
        if (conflict && editor?.id === failure.id && failure.kind === 'save') return null;
        return (
          <div key={failure.id} className="flex flex-wrap items-center gap-1 wrap-anywhere">
            <ErrorAlert>
              {failure.conflict
                ? `“${failure.name}” changed. Check the updated list before trying to ${failure.kind} it again.`
                : failure.targetGone
                  ? `“${failure.name}” wasn’t saved. A song, loop, recording or practice in it was deleted or changed. Remove that step and save again.`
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
      })}
    </>
  );
  return (
    <PlanTransfer key={id} routine={routine} locked={locked || !!deleting}>
      <fieldset ref={fieldset} disabled={locked} className="min-w-0 space-y-2">
        <RoutineDraft
          steps={steps}
          current={current}
          onChange={routine.setSteps}
          onStart={() => routine.enter(0)}
          startDisabled={saving || locked}
          onClose={routine.close}
          saveControls={saveControls}
        />
        {!!query.data?.length && (
          <SavedRoutineList
            plans={query.data}
            writable={writable}
            startDisabled={saving || (online && query.isFetching)}
            onStart={(plan) => routine.startSaved(plan, 0)}
            load={load}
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
      </fieldset>
    </PlanTransfer>
  );
}

interface SavedRoutineListProps {
  plans: readonly SavedRoutine[];
  writable: boolean;
  startDisabled: boolean;
  onStart: (plan: SavedRoutine) => void;
  load: (plan: SavedRoutine) => void;
  deletion: {
    // Keep the revision the user chose even if a refetch replaces the displayed row.
    plan: SavedRoutine | null;
    cancelRef: RefObject<HTMLButtonElement | null>;
    request: (plan: SavedRoutine) => void;
    cancel: (planId: string) => void;
    remove: (plan: SavedRoutine) => void;
  };
}

function SavedRoutineList({
  plans,
  writable,
  startDisabled,
  onStart,
  load,
  deletion,
}: SavedRoutineListProps) {
  const hints = routineHints(plans);
  const deleting = deletion.plan;
  return (
    <section aria-label="Saved routines" className={`${cardClass} min-w-0 space-y-1 p-2 text-sm`}>
      <h2 className="font-semibold">Saved routines</h2>
      {plans.map((plan) => {
        const hint = hints.get(plan.id);
        const description = hint ? `routine-detail-${plan.id}` : undefined;
        return (
          <div
            key={plan.id}
            className="flex flex-wrap items-center gap-1 border-t border-line py-1"
          >
            <div data-plan={plan.id} tabIndex={-1} className={`${focusRing} mr-auto min-w-0`}>
              <button
                type="button"
                aria-describedby={description}
                disabled={startDisabled}
                className={`${buttonClass} text-left wrap-anywhere`}
                onClick={() => onStart(plan)}
              >
                {plan.name}
              </button>
              <p className="text-ink-soft">{planSummary(plan.steps)}</p>
              {hint && (
                <p className="wrap-anywhere" id={description}>
                  {hint}
                </p>
              )}
            </div>
            {deleting?.id === plan.id ? (
              <div role="group" aria-label="Confirm deletion" className="min-w-0 wrap-anywhere">
                <p>Delete {plan.name}? Your music and practice history stay.</p>
                {hint && <p>{hint}</p>}
                <button
                  type="button"
                  aria-describedby={description}
                  className={dangerButtonClass}
                  disabled={!writable}
                  onClick={() => deletion.remove(deleting)}
                >
                  Delete routine
                </button>
                <button
                  type="button"
                  ref={deletion.cancelRef}
                  className={buttonClass}
                  onClick={() => deletion.cancel(plan.id)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!writable}
                  aria-describedby={description}
                  className={quietButtonClass}
                  onClick={() => load(plan)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={!writable}
                  aria-describedby={description}
                  className={quietButtonClass}
                  onClick={() => load(copyOf(plan))}
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  disabled={!writable}
                  aria-describedby={description}
                  className={quietButtonClass}
                  onClick={() => deletion.request(plan)}
                >
                  Delete
                </button>
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
