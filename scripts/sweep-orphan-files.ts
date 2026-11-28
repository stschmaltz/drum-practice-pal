/**
 * Lists the files in the gp-files bucket that no songs row points at, and removes them
 * only when asked. Such files are possible by design: a failed rollback, a deleted
 * user, an upload whose insert answer was lost (the file is kept, as the insert may
 * still commit).
 *
 * Run with: npm run db:sweep -- [--user <uuid>] [--delete] (see --help)
 *
 * A dry run by default, against the local stack by default. It runs with the secret
 * key, which bypasses RLS, so it says where it points before it reads anything and
 * never prints the key.
 */
import { localSupabaseEnv } from './local-supabase.ts';
import {
  hoursToMs,
  parseSweepArgs,
  sweepRefusal,
  sweepTargetFrom,
  sweepTargetLine,
  SWEEP_USAGE,
  type OrphanFile,
} from './orphan-files.ts';
import { runSweep } from './orphan-sweep.ts';
import { createNodeClient } from './supabase-admin.ts';

const REASON_LABELS: Record<OrphanFile['reason'], string> = {
  'no-song-row': 'no songs row',
  'not-a-song-path': 'not a song file path',
};

function orphanLine(orphan: OrphanFile, olderThanHours: number): string {
  const written = orphan.lastWrittenAt ?? 'age unknown';
  const kept = orphan.oldEnough ? '' : `  (kept: not older than ${olderThanHours} h)`;
  return `  ${orphan.path}  ${REASON_LABELS[orphan.reason]}  ${written}${kept}`;
}

/** Only an error's own text: never the object, which can carry request headers. */
function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String(error.message);
  }
  return String(error);
}

async function main(): Promise<number> {
  const args = parseSweepArgs(process.argv.slice(2));
  if (!args.ok) {
    console.error(`${args.error}\n\n${SWEEP_USAGE}`);
    return 2;
  }
  const { options } = args;
  if (options.help) {
    console.log(SWEEP_USAGE);
    return 0;
  }

  const target = sweepTargetFrom(process.env, localSupabaseEnv);
  console.log(sweepTargetLine(target));
  console.log(`Scope: ${options.users === null ? 'every folder' : options.users.join(', ')}`);
  console.log(
    options.delete
      ? `Mode: DELETE orphans older than ${options.olderThanHours} h`
      : 'Mode: dry run (nothing is removed)',
  );

  const refusal = sweepRefusal(options, target);
  if (refusal !== null) {
    console.error(refusal);
    return 2;
  }

  const admin = createNodeClient(target.url, target.secretKey);
  const result = await runSweep(admin, {
    users: options.users,
    delete: options.delete,
    olderThanMs: hoursToMs(options.olderThanHours),
    now: new Date(),
    onListed: (orphans, objectCount) => {
      console.log(`${objectCount} file(s) read, ${orphans.length} orphan(s):`);
      for (const orphan of orphans) console.log(orphanLine(orphan, options.olderThanHours));
    },
    onRemoved: (paths) => {
      for (const path of paths) console.log(`removed ${path}`);
    },
  });

  for (const path of result.claimed) console.log(`kept ${path}: a songs row has appeared for it`);

  if (options.delete) {
    console.log(`Removed ${result.removed.length} file(s).`);
  } else {
    const removable = result.orphans.filter((orphan) => orphan.oldEnough).length;
    // Said in full: `npm run db:sweep --delete` (no "--") gets here too, because npm
    // keeps the flag, and it must not read as a delete that found nothing.
    console.log(
      `Dry run: nothing was removed; pass --delete to remove ${removable} file(s). Options go after "--": npm run db:sweep -- [options]`,
    );
  }
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`Sweep stopped: ${errorText(error)}`);
  process.exitCode = 1;
}
