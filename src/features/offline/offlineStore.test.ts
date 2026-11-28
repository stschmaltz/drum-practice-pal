import { QueryClient, type Query } from '@tanstack/react-query';
import { songFileKeys, songKeys } from '@/features/library/useSongs';
import { loopKeys } from '@/features/loops/loopKeys';
import type { SessionRecord } from '@/features/practice/sessionTracker';
import { SignedOutError, TokenRefusedError } from '@/lib/tokenRefresh';
import { offlineDb, type OutboxEntry } from './offlineDb';
import { clearOfflineData, discardUnsentWrites, offlineGeneration } from './offlineData';
import {
  hasOutboxEntries,
  keepOutboxEntry,
  outboxEntries,
  putOutboxEntry,
  settleHold,
  takeLeftoverOutboxEntries,
} from './outbox';
import {
  PERSISTED_CACHE_BUSTER,
  queryPersister,
  restoredCacheIsStale,
  saveCacheWhenHidden,
  shouldPersistQuery,
} from './queryPersister';
import { loadSongFile, readStoredSongFile, removeStoredSongFile } from './songFileStore';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const bytes = (...values: number[]) => new Uint8Array(values);
/** fake-indexeddb clones in Node's realm, so compare the values, not the Uint8Array class. */
const values = (array: Uint8Array | null) => (array ? Array.from(array) : null);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('song files on the device', () => {
  it('downloads a song once and reads the stored copy after that', async () => {
    const download = vi.fn(async () => bytes(1, 2, 3));
    expect(values(await loadSongFile('u1', 's1', download))).toEqual([1, 2, 3]);
    expect(values(await loadSongFile('u1', 's1', download))).toEqual([1, 2, 3]);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it("keeps each user's files apart", async () => {
    await loadSongFile('u1', 's1', async () => bytes(1));
    expect(await readStoredSongFile('u2', 's1')).toBeNull();
  });

  it('forgets a deleted song', async () => {
    await loadSongFile('u1', 's1', async () => bytes(1));
    await removeStoredSongFile('u1', 's1');
    expect(await readStoredSongFile('u1', 's1')).toBeNull();
  });

  it('does not keep a file whose download finished after a sign-out', async () => {
    const download = deferred<Uint8Array>();
    const loading = loadSongFile('u1', 's1', () => download.promise);
    // Let it get past the read of the store and into the download.
    await vi.waitFor(async () => expect(await readStoredSongFile('u1', 's1')).toBeNull());
    await clearOfflineData();
    download.resolve(bytes(9));
    expect(await loading).toEqual(bytes(9));
    expect(await readStoredSongFile('u1', 's1')).toBeNull();
  });

  it('plays from the network when the store fails', async () => {
    const get = vi.spyOn(offlineDb.songFiles, 'get').mockRejectedValue(new Error('blocked'));
    const put = vi.spyOn(offlineDb.songFiles, 'put').mockRejectedValue(new Error('quota'));
    try {
      expect(await loadSongFile('u1', 's1', async () => bytes(4))).toEqual(bytes(4));
    } finally {
      get.mockRestore();
      put.mockRestore();
    }
  });

  it('fails as the download does when there is no stored copy', async () => {
    await expect(
      loadSongFile('u1', 's1', () => Promise.reject(new Error('offline'))),
    ).rejects.toThrow('offline');
  });
});

const record = (id: string): SessionRecord => ({
  id,
  loopId: 'loop-1',
  startedAt: '2026-11-23T18:00:00.000Z',
  durationSeconds: 45,
  speedRatio: 0.8,
  repeats: 3,
});

const session = (id: string, userId = 'u1', queuedAt = 1): OutboxEntry => ({
  kind: 'session',
  id,
  userId,
  queuedAt,
  record: record(id),
});

/** An entry another page left: written straight to the database, not through this page's outbox. */
async function leftBehind(...entries: OutboxEntry[]) {
  await offlineDb.outbox.bulkPut(entries);
}

/** Queues an entry as a send on this page does, the row written; gives back the send's hold. */
async function queued(entry: OutboxEntry) {
  const hold = putOutboxEntry(entry, offlineGeneration());
  await hold.stored;
  return hold;
}

const idsOf = (leftover: { entry: OutboxEntry }[]) => leftover.map(({ entry }) => entry.id);

describe('outbox', () => {
  it('keeps an entry until its send lets go of it', async () => {
    const hold = await queued(session('a'));
    expect(await outboxEntries('u1')).toHaveLength(1);
    await hold.release();
    expect(await outboxEntries('u1')).toEqual([]);
  });

  it("gives the replay an earlier page's entries, the user's own only, oldest first", async () => {
    await leftBehind(session('late', 'u1', 30), session('early', 'u1', 10), session('x', 'u2', 5));
    const taken = await takeLeftoverOutboxEntries('u1');
    expect(idsOf(taken)).toEqual(['early', 'late']);
  });

  it('never gives the replay what this page is sending itself', async () => {
    await queued(session('mine'));
    await leftBehind(session('theirs'));
    expect(idsOf(await takeLeftoverOutboxEntries('u1'))).toEqual(['theirs']);
  });

  it('gives each entry to one replay, when two start together', async () => {
    await leftBehind(session('a'), session('b'));
    const [first, second] = await Promise.all([
      takeLeftoverOutboxEntries('u1'),
      takeLeftoverOutboxEntries('u1'),
    ]);
    expect(idsOf([...first, ...second]).sort()).toEqual(['a', 'b']);
  });

  // 20 batch 6, QA fix round 1: holds made after a sign-out are good ones, and a send under
  // them fails as nobody's and deletes its row. So nothing is taken across a sign-out.
  it('gives the replay nothing when the device is signed out while it reads, and all of it at the next sign-in', async () => {
    await leftBehind(session('a'), session('b'));
    const reading = takeLeftoverOutboxEntries('u1');
    void clearOfflineData();
    expect(await reading).toEqual([]);
    expect(idsOf(await takeLeftoverOutboxEntries('u1')).sort()).toEqual(['a', 'b']);
  });

  it('an entry kept for the next sign-in is written, claimed by nobody, and the replay takes it', async () => {
    await keepOutboxEntry(session('kept'));
    expect(await outboxEntries('u1')).toHaveLength(1);
    const taken = await takeLeftoverOutboxEntries('u1');
    expect(idsOf(taken)).toEqual(['kept']);
    await taken[0]!.release();
    expect(await outboxEntries('u1')).toEqual([]);
  });

  it("holds what the replay took until the replay lets go, whatever the entry's own send does", async () => {
    await leftBehind(session('left'));
    const [taken] = await takeLeftoverOutboxEntries('u1');
    // The replay's mutation queues it again for itself, and has its answer.
    const send = await queued(session('left'));
    await send.release();
    expect(idsOf(await takeLeftoverOutboxEntries('u1'))).toEqual([]);
    expect(await outboxEntries('u1')).toHaveLength(1);

    await taken!.release();
    expect(await outboxEntries('u1')).toEqual([]);
  });

  it('never gives the replay an entry whose removal is still on its way (14.6)', async () => {
    const hold = await queued(session('answered'));
    // The replay's read is in flight when the answer arrives: it finds the row still there.
    const taking = takeLeftoverOutboxEntries('u1');
    const removing = hold.release();
    expect(await taking).toEqual([]);
    await removing;
    expect(await outboxEntries('u1')).toEqual([]);
  });

  it('gives the replay nothing when it starts just after a removal does', async () => {
    const hold = await queued(session('answered'));
    const removing = hold.release();
    const taking = takeLeftoverOutboxEntries('u1');
    expect(await taking).toEqual([]);
    await removing;
  });

  it('keeps an entry claimed when it is queued again while its last removal is on its way', async () => {
    const first = await queued(session('again'));
    const removing = first.release();
    const again = putOutboxEntry(session('again'), offlineGeneration());
    await Promise.all([removing, again.stored]);
    expect((await outboxEntries('u1')).map((entry) => entry.id)).toEqual(['again']);
    // This page is sending it again, so a replay started now must leave it alone.
    expect(await takeLeftoverOutboxEntries('u1')).toEqual([]);

    // And the second send's answer takes the row out and gives the id up.
    await again.release();
    expect(await outboxEntries('u1')).toEqual([]);
    await leftBehind(session('again'));
    expect(idsOf(await takeLeftoverOutboxEntries('u1'))).toEqual(['again']);
  });

  it('keeps an answered entry from the replay when its row could not be deleted', async () => {
    const hold = await queued(session('stuck'));
    const refuse = vi.spyOn(offlineDb.outbox, 'delete').mockRejectedValueOnce(new Error('quota'));
    await hold.release();
    refuse.mockRestore();
    expect(await outboxEntries('u1')).toHaveLength(1);
    expect(await takeLeftoverOutboxEntries('u1')).toEqual([]);
  });

  // Copilot review on #37: two sends of one id at once (a session's "Try again" pressed
  // twice). The row is every such send's copy, so it goes with the last of them.
  describe('queued by two sends at once', () => {
    // Holds outlive a test (the module's state is this page's), so each test has its own id.
    it.each([
      { answeredFirst: 'the earlier send', order: [0, 1] },
      { answeredFirst: 'the later send', order: [1, 0] },
    ] as const)(
      "stays, and stays this page's, when $answeredFirst is answered first; the other takes it out",
      async ({ order }) => {
        const holds = [await queued(session('twice')), await queued(session('twice'))] as const;

        await holds[order[0]].release();
        expect((await outboxEntries('u1')).map((entry) => entry.id)).toEqual(['twice']);
        expect(await takeLeftoverOutboxEntries('u1')).toEqual([]);

        await holds[order[1]].release();
        expect(await outboxEntries('u1')).toEqual([]);
      },
    );

    it('is there for the next page when this one closes with one send unanswered', async () => {
      const [first] = [await queued(session('closed')), await queued(session('closed'))] as const;
      await first.release();

      // A new page: the same database, none of this page's holds.
      vi.resetModules();
      const nextPage = await import('./outbox');
      expect(idsOf(await nextPage.takeLeftoverOutboxEntries('u1'))).toEqual(['closed']);
    });

    it("lets one send go once: a second release of the same hold is not the other send's", async () => {
      const [first] = [await queued(session('once')), await queued(session('once'))] as const;
      await first.release();
      await first.release();
      expect(await outboxEntries('u1')).toHaveLength(1);
      expect(await takeLeftoverOutboxEntries('u1')).toEqual([]);
    });

    it('is taken out by the later send when its answer comes while the row is being deleted for the earlier', async () => {
      const first = await queued(session('during'));
      const realDelete = offlineDb.outbox.delete.bind(offlineDb.outbox);
      let finish!: () => void;
      const heldDelete = new Promise<void>((resolve) => (finish = resolve));
      const deleting = vi.spyOn(offlineDb.outbox, 'delete').mockImplementationOnce(((key: string) =>
        (async () => {
          await realDelete(key);
          await heldDelete;
        })()) as never);
      const removing = first.release();
      // Queued again and answered at once, all inside the first removal.
      const second = await queued(session('during'));
      await second.release();
      expect(await outboxEntries('u1')).toEqual([]);
      // The first removal is still on its way, so the id is still this page's.
      await leftBehind(session('during'));
      expect(await takeLeftoverOutboxEntries('u1')).toEqual([]);

      finish();
      await removing;
      deleting.mockRestore();
      expect(idsOf(await takeLeftoverOutboxEntries('u1'))).toEqual(['during']);
    });
  });

  // 13.05a: a sign-out the server forces must not take practice that never reached it.
  describe('across a sign-out', () => {
    it('keeps every queued write, one begun just before it too', async () => {
      await queued(session('a'));
      const late = putOutboxEntry(session('b'), offlineGeneration());
      await clearOfflineData();
      await late.stored;
      expect((await outboxEntries('u1')).map((entry) => entry.id).sort()).toEqual(['a', 'b']);
    });

    it("keeps the row of a send answered after it: that answer was for nobody's request", async () => {
      const hold = await queued(session('out'));
      await clearOfflineData();
      // The send goes on in memory, is refused as signed out, and lets go as any answered send.
      await hold.release();
      expect((await outboxEntries('u1')).map((entry) => entry.id)).toEqual(['out']);
    });

    it('gives the kept entries to the replay when the same user is back on this page', async () => {
      const hold = await queued(session('out'));
      await clearOfflineData();
      // Signed in again before the old send has given up: its claim is from before the sign-out.
      const taken = await takeLeftoverOutboxEntries('u1');
      expect(idsOf(taken)).toEqual(['out']);
      // The old send's late answer takes nothing from the replay that now holds the entry.
      await hold.release();
      expect(await outboxEntries('u1')).toHaveLength(1);
      expect(await takeLeftoverOutboxEntries('u1')).toEqual([]);

      await taken[0]!.release();
      expect(await outboxEntries('u1')).toEqual([]);
    });

    // Copilot review on #43: a send queues itself a moment after the read or the press that
    // began it. Its hold is of the sign-in the work began under, not the one current by then.
    it('a replayed send that queues itself after a sign-out holds nothing: its failure as nobody leaves the row, and the next replay takes it', async () => {
      await leftBehind(session('left'));
      const [taken] = await takeLeftoverOutboxEntries('u1');
      await clearOfflineData();
      // The mutation's onMutate, after the sign-out, with the sign-in the entry was read under.
      const hold = putOutboxEntry(taken!.entry, taken!.signedInAt);
      await hold.stored;
      // It fails with nobody signed in and lets go; then the replay's own hold is let go.
      await hold.release();
      await taken!.release();
      expect((await outboxEntries('u1')).map((entry) => entry.id)).toEqual(['left']);

      // The user is back on this page: the entry is free for the replay, and goes when answered.
      const again = await takeLeftoverOutboxEntries('u1');
      expect(idsOf(again)).toEqual(['left']);
      const resent = putOutboxEntry(again[0]!.entry, again[0]!.signedInAt);
      await resent.stored;
      await resent.release();
      await again[0]!.release();
      expect(await outboxEntries('u1')).toEqual([]);
    });

    it('a write picked up before a sign-out and queued after it is written, and held by nobody', async () => {
      const pickedUpAt = offlineGeneration();
      await clearOfflineData();
      const hold = putOutboxEntry(session('late'), pickedUpAt);
      await hold.stored;
      await hold.release();
      expect((await outboxEntries('u1')).map((entry) => entry.id)).toEqual(['late']);
      expect(idsOf(await takeLeftoverOutboxEntries('u1'))).toEqual(['late']);
    });

    // The sweep after it: "nobody is signed in" can be the first a page hears of a sign-out
    // (another tab did it), with its holds still good. That failure is no answer to the write.
    it('a send that ended with nobody signed in leaves the row, and so does every other hold of the id let go after it', async () => {
      const sends = await queued(session('mine'));
      const callers = putOutboxEntry(session('mine'), offlineGeneration());
      await callers.stored;
      await sends.leave();
      expect(await takeLeftoverOutboxEntries('u1')).toEqual([]);
      // The caller's own hold (the tracker's, the replay's), let go as it always is.
      await callers.release();
      expect((await outboxEntries('u1')).map((entry) => entry.id)).toEqual(['mine']);
      // Free for a replay, whose answered send takes the row as usual.
      const [taken] = await takeLeftoverOutboxEntries('u1');
      expect(taken?.entry.id).toBe('mine');
      await taken!.release();
      expect(await outboxEntries('u1')).toEqual([]);
    });

    it('settleHold leaves the row for a failure as signed out, and takes it for any other end', async () => {
      await settleHold(await queued(session('nobody')), new SignedOutError());
      await settleHold(await queued(session('refused')), new TokenRefusedError());
      await settleHold(await queued(session('denied')), { code: '42501' });
      await settleHold(await queued(session('saved')), null);
      expect((await outboxEntries('u1')).map((entry) => entry.id)).toEqual(['nobody']);
    });

    it('gives another user who signs in none of them, and leaves them where they are', async () => {
      await queued(session('out'));
      await clearOfflineData();
      expect(await takeLeftoverOutboxEntries('u2')).toEqual([]);
      expect(await hasOutboxEntries('u2')).toBe(false);
      expect((await outboxEntries('u1')).map((entry) => entry.id)).toEqual(['out']);
    });

    it("a row's delete begun before the sign-out does not drop the claim the replay makes after it", async () => {
      const hold = await queued(session('slow'));
      const realDelete = offlineDb.outbox.delete.bind(offlineDb.outbox);
      let finish!: () => void;
      const held = new Promise<void>((resolve) => (finish = resolve));
      const deleting = vi.spyOn(offlineDb.outbox, 'delete').mockImplementationOnce(((key: string) =>
        (async () => {
          await held;
          await realDelete(key);
        })()) as never);
      // Answered before the sign-out; its delete is still on its way when the user is back.
      const removing = hold.release();
      await clearOfflineData();
      const taken = await takeLeftoverOutboxEntries('u1');
      expect(idsOf(taken)).toEqual(['slow']);

      finish();
      await removing;
      deleting.mockRestore();
      // The replay still holds the id: a second replay must not take it as well.
      await leftBehind(session('slow'));
      expect(await takeLeftoverOutboxEntries('u1')).toEqual([]);
    });
  });
});

// 13.05b: "Sign out anyway", and nothing else, throws unsent writes away.
describe('discardUnsentWrites', () => {
  it("deletes the user's queued writes and nobody else's", async () => {
    await leftBehind(session('mine'), session('mine-too', 'u1', 2), session('theirs', 'u2'));
    await discardUnsentWrites('u1');
    expect(await outboxEntries('u1')).toEqual([]);
    expect((await outboxEntries('u2')).map((entry) => entry.id)).toEqual(['theirs']);
  });

  // 20 batch 6 Review: what the question listed, and nothing queued since.
  it("given the ids that were listed, deletes those of the user's and leaves the rest, a later one of theirs and another user's row of a listed id's kind included", async () => {
    await leftBehind(session('listed'), session('later', 'u1', 2), session('theirs', 'u2'));
    // 'theirs' is not the user's, whatever the list says.
    await discardUnsentWrites('u1', ['listed', 'theirs', 'gone-already']);
    expect((await outboxEntries('u1')).map((entry) => entry.id)).toEqual(['later']);
    expect((await outboxEntries('u2')).map((entry) => entry.id)).toEqual(['theirs']);
  });

  it('resolves even when the database is unusable', async () => {
    const where = vi.spyOn(offlineDb.outbox, 'where').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      await expect(discardUnsentWrites('u1')).resolves.toBeUndefined();
    } finally {
      where.mockRestore();
    }
  });
});

describe('shouldPersistQuery', () => {
  const query = (
    queryKey: readonly unknown[],
    status: 'success' | 'pending' | 'error',
    data: unknown = status === 'success' ? [] : undefined,
  ) => ({ queryKey, state: { status, data } }) as unknown as Pick<Query, 'queryKey' | 'state'>;

  it('keeps loaded rows', () => {
    expect(shouldPersistQuery(query(songKeys.forUser('u1'), 'success'))).toBe(true);
    expect(shouldPersistQuery(query(loopKeys.practice('u1'), 'success'))).toBe(true);
  });

  it('keeps loaded rows whose background refetch failed', () => {
    expect(shouldPersistQuery(query(songKeys.forUser('u1'), 'error', []))).toBe(true);
  });

  it('leaves out song files (stored on their own) and anything never loaded', () => {
    expect(shouldPersistQuery(query(songFileKeys.forSong('u1', 's1'), 'success'))).toBe(false);
    expect(shouldPersistQuery(query(songKeys.forUser('u1'), 'pending'))).toBe(false);
    expect(shouldPersistQuery(query(songKeys.forUser('u1'), 'error'))).toBe(false);
  });
});

describe('restoredCacheIsStale', () => {
  it('marks every restored query stale without fetching anything', () => {
    const queryClient = new QueryClient();
    const queryFn = vi.fn(async () => []);
    queryClient.setQueryData(songKeys.forUser('u1'), []);
    queryClient
      .getQueryCache()
      .find({ queryKey: songKeys.forUser('u1') })!
      .setOptions({
        queryKey: songKeys.forUser('u1'),
        queryFn,
      });
    restoredCacheIsStale(queryClient);
    expect(queryClient.getQueryState(songKeys.forUser('u1'))?.isInvalidated).toBe(true);
    expect(queryFn).not.toHaveBeenCalled();
  });
});

describe('saveCacheWhenHidden', () => {
  /** The songs the persisted cache holds for u1, as the next page would restore them. */
  async function restoredSongs() {
    const restored = await queryPersister.restoreClient();
    const songs = restored?.clientState.queries.find(
      (query) => JSON.stringify(query.queryKey) === JSON.stringify(songKeys.forUser('u1')),
    );
    return songs?.state.data;
  }

  it.each([
    [
      'the page is hidden',
      () => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      },
    ],
    ['the page is left', () => window.dispatchEvent(new Event('pagehide'))],
  ])('writes the cache at once when %s, not a second later', async (_case, hide) => {
    const queryClient = new QueryClient();
    const stop = saveCacheWhenHidden(queryClient);
    try {
      queryClient.setQueryData(songKeys.forUser('u1'), [{ title: 'Just saved' }]);
      hide();
      await vi.waitFor(
        async () => expect(await restoredSongs()).toEqual([{ title: 'Just saved' }]),
        {
          timeout: 500,
        },
      );
    } finally {
      stop();
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    }
  });

  it('keeps rows whose background refetch failed, restored as loaded rows', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(songKeys.forUser('u1'), [{ title: 'Opened before' }]);
    await queryClient
      .fetchQuery({
        queryKey: songKeys.forUser('u1'),
        queryFn: () => Promise.reject(new Error('Failed to fetch')),
      })
      .catch(() => {});
    expect(queryClient.getQueryState(songKeys.forUser('u1'))?.status).toBe('error');

    const stop = saveCacheWhenHidden(queryClient);
    try {
      window.dispatchEvent(new Event('pagehide'));
      await vi.waitFor(
        async () => expect(await restoredSongs()).toEqual([{ title: 'Opened before' }]),
        { timeout: 500 },
      );
      const restored = await queryPersister.restoreClient();
      expect(restored?.clientState.queries[0]?.state).toMatchObject({
        status: 'success',
        error: null,
      });
    } finally {
      stop();
    }
  });

  it('writes nothing while the page stays on show', async () => {
    const queryClient = new QueryClient();
    const stop = saveCacheWhenHidden(queryClient);
    queryClient.setQueryData(songKeys.forUser('u1'), [{ title: 'Just saved' }]);
    document.dispatchEvent(new Event('visibilitychange'));
    stop();
    window.dispatchEvent(new Event('pagehide'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await offlineDb.queryCache.count()).toBe(0);
  });
});

