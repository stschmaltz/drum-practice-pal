import { Icon } from '@/components/icons';
import { OfflineNote } from '@/components/OfflineNote';
import { buttonClass } from '@/components/styles';
import { isOnline, useOnline } from '@/lib/network';
import { addPracticeAttributes } from './outsideFocus';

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
