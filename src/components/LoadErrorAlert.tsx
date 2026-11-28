import type { ReactNode } from 'react';
import { useRecoveringToken } from '@/lib/tokenRecoverySignal';
import { Icon } from './icons';
import { LoadingLine } from './StatusMessages';
import { buttonClass, dangerCardClass, inlineIconClass } from './styles';

/**
 * A first load that failed, with a way to read again. For `isLoadingError`
 * only: a failed background refetch keeps what is already on show.
 *
 * While a refresh for a refused access token is out (tokenRecoverySignal.ts)
 * it draws a loading line instead: the read is about to be sent again with a
 * new token, or the user taken to sign in, and until then the alert would ask
 * them to do something they needn't (20 batch 6, QA issue 3). Here, not in
 * each screen, so every failed first load behaves the same.
 */
export function LoadErrorAlert({
  children,
  onRetry,
  compact = false,
}: {
  children: ReactNode;
  onRetry: () => void;
  /** Smaller text and gap, for a failure inside a list item. */
  compact?: boolean;
}) {
  const recovering = useRecoveringToken();
  if (recovering) return <LoadingLine small={compact}>Loading…</LoadingLine>;
  return (
    <div
      role="alert"
      className={`flex flex-col items-start ${dangerCardClass} ${
        compact ? 'gap-2 p-3' : 'gap-3 p-4'
      }`}
    >
      <p className={`text-danger ${compact ? 'text-sm' : ''}`}>
        <Icon name="alert" className={`${inlineIconClass} ${compact ? 'size-4' : 'size-5'}`} />
        {children}
      </p>
      <button type="button" className={buttonClass} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}
