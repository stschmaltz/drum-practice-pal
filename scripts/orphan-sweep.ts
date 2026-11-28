/**
 * The orphan-file sweep's reading and removing, over a secret-key client. The rules
 * (what an orphan is, what is old enough) are in `orphan-files.ts`; the command line
 * is `sweep-orphan-files.ts`. Tests call `runSweep` with their own clock.
 */
import { GP_FILES_BUCKET } from '../src/lib/schema.ts';
import {
  findOrphanFiles,
  isSongFilePath,
  type OrphanFile,
  type StoredObject,
} from './orphan-files.ts';
import type { DbClient } from './supabase-admin.ts';

/** At or under PostgREST's max_rows (1000), or a full page would look like the last. */
const DEFAULT_PAGE_SIZE = 500;
/**
 * How many objects one remove call takes. Those of them that could be a song's file go
 * in the re-check's URL (76 characters each), so few enough to fit in one.
 */
const REMOVE_BATCH_SIZE = 50;

export interface SweepRun {
  /** The user folders to look in; null for the whole bucket. */
  users: readonly string[] | null;
  delete: boolean;
  olderThanMs: number;
  now: Date;
  /** Smaller in tests, to prove every page is read. */
  pageSize?: number;
  /**
   * Called once the orphans are known, before anything is removed, and waited for:
   * tests change the bucket or `songs` here, between the listing and the delete.
   */
  onListed?: (orphans: readonly OrphanFile[], objectCount: number) => void | Promise<void>;
  /** Called with each batch as soon as it is gone, so a later failure can't hide it. */
  onRemoved?: (paths: readonly string[]) => void;
}

export interface SweepResult {
  objectCount: number;
  orphans: OrphanFile[];
  /** Paths this run removed. Empty on a dry run. */
  removed: string[];
  /** Orphans left because a songs row had appeared for them by the time of the delete. */
  claimed: string[];
}

/**
 * Adds every object under a folder of the bucket to `into`, subfolders included.
 * `storage.list` returns one page of one level, so this reads each level to its last
 * page. One list is filled in place: a folder's listing spread into `push(...)` is an
 * argument an object, and a large bucket is more arguments than a call takes.
 */
async function listFolder(
  admin: DbClient,
  folder: string,
  pageSize: number,
  into: StoredObject[],
): Promise<void> {
  const bucket = admin.storage.from(GP_FILES_BUCKET);
  const subfolders: string[] = [];

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await bucket.list(folder, {
      limit: pageSize,
      offset,
      // A total order, so the pages neither repeat nor skip an entry.
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) throw error;
    for (const entry of data) {
      const path = folder === '' ? entry.name : `${folder}/${entry.name}`;
      // A folder is listed as a name with no id; it is not an object itself.
      if (entry.id === null) subfolders.push(path);
      else {
        into.push({
          path,
          createdAt: entry.created_at ?? null,
          updatedAt: entry.updated_at ?? null,
        });
      }
    }
    if (data.length < pageSize) break;
  }

  for (const subfolder of subfolders) await listFolder(admin, subfolder, pageSize, into);
}

export async function listStoredObjects(
  admin: DbClient,
  users: readonly string[] | null,
  pageSize = DEFAULT_PAGE_SIZE,
): Promise<StoredObject[]> {
  const listed: StoredObject[] = [];
  for (const folder of users ?? ['']) await listFolder(admin, folder, pageSize, listed);
  // Pages are read by offset, so an upload that sorts earlier, landing between two of
  // them, moves the next page back by one and an entry comes twice. One object, once:
  // listed twice it would be asked of Storage twice, and the second time not be there.
  const byPath = new Map(listed.map((object) => [object.path, object]));
  return [...byPath.values()];
}

/** Every `songs.file_path` of the users in scope (of everyone, for null), page by page. */
export async function readSongFilePaths(
  admin: DbClient,
  users: readonly string[] | null,
  pageSize = DEFAULT_PAGE_SIZE,
): Promise<Set<string>> {
  const paths = new Set<string>();
  for (let from = 0; ; from += pageSize) {
    let query = admin.from('songs').select('file_path').not('file_path', 'is', null);
    if (users !== null) query = query.in('user_id', [...users]);
    const { data, error } = await query.order('id').range(from, from + pageSize - 1);
    if (error) throw error;
    for (const row of data) if (row.file_path !== null) paths.add(row.file_path);
    if (data.length < pageSize) return paths;
  }
}

/**
 * Which of these paths a songs row points at right now. Only a path of `songFilePath()`'s
 * shape is asked about: no row's `file_path` can be any other (the table's
 * `songs_file_path_matches_owner` check), and a stray's name can be long enough that a
 * batch of them wouldn't fit in the request's URL, which would stop every run there.
 */
async function pathsWithSongRow(admin: DbClient, paths: readonly string[]): Promise<Set<string>> {
  const couldHaveRow = paths.filter(isSongFilePath);
  if (couldHaveRow.length === 0) return new Set();
  const { data, error } = await admin
    .from('songs')
    .select('file_path')
    .in('file_path', couldHaveRow);
  if (error) throw error;
  return new Set(data.flatMap((row) => (row.file_path === null ? [] : [row.file_path])));
}

/**
 * Lists the orphans in scope and, with `delete`, removes those of them that are old
 * enough. The objects are listed before the songs are read, so a row inserted in
 * between counts for its file. Nothing is removed that this run didn't list, and each
 * batch is checked against `songs` once more just before it goes. Throws at the first
 * step that fails; `onRemoved` has by then reported what was already removed.
 */
export async function runSweep(admin: DbClient, run: SweepRun): Promise<SweepResult> {
  const objects = await listStoredObjects(admin, run.users, run.pageSize);
  const songFilePaths = await readSongFilePaths(admin, run.users, run.pageSize);
  const orphans = findOrphanFiles(objects, songFilePaths, {
    now: run.now,
    olderThanMs: run.olderThanMs,
  });
  const result: SweepResult = { objectCount: objects.length, orphans, removed: [], claimed: [] };
  await run.onListed?.(orphans, objects.length);
  if (!run.delete) return result;

  const bucket = admin.storage.from(GP_FILES_BUCKET);
  const toRemove = orphans.filter((orphan) => orphan.oldEnough).map((orphan) => orphan.path);
  for (let start = 0; start < toRemove.length; start += REMOVE_BATCH_SIZE) {
    const listed = toRemove.slice(start, start + REMOVE_BATCH_SIZE);
    const nowClaimed = await pathsWithSongRow(admin, listed);
    result.claimed.push(...listed.filter((path) => nowClaimed.has(path)));
    const batch = listed.filter((path) => !nowClaimed.has(path));
    if (batch.length === 0) continue;

    const { data, error } = await bucket.remove(batch);
    if (error) throw error;
    const gone = data.map((object) => object.name);
    result.removed.push(...gone);
    run.onRemoved?.(gone);
    // Storage answers with what it removed. Fewer than asked means something else is
    // changing the bucket, or a removal was refused without an error: stop here.
    const left = batch.filter((path) => !gone.includes(path));
    if (left.length > 0) {
      throw new Error(`Storage did not remove ${left.length} file(s): ${left.join(', ')}`);
    }
  }
  return result;
}
