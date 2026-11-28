// The orphan-file sweep (`npm run db:sweep`, scripts/sweep-orphan-files.ts) against the
// local stack's Storage: what it lists, what `--delete` removes and what it leaves.
//
// Every run here that can delete is scoped to this file's own throwaway users
// (`--user`), because the local database is shared: an unscoped `--delete` would remove
// whatever orphans another session's tests had just made. The unscoped runs only read.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GP_FILES_BUCKET, songFilePath } from '../../src/lib/schema.ts';
import { localSupabaseEnv } from '../../scripts/local-supabase.ts';
import { runSweep } from '../../scripts/orphan-sweep.ts';
import { removeUserFiles } from '../../scripts/supabase-admin.ts';
import { envWithoutSupabase } from '../unit/fakeSupabaseServer.ts';
import { admin, createTestUser, deleteTestUser, insertSong, type TestUser } from './helpers';

const root = fileURLToPath(new URL('../..', import.meta.url));
const tsxCli = fileURLToPath(new URL('../../node_modules/tsx/dist/cli.mjs', import.meta.url));
const stack = localSupabaseEnv();

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** A clock a little over a day ahead: files uploaded just now are "older than a day". */
function tomorrow(): Date {
  return new Date(Date.now() + 25 * HOUR_MS);
}

