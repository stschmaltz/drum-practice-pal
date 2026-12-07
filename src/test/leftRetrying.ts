/**
 * Ends the writes a test left behind on its QueryClient.
 *
 * A queued write retries a dropped request or a refused token for as long as
 * it takes (`queuedWriteRetry`: 1, 2, 4, … seconds apart), on real timers that
 * outlive the test and the page it rendered. Its next try then lands on
 * whichever test is running by then, as one more write to that test's fake
 * server: a write the test never made is counted, or it meets the "dead
 * session" first and signs the page out before the test's own write is sent.
 * Whether it lands, and in which test, goes by how fast the machine ran the
 * tests in between.
 *
 * The writes are followed from the moment the client is made, not looked up
 * in its mutation cache at the end: a sign-out clears that cache
 * (`queryClient.clear()`), and a write it held goes on retrying in memory.
 *
 * TanStack Query has no way to cancel a mutation. It does read a mutation's
 * `mutationFn` and callbacks from its options at each try, so the options are
 * replaced by a `mutationFn` that sends nothing and fails: a write asleep
 * between retries, or still queueing itself, ends at its next step without
 * reaching the client, and none of its callbacks run. A write the client
 * starts later (a screen's unmount can log a session) is ended as it is added.
 * leftRetrying.test.ts fails if an upgrade changes any of that.
 *
 * Follow every client a test makes, and end them after the screen has
 * unmounted: a `useMutation` still mounted gives a pending write its options
 * back at its next render.
 *
 *   const ends: (() => void)[] = [];
 *   // where the client is made
 *   ends.push(followWrites(client));
 *   afterEach(() => {
 *     cleanup();
 *     for (const endWrites of ends.splice(0)) endWrites();
 *   });
 */
import type { MutationCache, QueryClient } from '@tanstack/react-query';

/** What an ended write fails with; a plain error, so no retry rule takes it for the connection's. */
export class TestOverError extends Error {
  constructor() {
    super('The test that started this write is over: it was not sent.');
    this.name = 'TestOverError';
  }
}

type AnyMutation = ReturnType<MutationCache['getAll']>[number];

function end(mutation: AnyMutation): void {
  if (mutation.state.status === 'success' || mutation.state.status === 'error') return;
  mutation.setOptions({
    // Its place in its queue is kept, so the writes waiting behind it get their turn, and end too.
    scope: mutation.options.scope,
    mutationFn: () => Promise.reject(new TestOverError()),
  });
}

/**
 * Follows every write `client` starts from now on, and returns what ends them
 * all: after that is called, no write of the client's reaches the Supabase
 * client again, whether it was waiting, cleared from the cache, or is only
 * started afterwards.
 */
export function followWrites(client: QueryClient): () => void {
  const cache = client.getMutationCache();
  const started = new Set<AnyMutation>(cache.getAll());
  let over = false;
  // Never unsubscribed: the client is one test's, and stays ended once that test is over.
  cache.subscribe((event) => {
    if (event.type !== 'added') return;
    if (over) end(event.mutation);
    else started.add(event.mutation);
  });
  return () => {
    over = true;
    for (const mutation of started) end(mutation);
    started.clear();
  };
}
