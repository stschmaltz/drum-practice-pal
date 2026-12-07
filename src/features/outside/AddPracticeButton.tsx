import { ErrorAlert } from '@/components/ErrorAlert';
import { Icon } from '@/components/icons';
import { OfflineNote } from '@/components/OfflineNote';
import { buttonClass, quietButtonClass } from '@/components/styles';
import { failureCopy } from '@/lib/errorCopy';
import { isOnline, useOnline } from '@/lib/network';
import { addPracticeAttributes, findAddPractice } from './outsideFocus';
import { useOutsideAdds } from './useOutsidePractice';

/**
 * Opens "Add practice" (Unit 22): one quiet button on the Stats page, beside
 * the Period choice, and in its empty state. Online only: off offline, with a
 * note saying why.
 */
export function AddPracticeButton({ onOpen }: { onOpen: () => void }) {
  const online = useOnline();
  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        className={buttonClass}
        disabled={!online}
        onClick={() => {
          if (isOnline()) onOpen();
        }}
        {...addPracticeAttributes}
      >
        <Icon name="plus" />
        Add practice
      </button>
      {!online && <OfflineNote>Adding practice needs a connection.</OfflineNote>}
    </div>
  );
}

/**
 * An add whose form has gone (the page was left while it saved, 22 Review):
 * a line while it is still on its way, and its failure, with Dismiss, once it
 * has failed. Drawn beside "Add practice" while no form is open; the form says
 * its own. Nothing when there is nothing to say.
 */
export function AddPracticeOutcome() {
  const adds = useOutsideAdds();
  if (adds.error !== null) {
    return (
      <div className="flex flex-wrap items-center gap-x-3">
        <ErrorAlert>Couldn't add the practice. {failureCopy(adds.error)}</ErrorAlert>
        <button
          type="button"
          className={quietButtonClass}
          onClick={() => {
            // Dismiss leaves with the message: "Add practice", beside it, takes focus first.
            findAddPractice()?.focus();
            adds.forgetFailure();
          }}
        >
          Dismiss<span className="sr-only"> the message about the practice you added</span>
        </button>
      </div>
    );
  }
  if (adds.saving) {
    return (
      <p role="status" className="text-sm text-ink-soft">
        Saving the practice you added…
      </p>
    );
  }
  return null;
}
