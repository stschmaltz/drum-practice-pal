# App shell, data hooks and auth

## App shell

- Routes are in `src/App.tsx`; signed-in screens are children of `<RequireAuth><AppShell /></RequireAuth>`. Anything that loads alphaTab is `lazy()`. Build in-app links with `src/lib/routes.ts`.
- Screens behind the guard call `useSignedInUser()`. Redirect targets go through `safeNextPath`.
- One browser client, `supabase` from `src/lib/supabase.ts`. Dev and e2e builds read `.env.development`, production reads `.env.production`.
- Under `npm run dev` the login page signs in without an email (`DevSignIn`). It is gated on dev mode and a loopback Supabase URL; keep both gates.

## Data hook pattern

Copy `src/features/settings/`:

- `<feature>Form.ts`: columns, row type, pure validation and diffs. No client import.
- `<feature>Api.ts`: plain async functions that throw through `unwrap` / `throwIfError`. Select with a string literal so the row is typed. Scope by `user_id` as well as RLS.
- `use<Feature>.ts`: a key factory (every key includes the user id) and the query and mutation hooks. Components call only the hooks. Keys another feature needs go in an import-free `<feature>Keys.ts`.
- **Optimistic writes:** `cancelQueries`, `setQueryData`, roll back in `onError`, take the server row in `onSuccess`, invalidate in `onSettled`. In a list, roll back only the fields that edit sent, and invalidate only when no write with that `mutationKey` is pending. Where two controls can write one item, `onSuccess` takes the whole row only if nothing else is pending (`applySavedLoopEdit`).
- **Every cache of an item is kept right:** an edit updates the detail entry if there is one, and a delete clears it and the caches of what went with it.
- **Forms** keep a draft of only the touched fields over the saved row, and send only what changed. A rounded field counts as changed only when what it shows changed. Lock the inputs while saving.
- An update that must find its row asks for it back (`.select('id').maybeSingle()`): PostgREST calls an update that matched nothing a success.
- A create's id is made once by the form (`randomUuid()`), so pressing save again can't insert twice; a 23505 on it means "already saved". Where an answer can be lost, look before undoing anything (`uploadSong`).
- A save that can outlive its form has its state read from the mutation cache, so a failure is still said after the form has gone (`useSongLinkSaves`, `useSetLoopStatus`).

## Failures

- Say them in fixed copy: a "Couldn't …" of the screen's own, then `failureCopy(error)`. Copy for a specific case is a `UserFacingError`. Codes the app branches on are `PG` in `src/lib/postgresCodes.ts`.
- Something that unmounts content on an error checks `isLoadingError`, so a failed background refetch never tears down what is showing. First loads use `LoadErrorAlert`.
- A live region whose text can repeat uses `announcementText`.

## Sign-in and sign-out

Sign-in is passwordless: one email with a link and a 6-digit code. The code is for installed apps and phones, where the link can't open the app. Practice must survive all of this, so keep to these:

- **One place decides a session is over:** `refreshSessionOrSignOut()` in `src/lib/sessionRefresh.ts`. Never call `refreshSession()` or force a `signOut` elsewhere. Only the auth server's own 400, 401 or 403, or no session at all, ends one; it is an allow-list. A dropped connection, a rate limit or a 5xx never does.
- **Every sign-out goes through `signOutOfDevice()`.** auth-js removes the session first and then waits on the network with no time limit, so never await `signOut` itself. Whether the device is signed out is read from storage afterwards.
- Refused reads are refreshed and read again by `tokenRecovery.ts`; queued writes by `sendRefreshingToken`. Queries never retry a token refusal themselves.
- **The outbox outlives a sign-out.** Entries belong to a user and are sent when that user next signs in, never under another's token. A queued write reads `offlineGeneration()` when its work begins, not in `onMutate`, and carries it through. A row leaves only for the server's answer to its write.
- "Sign out anyway" is the only code that discards unsent writes, and only those its question listed. A new queued write adds its line to `unsentSummary.ts`; a new unqueued one adds its key to `unqueuedFilters`.
- Read `GoTrueClient.js` again after upgrading supabase-js: this leans on its behaviour.

## Tests

- Mock the client with `vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule)`, reset it in `beforeEach`, and render with `src/test/render.tsx`. Before saying nothing happened, prove the thing waited for did, then `await settle()`.
- Module-level state that components read is reset in `src/test/setup.ts`.
- Signed-in e2e specs import `test` from `tests/e2e/auth.ts` and take `{ user }`, a throwaway account.
- `tests/e2e/journey.spec.ts` is the whole first run; keep it passing.
