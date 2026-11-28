import { useEffect, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { ErrorAlert } from '@/components/ErrorAlert';
import { Icon } from '@/components/icons';
import { OfflineNote } from '@/components/OfflineNote';
import {
  buttonClass,
  cardClass,
  dangerButtonClass,
  dangerPanelClass,
  linkClass,
  quietButtonClass,
} from '@/components/styles';
import {
  hasUnsentWrites,
  hasUnsentWritesAnywhere,
  useHasUnsentWrites,
  useUnsentSummary,
} from '@/features/offline/unsentWrites';
import { useSignedInUser } from '@/lib/auth';
import { failureCopy } from '@/lib/errorCopy';
import { isOnline, useOnline } from '@/lib/network';
import { SETTINGS_PATH, SIGN_OUT_ANYWAY_STATE, asksForSignOutAnyway } from '@/lib/routes';
import { FOCUS_WAIT_MS, useFocusWhenReady } from '@/lib/useFocusWhenReady';
import { useSignOut } from './useAuthActions';

/** On "Sign out anyway" (button or link), so "Keep waiting" can hand focus back to it. */
const ANYWAY_OPENER = 'data-sign-out-anyway';
/** On the question, so the sidebar's link can land on it when it is already open. */
const ANYWAY_QUESTION = 'data-sign-out-question';

/**
 * Brings `element` on screen, no further than needed and at once (no smooth
 * scroll: nothing waits for it, and reduced motion needs no case). Focus is
 * given with `preventScroll` first, so this is the one scroll. jsdom has none.
 */
function bringOnScreen(element: Element | null | undefined) {
  element?.scrollIntoView?.({ block: 'nearest' });
}

/**
 * Keeps `root` on screen while `focused` has focus and the page is still being
 * drawn, until `until`: the sidebar's link can land on Settings before its
 * form has been read, and the form then appears above the button and pushes it
 * off the window's foot (20 batch 6, QA after fix round 1). The page's growth
 * is the body's height; nothing re-renders this component for it. Stops by
 * itself when focus has moved on or the time is up. Returns the stop.
 */
function keepOnScreenWhilePageGrows(root: Element, focused: Element, until: number): () => void {
  // jsdom has none; the one scroll at landing is all a test without a stub sees.
  if (typeof ResizeObserver === 'undefined') return () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  const observer = new ResizeObserver(() => {
    if (Date.now() > until || document.activeElement !== focused) stop();
    else bringOnScreen(root);
  });
  function stop() {
    observer.disconnect();
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }
  observer.observe(document.body);
  timer = setTimeout(stop, Math.max(0, until - Date.now()));
  return stop;
}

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
 * (`discardUnsent`). It is the one place unsent writes are thrown away.
 * Offline it is locked like Sign out itself. `anyway="inSettings"` (the
 * sidebar, too narrow to ask in) links to the Settings page's button instead:
 * the link carries `SIGN_OUT_ANYWAY_STATE`, and the button it names (this
 * component with `anyway="here"`) takes focus and comes on screen for every
 * press of it, on Settings already or not.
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

  // The sidebar's "Sign out anyway, in Settings" was pressed (routes.ts): each press is a new
  // location key, so one pressed on Settings itself is heard too. The opener shows a moment
  // after this mounts (the outbox is read first), so every render looks until it has landed
  // or the wait is over; focus the user has put somewhere else since is left there.
  const location = useLocation();
  const summons = anyway === 'here' && asksForSignOutAnyway(location.state) ? location.key : null;
  const summonsHeard = useRef<{ key: string | null; until: number }>({ key: null, until: 0 });
  // Once landed, the watch that keeps the button on screen while the page above it draws.
  const stopKeepingOnScreen = useRef(() => {});
  useEffect(() => {
    if (summons === null) return;
    if (summonsHeard.current.key !== summons) {
      summonsHeard.current = { key: summons, until: Date.now() + FOCUS_WAIT_MS };
      // The press before this one is done with.
      stopKeepingOnScreen.current();
    }
    const { until } = summonsHeard.current;
    if (Date.now() > until) return;
    const root = rootRef.current;
    const target =
      root?.querySelector<HTMLElement>(`[${ANYWAY_QUESTION}]`) ??
      root?.querySelector<HTMLElement>(`[${ANYWAY_OPENER}]`);
    if (!root || !target) return;
    summonsHeard.current.until = 0;
    const active = document.activeElement;
    // Still on the link that was pressed (it carries the opener's mark too), or nowhere.
    const free = active === null || active === document.body || active.hasAttribute(ANYWAY_OPENER);
    if (!free && active !== target) return;
    target.focus({ preventScroll: true });
    bringOnScreen(root);
    stopKeepingOnScreen.current = keepOnScreenWhilePageGrows(root, target, until);
  });
  useEffect(() => () => stopKeepingOnScreen.current(), []);

  /** The user's own sign-out: only with nothing unsent, asked at the press. */
  const signOutWithNothingUnsent = () => {
    if (!isOnline()) return;
    // The outbox, which other tabs share, is read asynchronously; asked again after it.
    void hasUnsentWritesAnywhere(queryClient, user.id).then((unsentNow) => {
      if (unsentNow || !isOnline() || hasUnsentWrites(queryClient, user.id)) return;
      signOut.mutate();
    });
  };

  /**
   * The question's confirm, as it read when pressed. `listed` is the outbox rows its list
   * was counted from: those are what goes, not whatever has been queued by the time the
   * delete runs.
   */
  const confirmSignOut = (saidWhatIsLost: boolean, listed: readonly string[] | null) => {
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
      .mutateAsync({ discardUnsent: { userId: user.id, listed } })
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
          <Link
            to={SETTINGS_PATH}
            state={SIGN_OUT_ANYWAY_STATE}
            className={linkClass}
            {...openerProps}
          >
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
          onConfirm={(listed) => confirmSignOut(unsent, listed)}
          onKeepWaiting={keepWaiting}
        />
      )}
      {signOut.error && <ErrorAlert>Couldn't sign out. {failureCopy(signOut.error)}</ErrorAlert>}
    </div>
  );
}

