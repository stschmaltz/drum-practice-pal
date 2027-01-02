import { Icon } from '@/components/icons';
import { focusRing } from '@/components/styles';
import type { RunMemory } from './trail';
import { useStepChanges } from './useStepChanges';
import { describeRun, useRoutineVisit } from './visit';

/** On a page looked at in the middle of a routine: the way back to its step, paused. */
export function BackToRoutine() {
  const navigation = useRoutineVisit();
  const live = navigation?.live;
  if (!live || navigation.visit) return null;
  return <BackToRun run={live} onOpen={() => navigation.open(live.index)} className="mb-4" />;
}

/** One slim line in the page's own flow, so it is never over anything. */
export function BackToRun({
  run,
  onOpen,
  className = '',
}: {
  run: RunMemory;
  onOpen: () => void;
  className?: string;
}) {
  const { snapshot } = useStepChanges();
  const { name, step } = describeRun(run, snapshot);
  return (
    <button
      type="button"
      title={`${name} · ${step}`}
      className={`flex min-h-touch w-full items-center gap-2 rounded-control border border-line bg-surface px-3 text-left text-sm hover:bg-raised ${focusRing} ${className}`}
      onClick={onOpen}
    >
      <Icon name="calendar" className="size-5 shrink-0 text-brand" />
      <span className="shrink-0 font-semibold">Back to routine</span>
      <span className="min-w-0 truncate text-ink-soft">
        {name} · {step}
      </span>
    </button>
  );
}
