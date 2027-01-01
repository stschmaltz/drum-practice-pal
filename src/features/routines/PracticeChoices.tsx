import { useLayoutEffect, useRef } from 'react';
import { buttonClass, quietButtonClass, focusRing } from '@/components/styles';
import { LoadErrorAlert } from '@/components/LoadErrorAlert';
import { useFreePractices } from '@/features/freePractice/useFreePractices';
import { waitsForNetwork } from '@/lib/network';

export function PracticeChoices({
  choose,
  cancel,
}: {
  choose: (target: { practiceId: string; label: string }) => void;
  cancel: () => void;
}) {
  const query = useFreePractices(true, { verify: true });
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    panel.current?.focus();
  }, []);
  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label="Match practice"
      className={focusRing + ' space-y-1'}
    >
      <button type="button" className={quietButtonClass} onClick={cancel}>
        Cancel
      </button>
      {query.isLoadingError ? (
        <LoadErrorAlert compact onRetry={() => void query.refetch()}>
          Couldn’t load practices.
        </LoadErrorAlert>
      ) : query.data?.length ? (
        <div className="flex flex-wrap gap-1">
          {query.data.map((p) => (
            <button
              key={p.id}
              type="button"
              className={buttonClass + ' max-w-full wrap-anywhere'}
              onClick={() => choose({ practiceId: p.id, label: p.name })}
            >
              {p.name}
            </button>
          ))}
        </div>
      ) : waitsForNetwork(query) ? (
        <p>Connect to load practices.</p>
      ) : query.isLoading ? (
        <p>Loading practices…</p>
      ) : (
        <p>
          No named practices yet. Leave this open, or use New in Free practice to name an exercise
          before matching it.
        </p>
      )}
    </section>
  );
}
