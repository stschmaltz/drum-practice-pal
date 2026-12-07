import { QueryClient } from '@tanstack/react-query';
import { queuedWriteRetry } from '@/lib/network';
import { followWrites, TestOverError } from './leftRetrying';

/**
 * `followWrites` leans on how TanStack Query runs a mutation (it has no
 * cancel): these fail if an upgrade stops reading the options at each try.
 */
describe('followWrites', () => {
  const DROPPED = { message: 'TypeError: Failed to fetch', code: '' };

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A queued write on `client` whose every send is dropped by the connection. */
  function queuedWrite(
    client: QueryClient,
    { onMutate, scope }: { onMutate?: () => Promise<void>; scope?: string } = {},
  ) {
    const send = vi.fn(() => Promise.reject(DROPPED));
    const callbacks = { onError: vi.fn(), onSettled: vi.fn() };
    const mutation = client.getMutationCache().build(client, {
      mutationFn: send,
      ...queuedWriteRetry,
      onMutate,
      ...callbacks,
      ...(scope ? { scope: { id: scope } } : {}),
    });
    const ended = mutation.execute(undefined).then(
      () => 'saved',
      (error: unknown) => error,
    );
    return { send, callbacks, mutation, ended };
  }

  it('first, what it is for: a dropped write left alone is sent again, and again, for as long as the timers run, cleared from the cache or not', async () => {
    const client = new QueryClient();
    const write = queuedWrite(client);
    await vi.advanceTimersByTimeAsync(0);
    expect(write.send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(write.send).toHaveBeenCalledTimes(2);

    // As a sign-out does: the cache no longer lists the write, and it retries all the same.
    client.clear();
    expect(client.getMutationCache().getAll()).toEqual([]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(write.send).toHaveBeenCalledTimes(3);
    expect(write.mutation.state.status).toBe('pending');
  });

  it('a write asleep between retries is never sent again, and fails without its callbacks', async () => {
    const client = new QueryClient();
    const endWrites = followWrites(client);
    const write = queuedWrite(client);
    await vi.advanceTimersByTimeAsync(0);
    expect(write.send).toHaveBeenCalledTimes(1);
    expect(write.mutation.state.status).toBe('pending');

    endWrites();
    await vi.advanceTimersByTimeAsync(120_000);

    expect(write.send).toHaveBeenCalledTimes(1);
    expect(await write.ended).toBeInstanceOf(TestOverError);
    expect(write.mutation.state.status).toBe('error');
    // The old page's rollback and outbox release are not run on the next test's device.
    expect(write.callbacks.onError).not.toHaveBeenCalled();
    expect(write.callbacks.onSettled).not.toHaveBeenCalled();
  });

  it('a write a sign-out cleared from the cache while it slept is ended too', async () => {
    const client = new QueryClient();
    const endWrites = followWrites(client);
    const write = queuedWrite(client);
    await vi.advanceTimersByTimeAsync(0);
    client.clear();

    endWrites();
    await vi.advanceTimersByTimeAsync(120_000);

    expect(write.send).toHaveBeenCalledTimes(1);
    expect(await write.ended).toBeInstanceOf(TestOverError);
  });

  it('a write still queueing itself (its onMutate not yet answered) is never sent at all', async () => {
    const client = new QueryClient();
    const endWrites = followWrites(client);
    let queued!: () => void;
    const write = queuedWrite(client, {
      onMutate: () => new Promise<void>((resolve) => (queued = resolve)),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(write.send).not.toHaveBeenCalled();

    endWrites();
    queued();
    await vi.advanceTimersByTimeAsync(120_000);

    expect(write.send).not.toHaveBeenCalled();
    expect(await write.ended).toBeInstanceOf(TestOverError);
  });

  // Loop edits share one scope per user, so they reach the server in order.
  it('writes waiting their turn behind it in one scope get that turn and are not sent either', async () => {
    const client = new QueryClient();
    const endWrites = followWrites(client);
    const first = queuedWrite(client, { scope: 'loops of user-1' });
    const second = queuedWrite(client, { scope: 'loops of user-1' });
    const third = queuedWrite(client, { scope: 'loops of user-1' });
    await vi.advanceTimersByTimeAsync(0);
    expect(first.send).toHaveBeenCalledTimes(1);
    expect(second.mutation.state.isPaused).toBe(true);

    endWrites();
    await vi.advanceTimersByTimeAsync(120_000);

    expect(first.send).toHaveBeenCalledTimes(1);
    expect(second.send).not.toHaveBeenCalled();
    expect(third.send).not.toHaveBeenCalled();
    expect(await second.ended).toBeInstanceOf(TestOverError);
    expect(await third.ended).toBeInstanceOf(TestOverError);
  });

  it('a write the client starts afterwards (a screen unmounting late) is never sent either', async () => {
    const client = new QueryClient();
    followWrites(client)();

    const write = queuedWrite(client);
    await vi.advanceTimersByTimeAsync(120_000);

    expect(write.send).not.toHaveBeenCalled();
    expect(await write.ended).toBeInstanceOf(TestOverError);
    expect(write.callbacks.onError).not.toHaveBeenCalled();
  });

  it('a write already on the client when it is first followed is ended as well', async () => {
    const client = new QueryClient();
    const write = queuedWrite(client);
    await vi.advanceTimersByTimeAsync(0);

    followWrites(client)();
    await vi.advanceTimersByTimeAsync(120_000);

    expect(write.send).toHaveBeenCalledTimes(1);
  });

  it('leaves a write that has already been answered as it was, and another client alone', async () => {
    const client = new QueryClient();
    const endWrites = followWrites(client);
    const saved = client
      .getMutationCache()
      .build(client, { mutationFn: () => Promise.resolve('row') });
    await saved.execute(undefined);
    const other = queuedWrite(new QueryClient());
    await vi.advanceTimersByTimeAsync(0);

    endWrites();
    await vi.advanceTimersByTimeAsync(1000);

    expect(saved.state).toMatchObject({ status: 'success', data: 'row' });
    expect(other.send).toHaveBeenCalledTimes(2);
  });
});
