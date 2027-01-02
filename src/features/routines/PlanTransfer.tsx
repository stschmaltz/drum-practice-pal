import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  buttonClass,
  quietButtonClass,
  primaryButtonClass,
  focusRing,
  cardClass,
} from '@/components/styles';
import { ErrorAlert } from '@/components/ErrorAlert';
import { LoadErrorAlert } from '@/components/LoadErrorAlert';
import { useSignedInUser } from '@/lib/auth';
import { isOnline, useOnline } from '@/lib/network';
import { readImport, rememberImport, type ImportProgress } from './importProgress';
import {
  MAX_PLAN_BYTES,
  parsePortablePlan,
  PortableError,
  type PortablePlan,
} from './portablePlan';
import { isConflict, isDrillRefused } from './routinesApi';
import type { RoutineWrite } from './savedRoutine';
import { ExportPlans } from './ExportPlans';
import type { useRoutine } from './useRoutine';
import { ImportPreview } from './ImportPreview';

type Props = {
  routine: ReturnType<typeof useRoutine>;
  children: ReactNode;
  create?: ReactNode;
  header?: ReactNode;
  locked: boolean;
};

type View =
  | { mode: 'export' }
  | { mode: 'preview'; plan: PortablePlan }
  | { mode: 'progress'; batch: ImportProgress };

export function PlanTransfer({ routine, children, locked, create, header }: Props) {
  const { id } = useSignedInUser();
  const online = useOnline();
  const hint = useId();
  const { query, write, dismissFailure } = routine.library;
  const [view, show] = useState<View | null>(() => {
    const batch = readImport(id);
    return batch ? { mode: 'progress', batch } : null;
  });
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [remembered, setRemembered] = useState(true);
  const [drillRefused, setDrillRefused] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const restoring = useRef(false);
  const active = useRef(false);
  const working = useRef(false);
  const busy = locked || routine.saving || saving || reading;
  const canSave = online && !!query.data && !query.isError && !query.isFetching && !busy;
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (restoring.current) {
      restoring.current = false;
      top.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
      top.current?.scrollIntoView?.({ block: 'start' });
    } else {
      panel.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView?.({ block: 'start' });
    }
  }, [view?.mode]);

  async function read(file: File) {
    if (working.current || busy) return;
    setError('');
    if (file.size > MAX_PLAN_BYTES) {
      setError('Use a plan of at most 512 KiB.');
      return;
    }
    working.current = true;
    setReading(true);
    try {
      const bytes = await file.arrayBuffer();
      if (!active.current) return;
      const plan = parsePortablePlan(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      show({ mode: 'preview', plan });
    } catch (problem) {
      if (active.current)
        setError(
          problem instanceof PortableError
            ? problem.reason
            : 'Couldn’t read this file. Choose a UTF-8 JSON plan.',
        );
    } finally {
      working.current = false;
      if (active.current) setReading(false);
    }
  }

  function recordProgress(batch: ImportProgress) {
    setRemembered(rememberImport(id, batch));
    show({ mode: 'progress', batch });
  }

  async function save(batch: ImportProgress) {
    if (batch.failure || !canSave || working.current || !isOnline()) return;
    working.current = true;
    setSaving(true);
    setDrillRefused(false);
    recordProgress(batch);
    let completed = batch.completed;
    try {
      while (completed < batch.writes.length) {
        if (!active.current || !isOnline()) break;
        const plan = batch.writes[completed]!;
        try {
          await write.mutateAsync({ kind: 'save', plan });
        } catch (error) {
          // A new copy can only conflict with itself: an earlier try saved it, the
          // answer was lost and another device has edited it since. Keep that edit.
          if (!isConflict(error)) throw error;
          dismissFailure(plan.id);
        }
        if (!active.current) return;
        completed++;
        recordProgress({ ...batch, completed });
      }
    } catch (error) {
      if (active.current)
        setDrillRefused(isDrillRefused(error, batch.writes[completed]?.steps ?? []));
      // Only a known foreign-key rejection requires new matches. A lost
      // response might already be committed and needs the original IDs.
      if (
        active.current &&
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === '23503'
      ) {
        recordProgress({ ...batch, completed, failure: 'missing-target' });
      }
    } finally {
      working.current = false;
      if (active.current) setSaving(false);
    }
  }

  function close() {
    if (busy || working.current) return;
    if (view?.mode === 'progress') {
      const outstanding = view.batch.writes[view.batch.completed];
      if (outstanding) dismissFailure(outstanding.id);
      rememberImport(id, null);
    }
    restoring.current = true;
    show(null);
  }

  const hasPlans = !!query.data?.length;
  // Keyed, so the file input is moved and not made again if the list lands while its picker is open.
  const tools = (
    <div key="tools" className={hasPlans ? 'pb-4' : 'pt-5'}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {create && <div inert={reading}>{create}</div>}
        <label
          className={
            quietButtonClass +
            ' cursor-pointer focus-within:outline-2 focus-within:outline-focus' +
            (hasPlans ? '' : ' -ml-3')
          }
        >
          Import a plan file
          <input
            type="file"
            aria-describedby={hasPlans ? undefined : hint}
            accept=".json,application/json"
            onKeyDown={(event) => {
              if (event.key === ' ') event.stopPropagation();
            }}
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (file) void read(file);
            }}
          />
        </label>
        {!!query.data?.length && (
          <button
            type="button"
            disabled={busy}
            className={quietButtonClass}
            onClick={() => {
              setError('');
              show({ mode: 'export' });
            }}
          >
            Export
          </button>
        )}
        {reading && <span role="status">Reading plan…</span>}
      </div>
      {!hasPlans && (
        <p id={hint} className="text-sm text-ink-soft">
          Already have a plan from a teacher or an AI assistant? Bring it in as a .json file. One
          routine can be played for a week, so it needs only a few to repeat, not one for each day.
        </p>
      )}
      {error && <ErrorAlert>{error}</ErrorAlert>}
    </div>
  );
  const body = (
    <div key="body" inert={reading}>
      {children}
    </div>
  );

  if (!view)
    return (
      <>
        {header && (
          <div ref={top} inert={reading}>
            {header}
          </div>
        )}
        {hasPlans ? [tools, body] : [body, tools]}
      </>
    );

  return (
    <section
      onKeyDown={(event) => {
        if (event.key === ' ' && event.target instanceof HTMLInputElement) event.stopPropagation();
      }}
      aria-label={view.mode === 'export' ? 'Export routines' : 'Import routines'}
      ref={panel}
      tabIndex={-1}
      className={cardClass + ' ' + focusRing + ' space-y-4 p-4 text-sm wrap-anywhere sm:p-5'}
    >
      {view.mode === 'export' ? (
        <ExportPlans plans={query.data ?? []} close={close} />
      ) : (
        <>
          <h1 className="text-xl font-bold tracking-tight">Import routines</h1>
          {!online ? (
            <p>Connect to save routines. You can preview the plan offline.</p>
          ) : query.isError ? (
            <LoadErrorAlert compact onRetry={() => void query.refetch()}>
              Couldn’t load routines.
            </LoadErrorAlert>
          ) : query.data === null ? (
            <p>Saving is unavailable. You can preview the plan.</p>
          ) : !saving && query.isFetching ? (
            <p>Checking saved routines…</p>
          ) : null}
          {view.mode === 'preview' ? (
            <ImportPreview
              plan={view.plan}
              saved={query.data ?? []}
              canSave={canSave}
              close={close}
              onSave={(writes: RoutineWrite[]) => void save({ writes, completed: 0 })}
            />
          ) : (
            <ImportStatus
              batch={view.batch}
              busy={busy}
              canSave={canSave}
              remembered={remembered}
              drillRefused={drillRefused}
              close={close}
              retry={() => void save(view.batch)}
            />
          )}
        </>
      )}
    </section>
  );
}

