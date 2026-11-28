import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ErrorAlert } from '@/components/ErrorAlert';
import { Icon } from '@/components/icons';
import { OfflineNote } from '@/components/OfflineNote';
import {
  buttonClass,
  dangerButtonClass,
  dangerPanelClass,
  linkClass,
  quietButtonClass,
} from '@/components/styles';
import {
  hasUnsentWrites,
  hasUnsentWritesAnywhere,
  useHasUnsentWrites,
  useUnsentLines,
} from '@/features/offline/unsentWrites';
import { useSignedInUser } from '@/lib/auth';
import { failureCopy } from '@/lib/errorCopy';
import { isOnline, useOnline } from '@/lib/network';
import { SETTINGS_PATH } from '@/lib/routes';
import { useFocusWhenReady } from '@/lib/useFocusWhenReady';
import { useSignOut } from './useAuthActions';

/** On "Sign out anyway" (button or link), so "Keep waiting" can hand focus back to it. */
const ANYWAY_OPENER = 'data-sign-out-anyway';

/**
 * RequireAuth redirects to /login once the SIGNED_OUT event lands. Signing
 * out empties the device, so it is off while offline and while any write is
 * still on its way (a request that hangs, or one being tried again after the
 * connection dropped it), this tab's or another's (unsentWrites.ts): the
 * user's own sign-out never leaves practice behind unsent.
 *
 * On a connection that reports online and never answers, those writes never
 * land. "Sign out anyway" is the way round: it asks in place, says what
 * hasn't been saved, and only on the confirm signs out and deletes it
 * (`discardUnsentOf`). It is the one place unsent writes are thrown away.
 * Offline it is locked like Sign out itself. `anyway="inSettings"` (the
 * sidebar, too narrow to ask in) links to the Settings page's button instead.
 */