interface CliResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Runs the real script. The stack's settings are handed over so it needn't ask the CLI again. */
function sweepCli(args: string[], extraEnv: Record<string, string> = {}): CliResult {
  const result = spawnSync(process.execPath, [tsxCli, 'scripts/sweep-orphan-files.ts', ...args], {
    cwd: root,
    encoding: 'utf8',
    env: {
      // Not this shell's own Supabase variables: a sweep target left exported there
      // would outrank the stack's settings below and aim the run at that project.
      ...envWithoutSupabase(),
      VITE_SUPABASE_URL: stack.url,
      VITE_SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
      SUPABASE_SECRET_KEY: stack.secretKey,
      ...extraEnv,
    },
  });
  if (result.error) throw result.error;
  // Whatever a run prints, on either stream, it prints no key nor anything shaped like one.
  const output = result.stdout + result.stderr;
  expect(output).not.toContain(stack.secretKey);
  expect(output).not.toContain(stack.publishableKey);
  expect(output).not.toMatch(/sb_secret_|sb_publishable_|eyJ[A-Za-z0-9_-]{10,}/);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

async function upload(path: string): Promise<void> {
  const { error } = await admin.storage
    .from(GP_FILES_BUCKET)
    .upload(path, new Uint8Array([1, 2, 3]), { contentType: 'application/octet-stream' });
  if (error) throw error;
}

/** Whether an object is in the bucket, read from its folder's listing. */
async function exists(path: string): Promise<boolean> {
  const cut = path.lastIndexOf('/');
  const { data, error } = await admin.storage
    .from(GP_FILES_BUCKET)
    .list(path.slice(0, cut), { search: path.slice(cut + 1) });
  if (error) throw error;
  return data.some((entry) => entry.id !== null && entry.name === path.slice(cut + 1));
}

async function newOrphan(user: TestUser): Promise<string> {
  const path = songFilePath(user.id, crypto.randomUUID());
  await upload(path);
  return path;
}

let a: TestUser | undefined;
let b: TestUser | undefined;
let live: string;
let orphan: string;
/** Not `songFilePath()`'s shape, and a level down: found only by reading subfolders. */
let stray: string;
let othersOrphan: string;

beforeAll(async () => {
  a = await createTestUser('sweep-a');
  b = await createTestUser('sweep-b');
  const songId = await insertSong(a);
  live = songFilePath(a.id, songId);
  await upload(live);
  orphan = await newOrphan(a);
  stray = `${a.id}/old/notes.txt`;
  await upload(stray);
  othersOrphan = await newOrphan(b);
});

afterAll(async () => {
  // deleteTestUser removes a user's files first, but only reads the folder's top level,
  // so the nested stray is removed here if a failed test left it. A failure in one
  // step still tries the rest, and is not swallowed.
  try {
    if (a) {
      const { error } = await admin.storage.from(GP_FILES_BUCKET).remove([stray]);
      if (error) throw error;
    }
  } finally {
    try {
      await deleteTestUser(a);
    } finally {
      await deleteTestUser(b);
    }
  }
});

describe('the sweep, scoped to one user', () => {
  it('a dry run lists exactly that user’s orphans and removes nothing', async () => {
    const result = await runSweep(admin, {
      users: [a!.id],
      delete: false,
      olderThanMs: DAY_MS,
      now: tomorrow(),
      // One entry a page: three entries in the folder are only all seen by paging.
      pageSize: 1,
    });
    expect(result.objectCount).toBe(3);
    expect(result.orphans.map((o) => [o.path, o.reason, o.oldEnough]).sort()).toEqual(
      [
        [orphan, 'no-song-row', true],
        [stray, 'not-a-song-path', true],
      ].sort(),
    );
    expect(result.removed).toEqual([]);
    expect(await exists(orphan)).toBe(true);
    expect(await exists(stray)).toBe(true);
    expect(await exists(live)).toBe(true);
  });

  it('the command is a dry run by default, says where it points and never prints a key', async () => {
    const { status, stdout, stderr } = sweepCli(['--user', a!.id]);
    expect(status).toBe(0);
    const lines = stdout.split('\n');
    expect(lines[0]).toBe(
      `Target: ${new URL(stack.url).host} (local stack) ${new URL(stack.url).origin}`,
    );
    expect(lines[1]).toBe(`Scope: ${a!.id}`);
    expect(lines[2]).toBe('Mode: dry run (nothing is removed)');
    expect(stdout).toContain(orphan);
    expect(stdout).toContain(stray);
    expect(stdout).not.toContain(live);
    expect(stdout).not.toContain(othersOrphan);
    // Uploaded seconds ago: listed, but not something --delete would take.
    expect(stdout).toContain(
      'Dry run: nothing was removed; pass --delete to remove 0 file(s). Options go after "--": npm run db:sweep -- [options]',
    );
    expect(stdout + stderr).not.toContain(stack.secretKey);
    expect(stdout + stderr).not.toContain(stack.publishableKey);
    expect(await exists(orphan)).toBe(true);
    expect(await exists(live)).toBe(true);
  });

  it('the command reads the local stack whatever sweep target this shell has exported', () => {
    // Copilot review: the sweep prefers its own two variables, so a pair inherited from
    // the shell outranked the stack's settings this file hands over, and every run here
    // read (and its --delete runs would have deleted from) the project they named.
    const names = ['SWEEP_SUPABASE_URL', 'SWEEP_SUPABASE_SECRET_KEY'] as const;
    const before = names.map((name) => process.env[name]);
    // A host that can't resolve: a run that did follow it reaches nothing.
    process.env.SWEEP_SUPABASE_URL = 'https://left-in-the-shell.invalid';
    process.env.SWEEP_SUPABASE_SECRET_KEY = 'left-in-the-shell';
    try {
      const { status, stdout } = sweepCli(['--user', a!.id]);
      expect(stdout.split('\n')[0]).toBe(
        `Target: ${new URL(stack.url).host} (local stack) ${new URL(stack.url).origin}`,
      );
      expect(status).toBe(0);
      expect(stdout).toContain(orphan);
    } finally {
      names.forEach((name, index) => {
        if (before[index] === undefined) delete process.env[name];
        else process.env[name] = before[index];
      });
    }
  });

  it('--delete leaves an orphan under a day old: its insert may still be on its way', async () => {
    const { status, stdout } = sweepCli(['--delete', '--user', a!.id]);
    expect(status).toBe(0);
    expect(stdout).toContain('Mode: DELETE orphans older than 24 h');
    expect(stdout).toContain(orphan);
    expect(stdout).toContain('Removed 0 file(s).');
    expect(stdout).not.toMatch(/^removed /m);
    expect(await exists(orphan)).toBe(true);
    expect(await exists(stray)).toBe(true);
    expect(await exists(live)).toBe(true);
  });

  it('--delete with a --yes-delete-on naming another target stops before anything is read', async () => {
    const { status, stdout, stderr } = sweepCli([
      '--delete',
      '--older-than',
      '0',
      '--user',
      a!.id,
      '--yes-delete-on',
      'abcdefghijklmnopqrst',
    ]);
    expect(status).toBe(2);
    expect(stderr).toContain('--yes-delete-on');
    expect(stdout).not.toContain('orphan(s)');
    expect(await exists(orphan)).toBe(true);
  });

  it('--delete removes the orphans it listed once they are a day old, and only those', async () => {
    const removedAsWeGo: string[] = [];
    const result = await runSweep(admin, {
      users: [a!.id],
      delete: true,
      olderThanMs: DAY_MS,
      now: tomorrow(),
      pageSize: 1,
      onRemoved: (paths) => removedAsWeGo.push(...paths),
    });
    expect([...result.removed].sort()).toEqual([orphan, stray].sort());
    expect([...removedAsWeGo].sort()).toEqual([orphan, stray].sort());
    expect(result.claimed).toEqual([]);
    expect(await exists(orphan)).toBe(false);
    expect(await exists(stray)).toBe(false);
    // The file with a songs row, and the other user's orphan outside the scope, stay.
    expect(await exists(live)).toBe(true);
    expect(await exists(othersOrphan)).toBe(true);

    const again = await runSweep(admin, {
      users: [a!.id],
      delete: true,
      olderThanMs: DAY_MS,
      now: tomorrow(),
    });
    expect(again).toMatchObject({ objectCount: 1, orphans: [], removed: [] });
    expect(await exists(live)).toBe(true);
  });

  it('the command with --delete prints what it removed, and the live file stays', async () => {
    const fresh = await newOrphan(a!);
    const { status, stdout, stderr } = sweepCli([
      '--delete',
      '--older-than',
      '0',
      `--user=${a!.id}`,
    ]);
    expect(status).toBe(0);
    expect(stdout + stderr).not.toContain(stack.secretKey);
    expect(stdout).toContain(`removed ${fresh}`);
    expect(stdout).toContain('Removed 1 file(s).');
    expect(stdout).not.toContain(live);
    expect(await exists(fresh)).toBe(false);
    expect(await exists(live)).toBe(true);
    expect(await exists(othersOrphan)).toBe(true);
  });

  it('a file whose song has been deleted becomes an orphan', async () => {
    const songId = await insertSong(a!);
    const path = songFilePath(a!.id, songId);
    await upload(path);
    const scoped = { users: [a!.id], delete: false, olderThanMs: DAY_MS, now: tomorrow() };
    expect((await runSweep(admin, scoped)).orphans).toEqual([]);

    const { error } = await admin.from('songs').delete().eq('id', songId);
    if (error) throw error;
    expect((await runSweep(admin, scoped)).orphans.map((o) => o.path)).toEqual([path]);
  });
});

describe('the sweep over the whole bucket (read only here)', () => {
  it('a dry run finds every user’s orphans and no file that has its row', async () => {
    const result = await runSweep(admin, {
      users: null,
      delete: false,
      olderThanMs: DAY_MS,
      now: new Date(),
    });
    const paths = result.orphans.map((o) => o.path);
    expect(paths).toContain(othersOrphan);
    expect(paths).not.toContain(live);
    expect(result.removed).toEqual([]);
    expect(await exists(othersOrphan)).toBe(true);
  });
});

describe('the sweep pointed away from the local stack', () => {
  // Refused before a client is made, so nothing here reaches the network.
  const HOSTED = {
    SWEEP_SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co',
    SWEEP_SUPABASE_SECRET_KEY: 'sb_secret_never_sent_anywhere',
  };

  it('--delete without the project’s ref typed out is refused, with the target named and no key', () => {
    const { status, stdout, stderr } = sweepCli(['--delete'], HOSTED);
    expect(status).toBe(2);
    expect(stdout).toContain('Target: abcdefghijklmnopqrst (NOT LOCAL)');
    expect(stderr).toContain('--yes-delete-on abcdefghijklmnopqrst');
    expect(stdout + stderr).not.toContain(HOSTED.SWEEP_SUPABASE_SECRET_KEY);
    expect(stdout).not.toContain('orphan(s)');
  });

  it('half of the hosted settings is refused rather than falling back to the local stack', () => {
    const { status, stdout, stderr } = sweepCli(['--delete', '--user', a!.id], {
      SWEEP_SUPABASE_URL: HOSTED.SWEEP_SUPABASE_URL,
    });
    expect(status).toBe(1);
    expect(stderr).toContain('SWEEP_SUPABASE_SECRET_KEY');
    expect(stdout).not.toContain('Target:');
  });
});

// From here on: the Test stage, on users of its own so the cases above keep their counts.
describe('the sweep at its edges, on the real Storage and database', () => {
  let c: TestUser | undefined;
  let d: TestUser | undefined;
  /** Everything put where `deleteTestUser` can't reach: a level down, or at the bucket's root. */
  const outOfReach: string[] = [];

  beforeAll(async () => {
    c = await createTestUser('sweep-c');
    d = await createTestUser('sweep-d');
  });

  afterAll(async () => {
    try {
      if (outOfReach.length > 0) {
        const { error } = await admin.storage.from(GP_FILES_BUCKET).remove(outOfReach);
        if (error) throw error;
      }
    } finally {
      try {
        await deleteTestUser(c);
      } finally {
        await deleteTestUser(d);
      }
    }
  });

  const scoped = (user: TestUser, overrides: Partial<Parameters<typeof runSweep>[1]> = {}) =>
    runSweep(admin, {
      users: [user.id],
      delete: false,
      olderThanMs: DAY_MS,
      now: tomorrow(),
      ...overrides,
    });

  it('keeps a file whose songs row is inserted between the listing and the delete', async () => {
    // An upload whose insert lands late: the file is there, a day old, with no row yet.
    const songId = crypto.randomUUID();
    const lateRow = songFilePath(c!.id, songId);
    await upload(lateRow);
    const orphan = await newOrphan(c!);

    const result = await scoped(c!, {
      delete: true,
      onListed: async (orphans) => {
        expect(orphans.map((o) => o.path).sort()).toEqual([lateRow, orphan].sort());
        await insertSong(c!, { id: songId });
      },
    });

    expect(result.claimed).toEqual([lateRow]);
    expect(result.removed).toEqual([orphan]);
    expect(await exists(lateRow)).toBe(true);
    expect(await exists(orphan)).toBe(false);
    // And from then on it is a song's file like any other.
    expect((await scoped(c!)).orphans).toEqual([]);
  });

  it('calls a .gp named for another user’s song an orphan, and leaves that user’s own file', async () => {
    const songId = await insertSong(d!);
    const theirs = songFilePath(d!.id, songId);
    await upload(theirs);
    // The right shape in the wrong folder: the row's file_path is d's folder, never c's.
    const impostor = songFilePath(c!.id, songId);
    await upload(impostor);

    const listed = await scoped(c!);
    expect(listed.orphans.map((o) => [o.path, o.reason])).toEqual([[impostor, 'no-song-row']]);
    expect((await scoped(d!)).orphans).toEqual([]);

    const result = await scoped(c!, { delete: true });
    expect(result.removed).toEqual([impostor]);
    expect(await exists(theirs)).toBe(true);
  });

  it('lists and removes files with names PostgREST’s filters have to quote', async () => {
    // The re-check before a batch sends these paths in an `in.(…)` filter, which quotes a
    // value with a comma or a bracket. Storage itself takes no double quote and nothing
    // outside ASCII in a name ("Invalid key"), so a quote inside a quoted value can't arise.
    const names = ['a,b.gp', '(copy).gp', "it's (1), final.gp", 'sp ace.gp', 'a&b=c.gp'];
    const odd = names.map((name) => `${c!.id}/${name}`);
    for (const path of odd) await upload(path);
    for (const refused of ['q"uote.gp', 'über.gp']) {
      const { error } = await admin.storage
        .from(GP_FILES_BUCKET)
        .upload(`${c!.id}/${refused}`, new Uint8Array([1]));
      expect(error?.message).toMatch(/Invalid key/);
    }
    const shaped = await newOrphan(c!);
    // A song's file in the same batch must still be found by the re-check.
    const liveId = await insertSong(c!);
    const liveNow = songFilePath(c!.id, liveId);
    await upload(liveNow);

    const listed = await scoped(c!);
    expect(listed.orphans.map((o) => o.path).sort()).toEqual([...odd, shaped].sort());
    for (const path of odd) {
      expect(listed.orphans.find((o) => o.path === path)?.reason).toBe('not-a-song-path');
    }

    const result = await scoped(c!, { delete: true });
    expect([...result.removed].sort()).toEqual([...odd, shaped].sort());
    for (const path of odd) expect(await exists(path)).toBe(false);
    expect(await exists(liveNow)).toBe(true);
  });

  it('removes a whole batch of strays with long names, and still keeps a song file in it whose row lands late', async () => {
    // Test's bug 1: the re-check put every path of a batch in one URL, and 50 names of
    // about 240 characters got "URI too long" from the gateway, on every run. Now only
    // paths that could be a row's are asked about.
    const strays = Array.from(
      { length: 49 },
      (_, n) => `${c!.id}/${String(n).padStart(2, '0')}-${'x'.repeat(200)}.gp`,
    );
    await Promise.all(strays.map((path) => upload(path)));
    const songId = crypto.randomUUID();
    const lateRow = songFilePath(c!.id, songId);
    await upload(lateRow);

    const result = await scoped(c!, {
      delete: true,
      onListed: async () => {
        await insertSong(c!, { id: songId });
      },
    });

    expect([...result.removed].sort()).toEqual([...strays].sort());
    expect(result.claimed).toEqual([lateRow]);
    expect(await exists(lateRow)).toBe(true);
    expect((await scoped(c!)).orphans).toEqual([]);
  });

  it('removeUserFiles refuses a folder with a subfolder; a scoped sweep clears it, and then it is done', async () => {
    const nested = `${d!.id}/old/deeper/notes.txt`;
    await upload(nested);
    outOfReach.push(nested);

    await expect(removeUserFiles(admin, d!.id)).rejects.toThrow(/subfolder.*db:sweep/);
    // It removed nothing on its way to refusing.
    expect(await exists(nested)).toBe(true);

    const { status, stdout } = sweepCli(['--delete', '--older-than', '0', '--user', d!.id]);
    expect(status).toBe(0);
    expect(stdout).toContain(`removed ${nested}`);
    expect(await exists(nested)).toBe(false);
    outOfReach.splice(outOfReach.indexOf(nested), 1);

    // d's own song file (from the case above) has its row, so the sweep left it; this takes it.
    await removeUserFiles(admin, d!.id);
    expect((await scoped(d!)).objectCount).toBe(0);
  });

  it('finds a file at the bucket’s root only when unscoped, a page of two at a time (read only)', async () => {
    // At the root no user's teardown reaches it: the afterAll above removes it, by its
    // exact path (never an unscoped --delete on a shared stack), whatever fails here.
    const atRoot = `sweep-test-${crypto.randomUUID()}.gp`;
    outOfReach.push(atRoot);
    await upload(atRoot);
    const mine = await newOrphan(c!);

    // Two entries a page: the root's folders and this file are only all seen by paging.
    const paged = await runSweep(admin, {
      users: null,
      delete: false,
      olderThanMs: DAY_MS,
      now: new Date(),
      pageSize: 2,
    });
    expect(paged.orphans.find((o) => o.path === atRoot)).toMatchObject({
      reason: 'not-a-song-path',
      oldEnough: false,
    });
    expect(paged.orphans.map((o) => o.path)).toContain(mine);
    expect(paged.removed).toEqual([]);

    // No user's scope reaches the root.
    expect((await scoped(c!)).orphans.map((o) => o.path)).not.toContain(atRoot);
    const { stdout } = sweepCli(['--user', `${c!.id},${d!.id}`]);
    expect(stdout).not.toContain(atRoot);
    expect(stdout).toContain(mine);
    expect(await exists(mine)).toBe(true);
  });
});
