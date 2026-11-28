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
      ...process.env,
      VITE_SUPABASE_URL: stack.url,
      VITE_SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
      SUPABASE_SECRET_KEY: stack.secretKey,
      ...extraEnv,
    },
  });
  if (result.error) throw result.error;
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
    expect(lines[0]).toBe(`Target: ${new URL(stack.url).host} (local stack) ${stack.url}`);
    expect(lines[1]).toBe(`Scope: ${a!.id}`);
    expect(lines[2]).toBe('Mode: dry run (nothing is removed)');
    expect(stdout).toContain(orphan);
    expect(stdout).toContain(stray);
    expect(stdout).not.toContain(live);
    expect(stdout).not.toContain(othersOrphan);
    // Uploaded seconds ago: listed, but not something --delete would take.
    expect(stdout).toContain('Dry run: nothing removed. --delete would remove 0 file(s).');
    expect(stdout + stderr).not.toContain(stack.secretKey);
    expect(stdout + stderr).not.toContain(stack.publishableKey);
    expect(await exists(orphan)).toBe(true);
    expect(await exists(live)).toBe(true);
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
