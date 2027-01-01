import { useState } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { primaryButtonClass, quietButtonClass } from '@/components/styles';
import { PortableError, serializePortablePlan } from './portablePlan';
import { planSummary, routineHints, type SavedRoutine } from './savedRoutine';

function downloadPlan(text: string) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  try {
    link.href = url;
    link.download = 'practice-plan.json';
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function ExportPlans({
  plans,
  close,
}: {
  plans: readonly SavedRoutine[];
  close: () => void;
}) {
  const [chosen, choose] = useState(() => new Set(plans.map((plan) => plan.id)));
  const [error, setError] = useState('');
  const selected = plans.filter((plan) => chosen.has(plan.id));
  const hints = routineHints(plans);
  function download() {
    if (!selected.length) return;
    try {
      downloadPlan(serializePortablePlan(selected));
      setError('');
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