/**
 * The question, in place of the button that asked (no modal, as every
 * destructive confirm here). It focuses itself and is described by its
 * warning and its list, so both are read out, and Tab reaches its buttons. It
 * is taller than the button it replaces and opens at the foot of Settings, so
 * it brings itself on screen, above a phone's tab bar (`scroll-mb`). Its
 * buttons are locked with `aria-disabled`, never `disabled`: focus is on one
 * of them when the connection goes or the sign-out starts.
 *
 * A destructive confirm only while something would be lost. Once everything
 * has arrived it is a plain card over a plain button, the same elements, so
 * focus stays; that change is said in a polite live region which is there,
 * empty, from the start (and emptied when something is queued again, so the
 * same words are a change the next time).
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
  /** With the outbox rows the list on show was counted from (null: it couldn't be counted). */
  onConfirm: (listed: readonly string[] | null) => void;
  onKeepWaiting: () => void;
}) {
  const { lines, listed } = useUnsentSummary(userId);
  const groupRef = useRef<HTMLDivElement>(null);
  const warningId = useId();
  const listId = useId();
  const arrivedId = useId();
  useEffect(() => groupRef.current?.focus({ preventScroll: true }), []);
  // On screen as it opens, and again when its height changes under the user: the list is
  // read from the outbox a moment after the first drawing, and grows by a line per kind.
  // Only while focus is in it, so a user who has scrolled off to read something isn't pulled back.
  const drawn = `${unsent} ${lines.join('|')}`;
  useEffect(() => {
    const group = groupRef.current;
    if (group?.contains(document.activeElement)) bringOnScreen(group);
  }, [drawn]);

  return (
    <div
      ref={groupRef}
      tabIndex={-1}
      role="group"
      aria-label="Sign out anyway"
      aria-describedby={unsent ? `${warningId} ${listId}` : arrivedId}
      {...{ [ANYWAY_QUESTION]: '' }}
      className={`${unsent ? dangerPanelClass : `${cardClass} p-3`} flex scroll-mt-4 scroll-mb-[calc(4.5rem+env(safe-area-inset-bottom))] flex-col gap-2 focus:outline-none md:scroll-mb-4`}
    >
      {unsent && (
        <>
          <p id={warningId} className="text-ink">
            These haven't reached the server yet. If you sign out now they are deleted from this
            device and can't be got back:
          </p>
          <ul id={listId} className="list-disc pl-5 text-ink">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
      {/* Always here, so its words are a change to a region already listened to. Empty, it
          takes back the gap it would add. */}
      <div role="status" className="text-ink empty:-mt-2">
        {!unsent && <p id={arrivedId}>Everything has arrived now, so signing out loses nothing.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={unsent ? dangerButtonClass : buttonClass}
          aria-disabled={!online || signingOut ? true : undefined}
          onClick={() => onConfirm(listed)}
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
