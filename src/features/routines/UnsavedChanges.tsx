import { buttonClass, quietButtonClass } from '@/components/styles';
import { useOnline } from '@/lib/network';
import { leftCopy } from './stepChangeCopy';
import { canRetry } from './stepChanges';
import { useStepChanges } from './useStepChanges';

/** Changes made while playing that their routines never got. Each stays until saved or let go. */
export function UnsavedChanges({ onDiscard }: { onDiscard: (planId: string) => void }) {
  const { store, snapshot } = useStepChanges();
  const online = useOnline();
  return (
    <div role="status" className={snapshot.unsaved.length ? 'space-y-2' : 'sr-only'}>
      {snapshot.unsaved.map((change, index) => (
        <div
          key={`${change.planId} ${index}`}
          className="flex flex-wrap items-center gap-2 rounded-control border border-line bg-surface p-3 text-sm"
        >
          <p className="min-w-0 flex-1 basis-60 wrap-anywhere">{leftCopy(change, online)}</p>
          {online && canRetry(change) && (
            <button
              type="button"
              className={buttonClass}
              onClick={() => store.retryPlan(change.planId)}
            >
              Save again
            </button>
          )}
          <button
            type="button"
            className={quietButtonClass}
            onClick={() => {
              store.discard(change.planId);
              onDiscard(change.planId);
            }}
          >
            Discard
          </button>
        </div>
      ))}
    </div>
  );
}
