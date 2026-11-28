// @vitest-environment node
// `runSweep` (scripts/orphan-sweep.ts) through the real supabase-js client against a fake
// Storage and PostgREST on a loopback port (fakeSupabaseServer.ts): the paging, the
// re-check before each batch and the failures the shared local stack can't be made to
// have. tests/db/orphan-sweep.test.ts runs the same code against the real services.
import { runSweep, type SweepRun } from '../../scripts/orphan-sweep.ts';
import { createNodeClient, removeUserFiles, type DbClient } from '../../scripts/supabase-admin.ts';
import { songFilePath } from '../../src/lib/schema.ts';
import { serverError, startFakeSupabase, type FakeSupabase } from './fakeSupabaseServer.ts';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const NOW = new Date('2026-11-28T12:00:00.000Z');
const KEY = 'sb_secret_fake_for_the_sweep_tests';

/** A uuid whose last digits are `n`, so a test can make as many as it needs, in order. */
function uuid(prefix: string, n: number): string {
  return `${prefix.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
}
const user = (n: number) => uuid('a', n);
const song = (n: number) => uuid('b', n);

function hoursAgo(hours: number): string {
  return new Date(NOW.getTime() - hours * HOUR_MS).toISOString();
}

let fake: FakeSupabase;
let admin: DbClient;

beforeEach(async () => {
  fake = await startFakeSupabase();
  admin = createNodeClient(fake.url, KEY);
});

afterEach(async () => {
  await fake.close();
});

/** Puts a file in the bucket, two days old unless told otherwise. */
function put(path: string, hours: number | null = 48): string {
  const stamp = hours === null ? null : hoursAgo(hours);
  fake.files.set(path, { created_at: stamp, updated_at: stamp });
  return path;
}

/** A file with its songs row. */
function putLive(userId: string, songId: string, hours = 48): string {
  const path = put(songFilePath(userId, songId), hours);
  fake.songs.push({ id: songId, user_id: userId, file_path: path });
  return path;
}

function sweep(overrides: Partial<SweepRun> = {}) {
  return runSweep(admin, {
    users: null,
    delete: false,
    olderThanMs: DAY_MS,
    now: NOW,
    ...overrides,
  });
}

const sorted = (paths: readonly string[]) => [...paths].sort();

describe('runSweep reads every page', () => {
  it.each([
    ['fewer than a page', 2],
    ['exactly one page', 3],
    ['a page and one more', 4],
    ['exactly two pages', 6],
    ['several pages and a part', 11],
  ])('of one folder: %s', async (_name, count) => {
    const orphans = Array.from({ length: count }, (_, n) => put(songFilePath(user(1), song(n))));
    const result = await sweep({ users: [user(1)], pageSize: 3 });
    expect(result.objectCount).toBe(count);
    expect(sorted(result.orphans.map((o) => o.path))).toEqual(sorted(orphans));
  });

  it('of the folders at the bucket’s root, and of the files among them', async () => {
    // Seven user folders and two files at the root, two entries a page.
    const orphans = Array.from({ length: 7 }, (_, n) => put(songFilePath(user(n), song(n))));
    const strays = [put('stray.gp'), put('zz-notes.txt')];
    const result = await sweep({ pageSize: 2 });
    expect(result.objectCount).toBe(9);
    expect(sorted(result.orphans.map((o) => o.path))).toEqual(sorted([...orphans, ...strays]));
    expect(result.orphans.filter((o) => o.reason === 'not-a-song-path').map((o) => o.path)).toEqual(
      sorted(strays),
    );
  });

  it('of the songs rows: a file whose row is on a later page is not an orphan', async () => {
    const live = Array.from({ length: 7 }, (_, n) => putLive(user(1), song(n)));
    const orphan = put(songFilePath(user(1), song(99)));
    // Seven rows, two a page: rows 3 to 7 are only read by going on.
    const result = await sweep({ pageSize: 2, delete: true });
    expect(result.orphans.map((o) => o.path)).toEqual([orphan]);
    expect(result.removed).toEqual([orphan]);
    for (const path of live) expect(fake.files.has(path)).toBe(true);
  });

  it('of the songs rows when the rows fill their last page exactly', async () => {
    const live = Array.from({ length: 4 }, (_, n) => putLive(user(1), song(n)));
    const result = await sweep({ pageSize: 2, delete: true });
    expect(result.orphans).toEqual([]);
    for (const path of live) expect(fake.files.has(path)).toBe(true);
  });

  it('of folders inside folders, however deep', async () => {
    const live = putLive(user(1), song(1));
    const nested = [
      put(`${user(1)}/old/${song(2)}.gp`),
      put(`${user(1)}/old/older/oldest/notes.txt`),
      put(`misc/${user(1)}/${song(3)}.gp`),
    ];
    const result = await sweep({ pageSize: 1 });
    expect(result.objectCount).toBe(4);
    expect(result.orphans.map((o) => [o.path, o.reason]).sort()).toEqual(
      nested.map((path) => [path, 'not-a-song-path']).sort(),
    );
    expect(result.orphans.map((o) => o.path)).not.toContain(live);
  });

  describe('of a bucket with more files than a function takes arguments', () => {
    // Copilot review: a listing spread into `push(...)` is one argument an object, and
    // Node gives up ("Maximum call stack size exceeded") somewhere past 100,000.
    const MANY = 200_000;
    const name = (n: number) => `f${String(n).padStart(6, '0')}.txt`;

    /** Storage with one folder of MANY files, answered in one page without building a bucket. */
    function serveManyFilesIn(folder: string) {
      const page = Array.from({ length: MANY }, (_, n) => ({ name: name(n), id: `id-${n}` }));
      fake.intercept = (request) => {
        if (request.method !== 'POST' || !request.path.includes('/object/list/')) return undefined;
        const { prefix, offset } = request.body as { prefix: string; offset: number };
        if (prefix === folder) return { status: 200, body: offset === 0 ? page : [] };
        // The one folder above it, when it is not the root itself.
        if (prefix === '' && offset === 0) {
          return { status: 200, body: [{ name: folder, id: null }] };
        }
        return { status: 200, body: [] };
      };
    }

    it('at the root', async () => {
      serveManyFilesIn('');
      const result = await sweep({ pageSize: MANY });
      expect(result.objectCount).toBe(MANY);
      expect(result.orphans).toHaveLength(MANY);
      expect(result.orphans.at(-1)?.path).toBe(name(MANY - 1));
    });

    it('in a folder, scoped to it or not', async () => {
      serveManyFilesIn(user(1));
      for (const users of [null, [user(1)]]) {
        const result = await sweep({ users, pageSize: MANY });
        expect(result.objectCount).toBe(MANY);
        expect(result.orphans.at(-1)?.path).toBe(`${user(1)}/${name(MANY - 1)}`);
      }
    });
  });

  it('finds nothing in an empty bucket, and asks Storage to remove nothing', async () => {
    const result = await sweep({ delete: true });
    expect(result).toEqual({ objectCount: 0, orphans: [], removed: [], claimed: [] });
    expect(fake.removeCalls()).toEqual([]);
  });
});

describe('runSweep, scoped to users', () => {
  it('reads only their folders and their rows, and removes only from their folders', async () => {
    const mine = put(songFilePath(user(1), song(1)));
    const alsoMine = put(songFilePath(user(2), song(2)));
    const theirs = put(songFilePath(user(3), song(3)));
    const atRoot = put('stray.gp');
    putLive(user(3), song(4));

    const result = await sweep({ users: [user(1), user(2)], delete: true });

    expect(sorted(result.removed)).toEqual(sorted([mine, alsoMine]));
    expect(fake.files.has(theirs)).toBe(true);
    expect(fake.files.has(atRoot)).toBe(true);
    expect(new Set(fake.listCalls().map((call) => call.prefix))).toEqual(
      new Set([user(1), user(2)]),
    );
    for (const prefixes of fake.removeCalls()) {
      for (const path of prefixes) expect(path).toMatch(new RegExp(`^(${user(1)}|${user(2)})/`));
    }
    expect(fake.removeCalls().flat()).not.toContain(theirs);
  });

  it('calls a .gp in one user’s folder an orphan though another user has a song of that id', async () => {
    // The row's path is the other user's folder (songs_file_path_matches_owner), never this one.
    putLive(user(2), song(1));
    const impostor = put(songFilePath(user(1), song(1)));
    expect((await sweep()).orphans.map((o) => o.path)).toEqual([impostor]);
    expect((await sweep({ users: [user(1)] })).orphans.map((o) => o.path)).toEqual([impostor]);
    expect((await sweep({ users: [user(2)] })).orphans).toEqual([]);
  });
});

describe('runSweep with delete', () => {
  it('a dry run asks Storage to remove nothing, however old the orphans', async () => {
    put(songFilePath(user(1), song(1)), 24 * 365);
    put('stray.gp', 24 * 365);
    const result = await sweep();
    expect(result.orphans.every((o) => o.oldEnough)).toBe(true);
    expect(result.removed).toEqual([]);
    // The fake did hear the run, so "no remove" is not "no requests".
    expect(fake.listCalls().length).toBeGreaterThan(0);
    expect(fake.removeCalls()).toEqual([]);
    expect(fake.files.size).toBe(2);
  });

  it('never sends Storage a file that is too new, of unknown age, from the future, or that has its row', async () => {
    const old = put(songFilePath(user(1), song(1)), 24.01);
    const kept = [
      put(songFilePath(user(1), song(2)), 24),
      put(songFilePath(user(1), song(3)), 1),
      put(songFilePath(user(1), song(4)), null),
      put(songFilePath(user(1), song(5)), -3),
      putLive(user(1), song(6), 24 * 30),
    ];
    const result = await sweep({ delete: true });
    expect(result.removed).toEqual([old]);
    expect(fake.removeCalls()).toEqual([[old]]);
    for (const path of kept) expect(fake.files.has(path)).toBe(true);
  });

  it('keeps a file whose songs row appears between the listing and the delete', async () => {
    const orphan = put(songFilePath(user(1), song(1)));
    const claimed = put(songFilePath(user(1), song(2)));
    const result = await sweep({
      delete: true,
      // The upload's insert lands late: after this run read `songs`, before it removes.
      onListed: (orphans) => {
        expect(sorted(orphans.map((o) => o.path))).toEqual(sorted([orphan, claimed]));
        fake.songs.push({ id: song(2), user_id: user(1), file_path: claimed });
      },
    });
    expect(result.claimed).toEqual([claimed]);
    expect(result.removed).toEqual([orphan]);
    expect(fake.files.has(claimed)).toBe(true);
    expect(fake.removeCalls().flat()).not.toContain(claimed);
  });

  it('keeps such a file in a scoped run too, and when every file of a batch has been claimed', async () => {
    const claimed = put(songFilePath(user(1), song(1)));
    const result = await sweep({
      users: [user(1)],
      delete: true,
      onListed: () => {
        fake.songs.push({ id: song(1), user_id: user(1), file_path: claimed });
      },
    });
    expect(result).toMatchObject({ claimed: [claimed], removed: [] });
    expect(fake.removeCalls()).toEqual([]);
  });

  it('checks every batch again, not only the first', async () => {
    const orphans = Array.from({ length: 60 }, (_, n) => put(songFilePath(user(1), song(n))));
    const late = orphans[55]!;
    const result = await sweep({
      delete: true,
      onListed: () => {
        fake.songs.push({ id: song(55), user_id: user(1), file_path: late });
      },
    });
    expect(result.claimed).toEqual([late]);
    expect(result.removed).toHaveLength(59);
    expect(fake.files.has(late)).toBe(true);
  });

  it('waits for onListed before it removes anything', async () => {
    const claimed = put(songFilePath(user(1), song(1)));
    const result = await sweep({
      delete: true,
      onListed: async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        fake.songs.push({ id: song(1), user_id: user(1), file_path: claimed });
      },
    });
    expect(result.claimed).toEqual([claimed]);
    expect(fake.files.has(claimed)).toBe(true);
  });

  it('leaves a file uploaded after the listing alone: it removes only what it listed', async () => {
    const listed = put(songFilePath(user(1), song(1)));
    let late = '';
    const result = await sweep({
      delete: true,
      olderThanMs: 0,
      onListed: () => {
        late = put(songFilePath(user(1), song(2)));
      },
    });
    expect(result.removed).toEqual([listed]);
    expect(fake.files.has(late)).toBe(true);
  });
});

describe('runSweep when a step fails', () => {
  /** 120 old orphans: three batches of 50, 50 and 20. */
  function manyOrphans(): string[] {
    return Array.from({ length: 120 }, (_, n) => put(songFilePath(user(1), song(n))));
  }

  it('stops at a remove that fails on the second batch, having reported the first; a rerun finishes', async () => {
    const orphans = manyOrphans();
    const live = putLive(user(1), song(500));
    let removes = 0;
    fake.intercept = (request) => {
      if (request.method !== 'DELETE') return undefined;
      removes++;
      return removes === 2 ? serverError('the disk is full') : undefined;
    };

    const reported: string[] = [];
    await expect(
      sweep({ delete: true, onRemoved: (paths) => reported.push(...paths) }),
    ).rejects.toThrow(/the disk is full/);

    // The first batch is gone and was said to be; nothing after the failure was tried.
    expect(reported).toHaveLength(50);
    expect(removes).toBe(2);
    expect(fake.files.size).toBe(120 - 50 + 1);
    for (const path of reported) expect(fake.files.has(path)).toBe(false);

    fake.intercept = null;
    const again = await sweep({ delete: true });
    expect(again.orphans).toHaveLength(70);
    expect(sorted([...reported, ...again.removed])).toEqual(sorted(orphans));
    expect([...fake.files.keys()]).toEqual([live]);
  });

  it('stops when Storage removes fewer files than asked, naming them and reporting the rest', async () => {
    manyOrphans();
    // Someone else removes one of the first batch's files just before this run does.
    let vanished = '';
    fake.intercept = (request) => {
      if (request.method === 'DELETE' && vanished === '') {
        vanished = (request.body as { prefixes: string[] }).prefixes[7]!;
        fake.files.delete(vanished);
      }
      return undefined;
    };

    const reported: string[] = [];
    let message = '';
    try {
      await sweep({ delete: true, onRemoved: (paths) => reported.push(...paths) });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('did not remove 1 file(s)');
    expect(message).toContain(vanished);
    expect(reported).toHaveLength(49);
    expect(reported).not.toContain(vanished);
    // It did not go on to the second batch.
    expect(fake.removeCalls()).toHaveLength(1);
    expect(fake.files.size).toBe(120 - 50);
  });

  it('stops when Storage says it removed nothing at all', async () => {
    put(songFilePath(user(1), song(1)));
    fake.intercept = (request) =>
      request.method === 'DELETE' ? { status: 200, body: [] } : undefined;
    await expect(sweep({ delete: true })).rejects.toThrow(/did not remove 1 file/);
    expect(fake.files.size).toBe(1);
  });

  it.each([
    [
      'the bucket’s listing',
      (path: string, method: string) => method === 'POST' && /list/.test(path),
    ],
    ['the songs rows', (path: string, method: string) => method === 'GET' && /songs/.test(path)],
  ])('removes nothing when reading %s fails', async (_name, fails) => {
    manyOrphans();
    fake.intercept = (request) =>
      fails(request.path, request.method) ? serverError('read failed') : undefined;
    await expect(sweep({ delete: true })).rejects.toThrow(/read failed/);
    expect(fake.removeCalls()).toEqual([]);
    expect(fake.files.size).toBe(120);
  });

  it('removes nothing when a later page of the listing fails', async () => {
    manyOrphans();
    fake.intercept = (request) =>
      request.method === 'POST' && (request.body as { offset: number }).offset > 0
        ? serverError('second page failed')
        : undefined;
    await expect(sweep({ delete: true, pageSize: 50 })).rejects.toThrow(/second page failed/);
    expect(fake.removeCalls()).toEqual([]);
  });

  it('removes nothing from a batch whose re-check fails, and no later batch', async () => {
    manyOrphans();
    // The first read of songs (the listing's) answers; the re-check before the batch doesn't.
    fake.intercept = (request) =>
      request.method === 'GET' && request.query.getAll('file_path').some((f) => f.startsWith('in.'))
        ? serverError('re-check failed')
        : undefined;
    await expect(sweep({ delete: true })).rejects.toThrow(/re-check failed/);
    expect(fake.removeCalls()).toEqual([]);
    expect(fake.files.size).toBe(120);
  });

  // Test's bug 1: the re-check put a batch's 50 paths in one URL, so 50 long names made a
  // request the gateway refuses (414) and the run stopped at that batch every time. Only a
  // path of songFilePath()'s shape can be a row's file_path (songs_file_path_matches_owner),
  // so only those are asked about, and 50 of them always fit.
  it('removes a batch of files with long names: the re-check asks only about song file paths', async () => {
    const strays = Array.from({ length: 49 }, (_, n) =>
      put(`${user(1)}/${String(n).padStart(2, '0')}-${'x'.repeat(200)}.gp`),
    );
    // A song's file in the same batch whose row lands late is still found and kept.
    const claimed = put(songFilePath(user(1), song(1)));
    const result = await sweep({
      users: [user(1)],
      delete: true,
      onListed: () => {
        fake.songs.push({ id: song(1), user_id: user(1), file_path: claimed });
      },
    });
    expect(sorted(result.removed)).toEqual(sorted(strays));
    expect(result.claimed).toEqual([claimed]);
    expect(fake.files.has(claimed)).toBe(true);
    const reChecks = fake
      .songReads()
      .filter((read) => read.query.has('file_path', `in.(${claimed})`));
    expect(reChecks).toHaveLength(1);
  });

  it('asks songs nothing before a batch that has no song file path in it', async () => {
    const strays = [put('notes.txt'), put(`${user(1)}/old/tab.gp`)];
    const result = await sweep({ delete: true });
    expect(sorted(result.removed)).toEqual(sorted(strays));
    // The one read of songs is the listing's; no re-check went out.
    expect(
      fake.songReads().filter((read) => read.query.get('file_path')?.startsWith('in.(')),
    ).toEqual([]);
  });

  it('counts an entry the listing repeated once: a page moved along by an upload meanwhile', async () => {
    const paths = [1, 2, 3, 4].map((n) => put(songFilePath(user(1), song(n))));
    const entry = (path: string) => ({
      name: path.slice(path.indexOf('/') + 1),
      id: `id-of-${path}`,
      created_at: hoursAgo(48),
      updated_at: hoursAgo(48),
      metadata: { size: 3 },
    });
    // The second page starts one entry back, as it does when a file that sorts earlier
    // was uploaded between the two requests.
    fake.intercept = (request) => {
      const body = request.body as { offset?: number } | null;
      return request.method === 'POST' && body?.offset === 2
        ? { status: 200, body: [entry(paths[1]!), entry(paths[2]!)] }
        : undefined;
    };
    const result = await sweep({ users: [user(1)], delete: true, pageSize: 2 });
    expect(result.objectCount).toBe(3);
    expect(result.orphans.map((o) => o.path)).toEqual(paths.slice(0, 3));
    expect(fake.removeCalls()).toEqual([paths.slice(0, 3)]);
  });

  it('sends the key to the server and nowhere into what it throws', async () => {
    put(songFilePath(user(1), song(1)));
    fake.intercept = (request) =>
      request.method === 'DELETE' ? serverError('refused') : undefined;
    let thrown: unknown;
    try {
      await sweep({ delete: true });
    } catch (error) {
      thrown = error;
    }
    expect(fake.requests.every((request) => request.apiKey === KEY)).toBe(true);
    expect(String((thrown as Error).message)).not.toContain(KEY);
  });
});

describe('removeUserFiles', () => {
  it('empties a folder of more files than one listing returns', async () => {
    // Storage lists 100 at a time unless asked for more.
    for (let n = 0; n < 230; n++) put(songFilePath(user(1), song(n)));
    const others = put(songFilePath(user(2), song(1)));
    await removeUserFiles(admin, user(1));
    expect([...fake.files.keys()]).toEqual([others]);
  });

  it('does nothing for a user with no files', async () => {
    const others = put(songFilePath(user(2), song(1)));
    await removeUserFiles(admin, user(1));
    expect(fake.removeCalls()).toEqual([]);
    expect(fake.files.has(others)).toBe(true);
  });

  it('throws on a subfolder instead of asking for ever, and names the sweep', async () => {
    put(`${user(1)}/old/notes.txt`);
    await expect(removeUserFiles(admin, user(1))).rejects.toThrow(/subfolder.*db:sweep/);
    // One look was enough: it did not go round again.
    expect(fake.listCalls()).toHaveLength(1);
    expect(fake.removeCalls()).toEqual([]);
  });

  it('removes nothing of a folder that has a subfolder beside its files', async () => {
    const file = put(songFilePath(user(1), song(1)));
    put(`${user(1)}/old/notes.txt`);
    await expect(removeUserFiles(admin, user(1))).rejects.toThrow(/subfolder/);
    expect(fake.files.has(file)).toBe(true);
  });

  it('is finished by a scoped sweep, after which it has nothing left to refuse', async () => {
    put(songFilePath(user(1), song(1)));
    put(`${user(1)}/old/notes.txt`);
    await sweep({ users: [user(1)], delete: true, olderThanMs: 0 });
    await removeUserFiles(admin, user(1));
    expect(fake.files.size).toBe(0);
  });

  it('throws when the listing or the removal fails', async () => {
    put(songFilePath(user(1), song(1)));
    fake.intercept = (request) =>
      request.method === 'DELETE' ? serverError('remove refused') : undefined;
    await expect(removeUserFiles(admin, user(1))).rejects.toThrow(/remove refused/);
    fake.intercept = () => serverError('list refused');
    await expect(removeUserFiles(admin, user(1))).rejects.toThrow(/list refused/);
  });
});
