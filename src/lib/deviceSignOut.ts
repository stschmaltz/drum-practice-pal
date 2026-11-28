/**
 * Signing this device out, answered as soon as the device is signed out.
 *
 * `supabase.auth.signOut({ scope: 'local' })` removes the stored session and
 * tells its subscribers SIGNED_OUT first, and only then asks the server to
 * revoke the refresh token, awaiting that request with no time limit (auth-js
 * 2.119). On a connection that reports online and answers nothing, which is
 * what "Sign out anyway" is for, its promise would never settle: the delete
 * that was promised would never run, and a forced sign-out would hold every
 * later refusal on the page behind it (sessionRefresh.ts joins the one under
 * way). The revoke's answer changes nothing on this device, so nothing here
 * waits for it once SIGNED_OUT has been heard.
 */
import { supabase } from './supabase';

type SignOutResult = Awaited<ReturnType<typeof supabase.auth.signOut>>;

/**
 * Resolves with no error once SIGNED_OUT is heard (AuthProvider, subscribed
 * before this, has heard it too), or with `signOut`'s own answer if that comes
 * first (an error with the session still stored is a sign-out that failed).
 * Rejects only if `signOut` throws before either.
 */
export function signOutOfDevice(): Promise<SignOutResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let stopListening = () => {};
    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      stopListening();
      finish();
    };
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') settle(() => resolve({ error: null }));
    });
    stopListening = () => data.subscription.unsubscribe();
    // The listener is no use once it has settled, whichever way.
    if (settled) stopListening();
    supabase.auth.signOut({ scope: 'local' }).then(
      (result) => settle(() => resolve(result)),
      (thrown: unknown) => settle(() => reject(thrown as Error)),
    );
  });
}
