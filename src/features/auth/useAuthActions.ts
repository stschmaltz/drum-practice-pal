import { useMutation } from '@tanstack/react-query';
import { discardUnsentWrites } from '@/features/offline/offlineData';
import { signOutOfDevice } from '@/lib/deviceSignOut';
import { readStoredSession } from '@/lib/storedSession';
import { supabase } from '@/lib/supabase';
import { throwIfError } from '@/lib/supabaseResult';

/**
 * Emails a sign-in link that also carries a 6-digit code. The link returns to
 * `redirectTo`; the code is for when the link can't open the app, e.g. a phone
 * testing the dev server over the LAN, or an installed PWA on iOS, where links
 * open in Safari instead.
 */
export function useSendSignInEmail() {
  return useMutation({
    // Online only: the login page is off offline, and a dropped connection fails rather than pausing.
    networkMode: 'always',
    mutationFn: async ({ email, redirectTo }: { email: string; redirectTo: string }) => {
      throwIfError(
        await supabase.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: redirectTo, shouldCreateUser: true },
        }),
      );
    },
  });
}

export function useVerifySignInCode() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ email, code }: { email: string; code: string }) => {
      // 'email' covers both first-time sign-up and returning-user codes.
      throwIfError(await supabase.auth.verifyOtp({ email, token: code, type: 'email' }));
    },
  });
}

export interface SignOutOptions {
  /**
   * "Sign out anyway": the user whose writes still unsent are deleted from this
   * device once it is signed out, and the outbox rows they were told about
   * (SignOutButton); null when the outbox couldn't be read and the question
   * said so, which takes every row of theirs.
   */
  discardUnsent?: { userId: string; listed: readonly string[] | null };
}

export function useSignOut() {
  return useMutation<void, Error, SignOutOptions | void>({
    networkMode: 'always',
    // Local scope: signing out on the laptop shouldn't sign the phone out too.
    // AuthProvider clears the query cache on the SIGNED_OUT event, and main.tsx the
    // device's files and persisted cache; writes still unsent are kept (offlineData.ts).
    mutationFn: async (options) => {
      // Answered once the device is signed out, not when the server has answered the
      // revoke, which on the connection "Sign out anyway" is for may be never
      // (deviceSignOut.ts). What was promised then holds: the unsent writes go. Signed
      // out with an error answered (the revoke failed) is the same, and so is signed
      // out with a throw (Copilot review on #43: auth-js can throw after it has removed
      // the session), hence the `finally`. With the session still stored the user is
      // still signed in, and nothing is deleted, however the sign-out ended.
      try {
        throwIfError(await signOutOfDevice());
      } finally {
        const discard = options?.discardUnsent;
        if (discard && readStoredSession() === null) {
          await discardUnsentWrites(discard.userId, discard.listed);
        }
      }
    },
  });
}
