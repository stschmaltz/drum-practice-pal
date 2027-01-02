import { buttonClass } from '@/components/styles';
import { useOnline } from '@/lib/network';
import { canRetry } from './stepChanges';
import { changeMark, unsavedCopy } from './stepChangeCopy';
import { useStepChanges } from './useStepChanges';

/**
 * Said whichever step is on: a save can be refused after the drummer has moved on. The
 * sticky bar over a playing score has no room for it, so there it is only heard until a pause.
 */
export function StepSaveNotice({ stepId, compact = false }: { stepId: string; compact?: boolean }) {
  const { store, snapshot } = useStepChanges();
  const online = useOnline();
  const copy = unsavedCopy(
    online && snapshot.problem === 'offline' ? { ...snapshot, problem: 'failed' } : snapshot,
    stepId,
  );
  const mark = changeMark(snapshot, stepId);
  return (
    <div
      className={
        copy && !compact
          ? 'flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-control bg-canvas px-3 py-1.5 text-ink-soft'
          : 'sr-only'
      }
    >
      {/* There, empty, from the step's start, so that what arrives is heard. */}
      <p role="status" data-testid="step-change" className="min-w-0 flex-1 basis-40 wrap-anywhere">
        {copy || mark}
      </p>
      {copy && !compact && online && canRetry(snapshot) && (
        <button type="button" className={`${buttonClass} px-3!`} onClick={() => store.retry()}>
          Save again
        </button>
      )}
    </div>
  );
}
