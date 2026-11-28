// @vitest-environment node
// The command itself (`npm run db:sweep`, scripts/sweep-orphan-files.ts) run as a child
// process: its exit codes, what it prints and what it asks the server for. The server is
// a fake on a loopback port (fakeSupabaseServer.ts), so this needs no local stack and
// can count the requests a refused run made: none.
import { songFilePath } from '../../src/lib/schema.ts';
import {
  runSweepCli,
  serverError,
  startFakeSupabase,
  type CliResult,
  type FakeSupabase,
} from './fakeSupabaseServer.ts';

const HOUR_MS = 60 * 60 * 1000;
/** Shaped like a real secret key, so a search for its prefix means something. */
const KEY = 'sb_secret_Zm9yLXRoZS1zd2VlcC10ZXN0cw_cli';
// A hosted project that can't exist: `.invalid` never resolves, so if a rail here ever
// gave way, the run it let through still couldn't reach anyone's server.
const HOSTED_REF = 'drumpal-hosted.invalid';
const HOSTED_URL = `https://${HOSTED_REF}`;

function uuid(prefix: string, n: number): string {
  return `${prefix.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
}
const USER = uuid('a', 1);
const OTHER_USER = uuid('a', 2);
const song = (n: number) => uuid('b', n);

/**
 * This machine, but not a host the sweep takes for the local stack: it stands for a hosted
 * project that can be watched. macOS has no 127.0.0.2 to bind, so those cases skip there
 * (and say so, rather than pass).
 */
const NOT_LOCAL_HOST = '127.0.0.2';
const canBindNotLocal = await startFakeSupabase(NOT_LOCAL_HOST).then(
  (fake) => fake.close().then(() => true),
  () => false,
);

/** A table runs a child process a row, all at once: slow when the whole suite runs beside it. */
const TABLE_TIMEOUT_MS = 60_000;

const fakes: FakeSupabase[] = [];

async function startFake(host?: string): Promise<FakeSupabase> {
  const fake = await startFakeSupabase(host);
  fakes.push(fake);
  return fake;
}

afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.close()));
});

function put(fake: FakeSupabase, path: string, hours: number | null = 48): string {
  const stamp = hours === null ? null : new Date(Date.now() - hours * HOUR_MS).toISOString();
  fake.files.set(path, { created_at: stamp, updated_at: stamp });
  return path;
}

function putLive(fake: FakeSupabase, userId: string, songId: string): string {
  const path = put(fake, songFilePath(userId, songId));
  fake.songs.push({ id: songId, user_id: userId, file_path: path });
  return path;
}

/** No output of the command, on either stream, may carry a key or anything shaped like one. */
function expectNoKey(result: CliResult, ...keys: string[]) {
  const output = result.stdout + result.stderr;
  for (const key of keys) expect(output).not.toContain(key);
  expect(output).not.toMatch(/sb_secret/);
  expect(output).not.toMatch(/eyJ[A-Za-z0-9_-]{5,}/);
  expect(output).not.toMatch(/apikey|authorization|bearer/i);
}

/** The command pointed at a fake by the sweep's own variables. */
async function sweepOn(fake: FakeSupabase, args: string[], key = KEY): Promise<CliResult> {
  const result = await runSweepCli(args, {
    SWEEP_SUPABASE_URL: fake.url,
    SWEEP_SUPABASE_SECRET_KEY: key,
  });
  expectNoKey(result, key);
  return result;
}

describe('the sweep command on the local stack', () => {
  it('is a dry run by default: it lists the orphan, removes nothing and prints no key', async () => {
    const fake = await startFake();
    const live = putLive(fake, USER, song(1));
    const orphan = put(fake, songFilePath(USER, song(2)));
    const fresh = put(fake, songFilePath(OTHER_USER, song(3)), 1);
    const stray = put(fake, 'notes.txt', null);

    const result = await sweepOn(fake, []);

    expect(result.status).toBe(0);
    const lines = result.stdout.split('\n');
    expect(lines[0]).toBe(`Target: ${new URL(fake.url).host} (local stack) ${fake.url}`);
    expect(lines[1]).toBe('Scope: every folder');
    expect(lines[2]).toBe('Mode: dry run (nothing is removed)');
    expect(lines[3]).toBe('4 file(s) read, 3 orphan(s):');
    expect(result.stdout).toMatch(new RegExp(`^  ${orphan}  no songs row  \\S+Z$`, 'm'));
    expect(result.stdout).toMatch(
      new RegExp(`^  ${fresh}  no songs row  \\S+Z  \\(kept: not older than 24 h\\)$`, 'm'),
    );
    expect(result.stdout).toContain(
      `  ${stray}  not a song file path  age unknown  (kept: not older than 24 h)`,
    );
    expect(result.stdout).not.toContain(live);
    expect(result.stdout).toContain(
      'Dry run: nothing was removed; pass --delete to remove 1 file(s). Options go after "--": npm run db:sweep -- [options]',
    );
    expect(result.stderr).toBe('');

    expect(fake.removeCalls()).toEqual([]);
    expect(fake.files.size).toBe(4);
    // The key did go to the server, with every request: its absence above is not for want of one.
    expect(fake.requests.length).toBeGreaterThan(0);
    expect(fake.requests.every((request) => request.apiKey === KEY)).toBe(true);
  });

  it('prints no key when the key is a JWT, as the older service-role keys are', async () => {
    const fake = await startFake();
    put(fake, songFilePath(USER, song(1)));
    const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.c2lnbmF0dXJl';
    const result = await sweepOn(fake, ['--delete', '--older-than', '0'], jwt);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Removed 1 file(s).');
    expect(fake.requests.every((request) => request.apiKey === jwt)).toBe(true);
  });

  it('--delete removes the old orphans it listed, scoped to --user, and says so', async () => {
    const fake = await startFake();
    const live = putLive(fake, USER, song(1));
    const orphan = put(fake, songFilePath(USER, song(2)));
    const fresh = put(fake, songFilePath(USER, song(3)), 2);
    const others = put(fake, songFilePath(OTHER_USER, song(4)));

    const result = await sweepOn(fake, ['--delete', '--user', USER]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`Scope: ${USER}`);
    expect(result.stdout).toContain('Mode: DELETE orphans older than 24 h');
    expect(result.stdout).toContain(`removed ${orphan}`);
    expect(result.stdout).toContain('Removed 1 file(s).');
    expect([...fake.files.keys()].sort()).toEqual([live, fresh, others].sort());
    expect(fake.listCalls().every((call) => call.prefix === USER)).toBe(true);
  });

  it('reads a --user typed in upper case from that user’s folder, which is lower case', async () => {
    const fake = await startFake();
    const live = putLive(fake, USER, song(1));
    const orphan = put(fake, songFilePath(USER, song(2)));
    put(fake, songFilePath(OTHER_USER, song(3)));

    const result = await sweepOn(fake, ['--user', USER.toUpperCase()]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`Scope: ${USER}`);
    expect(result.stdout).toContain('2 file(s) read, 1 orphan(s):');
    expect(result.stdout).toContain(orphan);
    expect(result.stdout).not.toContain(live);
    // The folder and the rows were both asked for by the id as the database writes it.
    expect(fake.listCalls().length).toBeGreaterThan(0);
    expect(fake.listCalls().every((call) => call.prefix === USER)).toBe(true);
    expect(fake.songReads().length).toBeGreaterThan(0);
    for (const read of fake.songReads()) expect(read.query.get('user_id')).toBe(`in.(${USER})`);
  });

  it('keeps a file whose songs row lands between the listing and the delete, and says so', async () => {
    const fake = await startFake();
    const claimed = put(fake, songFilePath(USER, song(1)));
    const orphan = put(fake, songFilePath(USER, song(2)));
    // The row arrives just after the run has read `songs` for its list.
    fake.intercept = (request) => {
      const recheck = request.query.getAll('file_path').some((f) => f.startsWith('in.'));
      if (request.method === 'GET' && recheck && fake.songs.length === 0) {
        fake.songs.push({ id: song(1), user_id: USER, file_path: claimed });
      }
      return undefined;
    };

    const result = await sweepOn(fake, ['--delete']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`kept ${claimed}: a songs row has appeared for it`);
    expect(result.stdout).toContain(`removed ${orphan}`);
    expect(result.stdout).not.toContain(`removed ${claimed}`);
    expect(result.stdout).toContain('Removed 1 file(s).');
    expect([...fake.files.keys()]).toEqual([claimed]);
  });

  it('stops with exit 1 when the second batch fails, having printed what it removed; a rerun finishes', async () => {
    const fake = await startFake();
    const live = putLive(fake, USER, song(500));
    for (let n = 0; n < 120; n++) put(fake, songFilePath(USER, song(n)));
    let removes = 0;
    fake.intercept = (request) => {
      if (request.method !== 'DELETE') return undefined;
      removes++;
      return removes === 2 ? serverError('the disk is full') : undefined;
    };

    const first = await sweepOn(fake, ['--delete']);

    expect(first.status).toBe(1);
    expect(first.stderr).toBe('Sweep stopped: the disk is full\n');
    const printed = [...first.stdout.matchAll(/^removed (.+)$/gm)].map((match) => match[1]!);
    expect(printed).toHaveLength(50);
    // Every file it said it removed is gone, and nothing it didn't say.
    for (const path of printed) expect(fake.files.has(path)).toBe(false);
    expect(fake.files.size).toBe(120 - 50 + 1);
    // It doesn't sum up a run it didn't finish.
    expect(first.stdout).not.toMatch(/^Removed \d+ file/m);
    expect(removes).toBe(2);

    fake.intercept = null;
    const second = await sweepOn(fake, ['--delete']);
    expect(second.status).toBe(0);
    expect(second.stdout).toContain('71 file(s) read, 70 orphan(s):');
    expect(second.stdout).toContain('Removed 70 file(s).');
    expect([...fake.files.keys()]).toEqual([live]);
  });

  it('stops with exit 1 when Storage removes fewer files than asked', async () => {
    const fake = await startFake();
    const first = put(fake, songFilePath(USER, song(1)));
    const second = put(fake, songFilePath(USER, song(2)));
    fake.intercept = (request) => {
      // Someone else removes one of them just before this run does.
      if (request.method === 'DELETE') fake.files.delete(second);
      return undefined;
    };

    const result = await sweepOn(fake, ['--delete']);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`removed ${first}`);
    expect(result.stdout).not.toContain(`removed ${second}`);
    expect(result.stderr).toBe(`Sweep stopped: Storage did not remove 1 file(s): ${second}\n`);
  });

  it.each([
    ['the listing', 'POST'],
    ['the songs rows', 'GET'],
  ])('stops with exit 1 and removes nothing when reading %s fails', async (_name, method) => {
    const fake = await startFake();
    put(fake, songFilePath(USER, song(1)));
    fake.intercept = (request) =>
      request.method === method ? serverError('could not read') : undefined;

    const result = await sweepOn(fake, ['--delete', '--older-than', '0']);

    expect(result.status).toBe(1);
    expect(result.stderr).toBe('Sweep stopped: could not read\n');
    expect(result.stdout).not.toContain('removed');
    expect(fake.removeCalls()).toEqual([]);
    expect(fake.files.size).toBe(1);
  });

  it('stops with exit 1 when nothing answers at its address, and still prints no key', async () => {
    const fake = await startFake();
    const url = fake.url;
    await fake.close();
    fakes.length = 0;

    const result = await runSweepCli(['--delete'], {
      SWEEP_SUPABASE_URL: url,
      SWEEP_SUPABASE_SECRET_KEY: KEY,
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^Sweep stopped: /);
    expect(result.stdout).not.toContain('Removed');
    expectNoKey(result, KEY);
  });

  const REFUSED_ARGS: string[][][] = [
    [['--delete', '--dry-run']],
    [['--dry-run', '--delete', '--user', USER]],
    [['--delete', '--user', 'everyone']],
    [['--delete', '--user']],
    [['--user', '--delete']],
    [['--delete', '--user', `${USER},`]],
    [['--delete', '--user', USER, '--user', 'demo@drumpal.test']],
    [['--delete', '--older-than', '-1']],
    [['--delete', '--older-than', '--user', USER]],
    [['--delete', '--older-than']],
    [['--delete=true']],
    [['--delete', '--force']],
    [['--delet']],
    [['delete']],
    [['--delete', USER]],
    [['--delete', '--yes-delete-on']],
    [['--yes-delete-on', 'x']],
    [['--delete', '--yes-delete-on', HOSTED_REF]],
    [['--delete', '--yes-delete-on', 'localhost']],
  ];

  it(
    'refuses every command line it can’t take as written, with exit 2, before it asks the server anything',
    async () => {
      // Each on a fake of its own, all at once: a child process a row is slow one by one.
      await Promise.all(
        REFUSED_ARGS.map(async ([args]) => {
          const line = args!.join(' ');
          const fake = await startFake();
          put(fake, songFilePath(USER, song(1)));

          const result = await sweepOn(fake, args!);

          expect(result.status, line).toBe(2);
          expect(result.stderr, line).not.toBe('');
          expect(result.stdout, line).not.toContain('file(s) read');
          expect(fake.requests, line).toEqual([]);
          expect(fake.files.size, line).toBe(1);
        }),
      );
    },
    TABLE_TIMEOUT_MS,
  );

  it('--help prints the usage and does nothing else, whatever comes with it', async () => {
    const fake = await startFake();
    put(fake, songFilePath(USER, song(1)));
    const result = await sweepOn(fake, ['--delete', '--older-than', '0', '--help']);
    expect(result.status).toBe(0);
    // With the "--": `npm run db:sweep --delete` hands the script no flag at all.
    expect(result.stdout).toContain('Usage: npm run db:sweep -- [options]');
    expect(result.stdout).toMatch(/"--" after db:sweep is needed/);
    expect(result.stdout).not.toContain('Mode:');
    expect(fake.requests).toEqual([]);
  });

  it('refuses a URL with a username or password before asking anything, and prints neither', async () => {
    // fetch would refuse it at the first request and say the whole URL in its error.
    const fake = await startFake();
    put(fake, songFilePath(USER, song(1)));
    const password = 'hunter2-not-for-the-screen';
    const withPassword = fake.url.replace('http://', `http://sweeper:${password}@`);

    const environments: Record<string, string>[] = [
      { SWEEP_SUPABASE_URL: withPassword, SWEEP_SUPABASE_SECRET_KEY: KEY },
      {
        VITE_SUPABASE_URL: withPassword,
        VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_for_the_sweep_tests',
        SUPABASE_SECRET_KEY: KEY,
      },
    ];
    for (const env of environments) {
      const result = await runSweepCli(['--delete', '--older-than', '0'], env);
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/^Sweep stopped: .*username or password/);
      expect(result.stdout).toBe('');
      expect(result.stdout + result.stderr).not.toContain(password);
      expect(result.stdout + result.stderr).not.toContain('sweeper');
      expectNoKey(result, KEY);
    }
    expect(fake.requests).toEqual([]);
    expect(fake.files.size).toBe(1);
  });
});