export function SignOutButton({
  className = buttonClass,
  anyway = 'here',
}: {
  className?: string;
  anyway?: 'here' | 'inSettings';
}) {
  const signOut = useSignOut();
  const user = useSignedInUser();
  const queryClient = useQueryClient();
  const online = useOnline();
  const unsent = useHasUnsentWrites(user.id);
  // The question stays until the user answers it, whatever arrives or drops meanwhile:
  // focus is inside it.
  const [asking, setAsking] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const focusWhenReady = useFocusWhenReady();
  // Set at the press: a second press lands before `isPending` has been drawn.
  const confirmed = useRef(false);

  // The opener goes when the writes arrive, with nobody pressing anything. If focus was on
  // it and has fallen to <body>, Sign out, which is on again, takes it.
  const openerHadFocus = useRef(false);
  const openerProps = {
    [ANYWAY_OPENER]: '',
    onFocus: () => {
      openerHadFocus.current = true;
    },
    onBlur: () => {
      openerHadFocus.current = false;
    },
  };
  useEffect(() => {
    if (!openerHadFocus.current) return;
    if (rootRef.current?.querySelector(`[${ANYWAY_OPENER}]`)) return;
    openerHadFocus.current = false;
    // It gave way to the question, which focuses itself.
    if (asking) return;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    rootRef.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
  });

  /** The user's own sign-out: only with nothing unsent, asked at the press. */
  const signOutWithNothingUnsent = () => {
    if (!isOnline()) return;
    // The outbox, which other tabs share, is read asynchronously; asked again after it.
    void hasUnsentWritesAnywhere(queryClient, user.id).then((unsentNow) => {
      if (unsentNow || !isOnline() || hasUnsentWrites(queryClient, user.id)) return;
      signOut.mutate();
    });
  };

  /** The question's confirm, as it read when pressed. */
  const confirmSignOut = (saidWhatIsLost: boolean) => {
    // Everything had arrived, so the button promised no loss: it is the plain sign-out, which
    // refuses if a write has started since. The question then lists it and can be asked again.
    if (!saidWhatIsLost) {
      signOutWithNothingUnsent();
      return;
    }
    // Online only, like Sign out; and once: the button is locked, not gone, while it runs.
    if (!isOnline() || confirmed.current || signOut.isPending) return;
    confirmed.current = true;
    void signOut
      .mutateAsync({ discardUnsentOf: user.id })
      // The failure is `signOut.error`, shown below.
      .catch(() => {})
      .finally(() => {
        confirmed.current = false;
      });
  };

  const keepWaiting = () => {
    if (confirmed.current || signOut.isPending) return;
    setAsking(false);
    // Back to what asked; if the writes have arrived meanwhile, to Sign out, which is on again.
    focusWhenReady(
      () =>
        rootRef.current?.querySelector<HTMLElement>(`[${ANYWAY_OPENER}]`) ??
        rootRef.current?.querySelector<HTMLElement>('button:not(:disabled)') ??
        null,
    );
  };

  return (
    <div ref={rootRef} className="flex flex-col items-start gap-1">
      <button
        type="button"
        className={className}
        disabled={signOut.isPending || !online || unsent}
        onClick={signOutWithNothingUnsent}
      >
        <Icon name="signOut" />
        {signOut.isPending ? 'Signing out…' : 'Sign out'}
      </button>
      {!online ? (
        <OfflineNote>You can sign out once you're back online.</OfflineNote>
      ) : (
        unsent && (
          <OfflineNote>
            Your latest practice or changes are still on their way. You can sign out once they've
            arrived.
          </OfflineNote>
        )
      )}
      {unsent &&
        (anyway === 'inSettings' ? (
          <Link to={SETTINGS_PATH} className={linkClass} {...openerProps}>
            Sign out anyway, in Settings
          </Link>
        ) : (
          !asking && (
            <button
              type="button"
              className={quietButtonClass}
              {...openerProps}
              // Offline it is off like Sign out itself; locked, not gone, as focus may be on it.
              aria-disabled={online ? undefined : true}
              onClick={() => {
                if (!isOnline()) return;
                setAsking(true);
              }}
            >
              Sign out anyway
            </button>
          )
        ))}
      {asking && (
        <SignOutAnywayQuestion
          userId={user.id}
          unsent={unsent}
          online={online}
          signingOut={signOut.isPending}
          onConfirm={() => confirmSignOut(unsent)}
          onKeepWaiting={keepWaiting}
        />
      )}
      {signOut.error && <ErrorAlert>Couldn't sign out. {failureCopy(signOut.error)}</ErrorAlert>}
    </div>
  );
}

/**
 * The question, in place of the button that asked (no modal, as every
 * destructive confirm here). It focuses itself, so it is read out and Tab
 * reaches its buttons. Its buttons are locked with `aria-disabled`, never
 * `disabled`: focus is on one of them when the connection goes or the
 * sign-out starts.
 */
function SignOutAnywayQuestion({
  userId,
  unsent,
  online,
  signingOut,
  onConfirm,
  onKeepWaiting,
}: {
  userId: string;
  unsent: boolean;
  online: boolean;
  signingOut: boolean;
  onConfirm: () => void;
  onKeepWaiting: () => void;
}) {
  const lines = useUnsentLines(userId);
  const groupRef = useRef<HTMLDivElement>(null);
  useEffect(() => groupRef.current?.focus({ preventScroll: true }), []);

  return (
    <div
      ref={groupRef}
      tabIndex={-1}
      role="group"
      aria-label="Sign out anyway"
      className={`${dangerPanelClass} flex flex-col gap-2 focus:outline-none`}
    >
      {unsent ? (
        <>
          <p className="text-ink">
            These haven't reached the server yet. If you sign out now they are deleted from this
            device and can't be got back:
          </p>
          <ul className="list-disc pl-5 text-ink">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-ink">Everything has arrived now, so signing out loses nothing.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={dangerButtonClass}
          aria-disabled={!online || signingOut ? true : undefined}
          onClick={onConfirm}
        >
          {signingOut ? 'Signing out…' : unsent ? 'Sign out and lose them' : 'Sign out'}
        </button>
        <button
          type="button"
          className={buttonClass}
          aria-disabled={signingOut ? true : undefined}
          onClick={onKeepWaiting}
        >
          {unsent ? 'Keep waiting' : 'Stay signed in'}
        </button>
      </div>
    </div>
  );
}
