/**
 * The one way to empty this device of a user's data: on sign-out, every
 * song file and persisted query goes.
 *
 * Queued writes (the outbox) stay. A sign-out the server forces (a refresh it
 * refused) would otherwise take practice that never reached it, and nobody
 * would be told. The entries are small rows (a loop's id, a speed, a time),
 * keyed by user id and read by it: they are sent when that user signs in on
 * this device again, and never under another account (outbox.ts). The user's
 * own sign-out waits until there are none (SignOutButton), and "Sign out
 * anyway" there is the one thing that throws them away, through
 * `discardUnsentWrites`, after saying so.
 *
 * Writes to the database are async, so one begun before a sign-out could land
 * after the clear and leave a file or a write behind. Each writer reads the
 * `generation` when it starts and calls `stillCurrent` before it writes;
 * `clearOfflineData` moves the generation on first.
 */
import { offlineDb } from './offlineDb';

let generation = 0;

export function offlineGeneration(): number {
  return generation;
}

/** Whether no clear has happened since `startedAt` was read. */
export function stillCurrent(startedAt: number): boolean {
  return startedAt === generation;
}

/**
 * Resolves once the files and the cache are gone; never rejects (a database
 * that won't open holds nothing).
 */
export async function clearOfflineData(): Promise<void> {
  generation += 1;
  try {
    await offlineDb.transaction('rw', [offlineDb.songFiles, offlineDb.queryCache], async () => {
      await offlineDb.songFiles.clear();
      await offlineDb.queryCache.clear();
    });
  } catch {
    // Nothing more to do: the database is unusable, so there is nothing in it to read back either.
  }
}

/**
 * Deletes the user's writes that never reached the server, another tab's
 * included. Only for "Sign out anyway", once the user has been told what goes
 * and the device is signed out. `listed` is the rows the question was counted
 * from: only those go, so a write queued after the list was drawn, which
 * nobody was told about, stays for the user's next sign-in. Without it (the
 * outbox couldn't be read, and the question said so without a count) every
 * row of the user's goes. Never rejects; rows that couldn't be deleted are
 * sent when the user signs in here again, which loses nothing.
 */
export async function discardUnsentWrites(
  userId: string,
  listed?: readonly string[] | null,
): Promise<void> {
  try {
    const theirs = offlineDb.outbox.where('userId').equals(userId);
    if (listed) {
      const ids = new Set(listed);
      await theirs.and((entry) => ids.has(entry.id)).delete();
    } else {
      await theirs.delete();
    }
  } catch {
    // See above.
  }
}