describe('the sweep command on a target that is not local', () => {
  const REFUSED_THERE: string[][][] = [
    [['--delete']],
    [['--delete', '--user', USER]],
    [['--delete', '--older-than', '48']],
    [['--delete', '--yes-delete-on', '127.0.0.2']],
    [['--delete', '--yes-delete-on', 'localhost']],
    [['--delete', '--yes-delete-on', HOSTED_REF]],
    [['--delete', '--yes-delete-on', 'yes']],
    [['--delete', '--yes-delete-on', 'REF', '--older-than', '23.9']],
    [['--delete', '--yes-delete-on', 'REF', '--older-than', '0']],
    [['--delete', '--yes-delete-on', 'REF', '--older-than', '48', '--older-than', '1']],
    [['--delete', '--yes-delete-on', 'REF', '--yes-delete-on', 'other']],
    [['--delete', '--yes-delete-on', 'REF', '--dry-run']],
  ];

  it.skipIf(!canBindNotLocal)(
    'refuses every delete without its name typed out or under a day, with exit 2, having asked the server nothing',
    async () => {
      await Promise.all(
        REFUSED_THERE.map(async ([template]) => {
          const fake = await startFake(NOT_LOCAL_HOST);
          const ref = new URL(fake.url).host;
          const args = template!.map((arg) => (arg === 'REF' ? ref : arg));
          const line = args.join(' ');
          put(fake, songFilePath(USER, song(1)), 24 * 30);

          const result = await sweepOn(fake, args);

          expect(result.status, line).toBe(2);
          if (!args.includes('--dry-run')) {
            // It said where it points before it refused.
            expect(result.stdout.split('\n')[0], line).toBe(
              `Target: ${ref} (NOT LOCAL) ${fake.url}`,
            );
          }
          expect(result.stderr, line).not.toBe('');
          expect(result.stdout, line).not.toContain('file(s) read');
          expect(fake.requests, line).toEqual([]);
          expect(fake.files.size, line).toBe(1);
        }),
      );
    },
    TABLE_TIMEOUT_MS,
  );

  it.skipIf(!canBindNotLocal)('reads there on a dry run, and removes nothing', async () => {
    const fake = await startFake(NOT_LOCAL_HOST);
    const orphan = put(fake, songFilePath(USER, song(1)), 24 * 30);

    const result = await sweepOn(fake, ['--older-than', '0']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('(NOT LOCAL)');
    expect(result.stdout).toContain(orphan);
    expect(fake.removeCalls()).toEqual([]);
    expect(fake.files.has(orphan)).toBe(true);
  });

  it.skipIf(!canBindNotLocal)(
    'deletes there only with its name typed out, and only files over a day old',
    async () => {
      const fake = await startFake(NOT_LOCAL_HOST);
      const ref = new URL(fake.url).host;
      const live = putLive(fake, USER, song(1));
      const old = put(fake, songFilePath(USER, song(2)), 24.1);
      const underADay = put(fake, songFilePath(USER, song(3)), 23.9);
      const unknown = put(fake, songFilePath(USER, song(4)), null);

      const result = await sweepOn(fake, ['--delete', '--yes-delete-on', ref]);

      expect(result.status).toBe(0);
      expect(result.stdout).toContain(`removed ${old}`);
      expect(result.stdout).toContain('Removed 1 file(s).');
      expect(fake.removeCalls()).toEqual([[old]]);
      expect([...fake.files.keys()].sort()).toEqual([live, underADay, unknown].sort());
    },
  );
});

describe('the sweep command with no target of its own', () => {
  // Nothing here can reach a network: each run is refused before a client is made.
  const shared = (url: string) => ({
    VITE_SUPABASE_URL: url,
    VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_shared',
    SUPABASE_SECRET_KEY: 'sb_secret_shared_by_the_other_scripts',
  });

  it.each([[[]], [['--delete']], [['--delete', '--yes-delete-on', HOSTED_REF]], [['--dry-run']]])(
    'refuses the shared variables pointing at a hosted project, for %j',
    async (args) => {
      const result = await runSweepCli(args, shared(HOSTED_URL));
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/^Sweep stopped: .*not local/);
      expect(result.stderr).toContain('SWEEP_SUPABASE_URL');
      expect(result.stdout).toBe('');
      const output = result.stdout + result.stderr;
      expect(output).not.toContain('sb_secret_shared_by_the_other_scripts');
      expect(output).not.toContain('sb_publishable_shared');
    },
  );

  it('takes a loopback URL from the shared variables, as the other scripts do', async () => {
    const fake = await startFake();
    const orphan = put(fake, songFilePath(USER, song(1)));
    const env = shared(fake.url);
    const result = await runSweepCli([], env);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('(local stack)');
    expect(result.stdout).toContain(orphan);
    expect(fake.requests.every((r) => r.apiKey === env.SUPABASE_SECRET_KEY)).toBe(true);
    expectNoKey(result, env.SUPABASE_SECRET_KEY, env.VITE_SUPABASE_PUBLISHABLE_KEY);
  });

  it.each([
    ['its URL without its key', { SWEEP_SUPABASE_URL: HOSTED_URL }, 'SWEEP_SUPABASE_SECRET_KEY'],
    ['its key without its URL', { SWEEP_SUPABASE_SECRET_KEY: KEY }, 'SWEEP_SUPABASE_URL'],
  ])('refuses %s rather than fall back to the shared variables', async (_name, own, missing) => {
    const fake = await startFake();
    put(fake, songFilePath(USER, song(1)));
    // The shared variables are set and local: the fallback would run, and delete.
    const result = await runSweepCli(['--delete', '--older-than', '0'], {
      ...shared(fake.url),
      ...own,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(missing);
    expect(result.stdout).not.toContain('Target:');
    expect(fake.requests).toEqual([]);
    expectNoKey(result, KEY);
  });

  it('refuses its two variables the wrong way round, repeating neither', async () => {
    const result = await runSweepCli(['--delete'], {
      SWEEP_SUPABASE_URL: KEY,
      SWEEP_SUPABASE_SECRET_KEY: HOSTED_URL,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe('Sweep stopped: SWEEP_SUPABASE_URL is not a URL.\n');
    expect(result.stdout).toBe('');
  });

  it.each([
    [['--delete']],
    [['--delete', '--yes-delete-on', 'another-project']],
    [['--delete', '--yes-delete-on', HOSTED_URL]],
    [['--delete', '--yes-delete-on', HOSTED_REF, '--older-than', '12']],
    [['--delete', `--yes-delete-on=${HOSTED_REF}`, '--older-than=0']],
  ])('on a hosted project, refuses %j with exit 2 and names the target first', async (args) => {
    const result = await runSweepCli(args, {
      SWEEP_SUPABASE_URL: HOSTED_URL,
      SWEEP_SUPABASE_SECRET_KEY: KEY,
    });
    expect(result.status).toBe(2);
    expect(result.stdout.split('\n')[0]).toBe(`Target: ${HOSTED_REF} (NOT LOCAL) ${HOSTED_URL}`);
    expect(result.stdout).toContain('Mode: DELETE');
    expect(result.stdout).not.toContain('file(s) read');
    expect(result.stderr).toMatch(/--yes-delete-on drumpal-hosted\.invalid|--older-than/);
    expectNoKey(result, KEY);
  });
});
