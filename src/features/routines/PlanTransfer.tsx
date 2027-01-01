import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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
  serializePortablePlan,
  type PortablePlan,
} from './portablePlan';
import { planSummary, routineHints, type RoutineWrite, type SavedRoutine } from './savedRoutine';
import type { useRoutine } from './useRoutine';
import { ImportPreview } from './ImportPreview';

type Props = {
  routine: ReturnType<typeof useRoutine>;
  children: ReactNode;
  locked: boolean;
};

type View =
  | { mode: 'export' }
  | { mode: 'preview'; plan: PortablePlan }
  | { mode: 'progress'; batch: ImportProgress };

export function PlanTransfer({ routine, children, locked }: Props) {
  const { id } = useSignedInUser();
  const online = useOnline();
  const { query, write, dismissFailure } = routine.library;
  const [view, show] = useState<View | null>(() => {
    const batch = readImport(id);
    return batch ? { mode: 'progress', batch } : null;
  });
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [remembered, setRemembered] = useState(true);
  const panel = useRef<HTMLElement>(null);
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
    panel.current?.focus();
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

  function progress(batch: ImportProgress) {
    setRemembered(rememberImport(id, batch));
    show({ mode: 'progress', batch });
  }

  async function save(batch: ImportProgress) {
    if (!canSave || working.current || !isOnline()) return;
    working.current = true;
    setSaving(true);
    progress(batch);
    try {
      for (let i = batch.completed; i < batch.writes.length; i++) {
        if (!active.current || !isOnline()) break;
        const plan = batch.writes[i]!;
        await write.mutateAsync({ kind: 'save', plan });
        if (!active.current) return;
        progress({ ...batch, completed: i + 1 });
      }
    } catch {
      // A lost response might already be committed. The next attempt must
      // send exactly the same ID, steps and write ID for this routine.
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
    show(null);
  }

  if (!view)
    return (
      <>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label
            className={
              buttonClass + ' cursor-pointer focus-within:outline-2 focus-within:outline-focus'
            }
          >
            Import
            <input
              type="file"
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
          <button
            type="button"
            disabled={busy || !query.data?.length}
            className={quietButtonClass}
            onClick={() => {
              setError('');
              show({ mode: 'export' });
            }}
          >
            Export
          </button>
          {reading && <span role="status">Reading plan…</span>}
        </div>
        {error && <ErrorAlert>{error}</ErrorAlert>}
        <div inert={reading}>{children}</div>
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
      className={cardClass + ' ' + focusRing + ' space-y-3 p-3 text-sm wrap-anywhere'}
    >
      {view.mode === 'export' ? (
        <ExportPlans plans={query.data ?? []} close={close} />
      ) : (
        <>
          <h2 className="text-base font-semibold">Import routines</h2>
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
            <Progress
              batch={view.batch}
              busy={busy}
              canSave={canSave}
              remembered={remembered}
              close={close}
              retry={() => void save(view.batch)}
            />
          )}
        </>
      )}
    </section>
  );
}

function Progress({
  batch,
  busy,
  canSave,
  remembered,
  close,
  retry,
}: {
  batch: ImportProgress;
  busy: boolean;
  canSave: boolean;
  remembered: boolean;
  close: () => void;
  retry: () => void;
}) {
  const { completed, writes } = batch;
  const done = completed === writes.length;
  return (
    <>
      <p role="status">
        {completed} of {writes.length} saved
      </p>
      <ol className="space-y-1">
        {writes.map((plan, i) => (
          <li key={plan.id}>
            {i + 1}. {plan.name} ·{' '}
            {i < completed ? 'Saved' : i === completed && busy ? 'Saving…' : 'Unconfirmed'}
          </li>
        ))}
      </ol>
      {!done && !busy && (
        <ErrorAlert>
          Import interrupted. Retry to confirm the remaining routines without making duplicate
          copies.
        </ErrorAlert>
      )}
      {!remembered && !done && (
        <p>Keep this page open. This browser can’t keep the retry after a reload.</p>
      )}
      <div className="flex flex-wrap gap-1">
        {!done && (
          <button type="button" className={primaryButtonClass} disabled={!canSave} onClick={retry}>
            Retry remaining
          </button>
        )}
        <button type="button" className={buttonClass} disabled={busy} onClick={close}>
          {done ? 'Done' : 'Stop importing'}
        </button>
      </div>
    </>
  );
}

function ExportPlans({ plans, close }: { plans: readonly SavedRoutine[]; close: () => void }) {
  const [chosen, choose] = useState(() => new Set(plans.map((p) => p.id)));
  const [error, setError] = useState('');
  const selected = plans.filter((p) => chosen.has(p.id));
  const hints = routineHints(plans);
  function download() {
    if (!selected.length) return;
    try {
      const text = serializePortablePlan(selected);
      const link = document.createElement('a');
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      try {
        link.href = url;
        link.download = 'practice-plan.json';
        link.click();
        setError('');
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (problem) {
      setError(
        problem instanceof PortableError
          ? problem.reason
          : 'Couldn’t download the selected routines.',
      );
    }
  }
  return (
    <>
      <h2 className="text-base font-semibold">Export routines</h2>
      <p>
        The file includes names, labels and instructions. Check these for personal details before
        sharing. It excludes your music, account and practice history.
      </p>
      {plans.map((plan) => (
        <label className="flex min-h-touch cursor-pointer items-center gap-2" key={plan.id}>
          <input
            type="checkbox"
            aria-label={plan.name}
            checked={chosen.has(plan.id)}
            onChange={(e) => {
              const next = new Set(chosen);
              if (e.currentTarget.checked) next.add(plan.id);
              else next.delete(plan.id);
              choose(next);
              setError('');
            }}
          />
          <span>
            {plan.name} · {planSummary(plan.steps)} {hints.get(plan.id)}
          </span>
        </label>
      ))}
      {error && <ErrorAlert>{error}</ErrorAlert>}
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          className={primaryButtonClass}
          disabled={!selected.length}
          onClick={download}
        >
          Download JSON
        </button>
        <button type="button" className={quietButtonClass} onClick={close}>
          Cancel
        </button>
      </div>
    </>
  );
}