describe('clearOfflineData (sign-out)', () => {
  it('takes the song files and the persisted cache off the device, and leaves the writes still unsent', async () => {
    await loadSongFile('u1', 's1', async () => bytes(1));
    await queued(session('a'));
    await leftBehind(session('b', 'u2'));
    await queryPersister.persistClient({
      timestamp: Date.now(),
      buster: PERSISTED_CACHE_BUSTER,
      clientState: { queries: [], mutations: [] },
    });
    await vi.waitFor(async () => expect(await offlineDb.queryCache.count()).toBe(1));

    await clearOfflineData();

    expect(await readStoredSongFile('u1', 's1')).toBeNull();
    expect(await offlineDb.queryCache.count()).toBe(0);
    expect(await queryPersister.restoreClient()).toBeUndefined();
    // 13.05a: practice that never reached the server waits for its user's next sign-in.
    expect((await outboxEntries('u1')).map((entry) => entry.id)).toEqual(['a']);
    expect((await outboxEntries('u2')).map((entry) => entry.id)).toEqual(['b']);
  });

  it('resolves even when the database is unusable', async () => {
    const transaction = vi
      .spyOn(offlineDb, 'transaction')
      .mockRejectedValue(new Error('blocked') as never);
    try {
      await expect(clearOfflineData()).resolves.toBeUndefined();
    } finally {
      transaction.mockRestore();
    }
  });
});