function ImportStatus({
  batch,
  busy,
  canSave,
  remembered,
  drillRefused,
  close,
  retry,
}: {
  batch: ImportProgress;
  busy: boolean;
  canSave: boolean;
  remembered: boolean;
  drillRefused: boolean;
  close: () => void;
  retry: () => void;
}) {
  const { completed, writes } = batch;
  const done = completed === writes.length;
  return (
    <>
      <p role="status" className="text-lg font-semibold tabular-nums">
        {completed} of {writes.length} saved
      </p>
      {!done && !busy && (
        <ErrorAlert>
          {batch.failure === 'missing-target'
            ? 'A matched item is no longer available. Stop importing, reopen the file and select only the unsaved routines. Rematch the missing item or leave it open.'
            : drillRefused
              ? 'A drill can’t be saved in a routine yet. Retry later: nothing is saved twice.'
              : 'Import interrupted. Retry to confirm the remaining routines without making duplicate copies.'}
        </ErrorAlert>
      )}
      {!remembered && !done && !batch.failure && (
        <p>Keep this page open. This browser can’t keep the retry after a reload.</p>
      )}
      <div className="flex flex-wrap gap-1">
        {!done && !batch.failure && (
          <button type="button" className={primaryButtonClass} disabled={!canSave} onClick={retry}>
            Retry remaining
          </button>
        )}
        <button
          type="button"
          className={done ? primaryButtonClass : buttonClass}
          disabled={busy}
          onClick={close}
        >
          {done ? 'Done' : 'Stop importing'}
        </button>
      </div>
      <ol className="divide-y divide-line">
        {writes.map((plan, i) => (
          <li key={plan.id} className="py-2 text-ink-soft">
            {i + 1}. {plan.name} ·{' '}
            {i < completed ? 'Saved' : i === completed && busy ? 'Saving…' : 'Unconfirmed'}
          </li>
        ))}
      </ol>
    </>
  );
}
