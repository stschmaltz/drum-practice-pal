import { useMutation } from '@tanstack/react-query';
import { discardUnsentWrites } from '@/features/offline/offlineData';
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
   * device once it is signed out. Only after they were told which (SignOutButton).
   */
  discardUnsentOf?: string;
}

export function useSignOut() {
  return useMutation<void, Error, SignOutOptions | void>({
    networkMode: 'always',
    // Local scope: signing out on the laptop shouldn't sign the phone out too.
    // AuthProvider clears the query cache on the SIGNED_OUT event, and main.tsx the
    // device's files and persisted cache; writes still unsent are kept (offlineData.ts).
    mutationFn: async (options) => {
      const result = await supabase.auth.signOut({ scope: 'local' });
      // auth-js removes the local session before it asks the server to revoke it, so the
      // device can be signed out and `result` still an error (a connection that never
      // answers). What was promised then holds: the unsent writes go. With the session
      // still stored the user is still signed in, and nothing is deleted.
      if (options?.discardUnsentOf !== undefined && readStoredSession() === null) {
        await discardUnsentWrites(options.discardUnsentOf);
      }
      throwIfError(result);
    },
  });
}
