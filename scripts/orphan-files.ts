/**
 * The rules of the orphan-file sweep (`npm run db:sweep`), with no client and no I/O:
 * which stored objects are orphans, which are old enough to remove, what the command
 * line means, which project it points at and when it must refuse. The reading and
 * removing is in `orphan-sweep.ts`, the command in `sweep-orphan-files.ts`.
 *
 * An orphan is an object in `gp-files` with no songs row whose `file_path` is its path
 * (a failed rollback, a deleted user, an upload whose insert answer was lost), or one
 * whose path is not `songFilePath()`'s shape at all.
 */
import { isUuid } from '../src/lib/randomUuid.ts';
import { songFilePath } from '../src/lib/schema.ts';
import { isLocalSupabaseUrl } from '../src/lib/supabaseConfig.ts';

const HOUR_MS = 60 * 60 * 1000;

/**
 * An upload whose insert answer was lost keeps its file on purpose, because the insert
 * may still commit (AGENTS.md, Polish and release). A day is far past any such insert.
 */
export const DEFAULT_OLDER_THAN_HOURS = 24;

/** One object in the bucket, by its whole path, with Storage's own timestamps. */
export interface StoredObject {
  path: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export type OrphanReason = 'no-song-row' | 'not-a-song-path';

export interface OrphanFile {
  path: string;
  reason: OrphanReason;
  /** The later of created and updated; null when neither can be read. */
  lastWrittenAt: string | null;
  /** Whether `--delete` may remove it: written longer ago than the limit, for certain. */
  oldEnough: boolean;
}

export interface OrphanRules {
  now: Date;
  olderThanMs: number;
}

const SONG_FILE_SUFFIX = '.gp';

/** Whether a path is exactly what `songFilePath()` builds for some user and song. */
export function isSongFilePath(path: string): boolean {
  const [userId, fileName, ...rest] = path.split('/');
  if (userId === undefined || fileName === undefined || rest.length > 0) return false;
  // Postgres writes a uuid in lower case, so no row's file_path has any other.
  if (path !== path.toLowerCase()) return false;
  if (!fileName.endsWith(SONG_FILE_SUFFIX)) return false;
  const songId = fileName.slice(0, -SONG_FILE_SUFFIX.length);
  return isUuid(userId) && isUuid(songId) && songFilePath(userId, songId) === path;
}

/** Ends in "Z" or an offset (+00, +00:00, -0700), as Storage's timestamps do. */
const SAYS_ITS_ZONE = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;

/**
 * When the object was last written, in ms. Null unless every timestamp it carries can
 * be read: a file whose age is in doubt is never old enough to remove.
 */
function lastWrittenMs(object: StoredObject): number | null {
  const stamps = [object.createdAt, object.updatedAt].filter((stamp) => stamp !== null);
  if (stamps.length === 0) return null;
  // A time with no zone is read in this machine's own, so it could be hours out.
  if (stamps.some((stamp) => !SAYS_ITS_ZONE.test(stamp.trim()))) return null;
  const times = stamps.map((stamp) => Date.parse(stamp));
  if (times.some((time) => Number.isNaN(time))) return null;
  return Math.max(...times);
}

/**
 * The listed objects that no songs row accounts for, in the order they were listed.
 * `songFilePaths` is every `songs.file_path` that could be one of these objects' rows.
 */
export function findOrphanFiles(
  objects: readonly StoredObject[],
  songFilePaths: ReadonlySet<string>,
  rules: OrphanRules,
): OrphanFile[] {
  const orphans: OrphanFile[] = [];
  for (const object of objects) {
    const shaped = isSongFilePath(object.path);
    if (shaped && songFilePaths.has(object.path)) continue;
    const written = lastWrittenMs(object);
    const age = written === null ? null : rules.now.getTime() - written;
    orphans.push({
      path: object.path,
      reason: shaped ? 'no-song-row' : 'not-a-song-path',
      lastWrittenAt: written === null ? null : new Date(written).toISOString(),
      // A limit of 0 still needs a known age that isn't in the future.
      oldEnough: age !== null && age >= 0 && (rules.olderThanMs === 0 || age > rules.olderThanMs),
    });
  }
  return orphans;
}

export function hoursToMs(hours: number): number {
  return hours * HOUR_MS;
}

export interface SweepOptions {
  delete: boolean;
  /** The user folders to look in and delete from; null for the whole bucket. */
  users: string[] | null;
  olderThanHours: number;
  /** The target's name, typed out, to allow `--delete` away from the local stack. */
  yesDeleteOn: string | null;
  help: boolean;
}

export type SweepArgs = { ok: true; options: SweepOptions } | { ok: false; error: string };

export const SWEEP_USAGE = `Usage: npm run db:sweep -- [options]

Lists the files in the gp-files bucket that no songs row points at. Changes nothing
unless --delete is given. The "--" after db:sweep is needed: without it npm keeps the
options for itself and the script sees none, which is a dry run.

  --user <uuid>[,<uuid>]   Only these users' folders (repeatable). Default: every folder.
  --delete                 Remove the orphans this run listed that are old enough.
  --older-than <hours>     How old an orphan must be to be removed. Default ${DEFAULT_OLDER_THAN_HOURS}.
  --yes-delete-on <name>   Required with --delete on anything but the local stack: the
                           target's name as the first line of output prints it.
  --dry-run                The default, spelled out. Not with --delete.
  --help                   This text.

Target: the local stack. A hosted project only when both SWEEP_SUPABASE_URL and
SWEEP_SUPABASE_SECRET_KEY are set.`;

function refuse(error: string): SweepArgs {
  return { ok: false, error };
}

/** Parses the command line after the script's name. Anything unknown is refused, not ignored. */
export function parseSweepArgs(argv: readonly string[]): SweepArgs {
  const options: SweepOptions = {
    delete: false,
    users: null,
    olderThanHours: DEFAULT_OLDER_THAN_HOURS,
    yesDeleteOn: null,
    help: false,
  };
  let dryRun = false;

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]!;
    const equals = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const flag = equals === -1 ? arg : arg.slice(0, equals);
    const inline = equals === -1 ? null : arg.slice(equals + 1);

    /** The flag's value: after `=`, or the next argument unless that is another flag. */
    const value = (): string | null => {
      if (inline !== null) return inline;
      const next = argv[index + 1];
      if (next === undefined || next.startsWith('--')) return null;
      index++;
      return next;
    };

    switch (flag) {
      case '--delete':
      case '--dry-run':
      case '--help':
        if (inline !== null) return refuse(`${flag} takes no value.`);
        if (flag === '--delete') options.delete = true;
        if (flag === '--dry-run') dryRun = true;
        if (flag === '--help') options.help = true;
        break;
      case '--user': {
        const ids = value()?.split(',') ?? [];
        if (ids.length === 0 || !ids.every(isUuid)) {
          return refuse('--user takes a user id (a uuid), or several separated by commas.');
        }
        // A uuid is valid in either case, but a user's folder is named as Postgres
        // writes the id, in lower case, and Storage's prefixes are case-sensitive: kept
        // as typed, an upper-case id would read no files and call that a clean sweep.
        const folders = ids.map((id) => id.toLowerCase());
        options.users = [...new Set([...(options.users ?? []), ...folders])];
        break;
      }
      case '--older-than': {
        const text = value();
        const hours = text === null || text.trim() === '' ? NaN : Number(text);
        if (!Number.isFinite(hours) || hours < 0) {
          return refuse('--older-than takes a number of hours, 0 or more.');
        }
        options.olderThanHours = hours;
        break;
      }
      case '--yes-delete-on': {
        const name = value();
        if (name === null || name === '') {
          return refuse('--yes-delete-on takes the name of the target to delete on.');
        }
        options.yesDeleteOn = name;
        break;
      }
      default:
        return refuse(`Unknown argument: ${arg}`);
    }
  }

  if (dryRun && options.delete) return refuse('--dry-run and --delete were both given.');
  if (options.yesDeleteOn !== null && !options.delete) {
    return refuse('--yes-delete-on only goes with --delete.');
  }
  return { ok: true, options };
}

export interface SweepTarget {
  url: string;
  /** Never printed. */
  secretKey: string;
  local: boolean;
  /** What the target is called: a hosted project's ref, otherwise the URL's host. */
  ref: string;
}

export interface SweepEnv {
  SWEEP_SUPABASE_URL?: string;
  SWEEP_SUPABASE_SECRET_KEY?: string;
}

const SUPABASE_HOST_SUFFIX = '.supabase.co';

function targetRef(url: URL): string {
  return url.hostname.endsWith(SUPABASE_HOST_SUFFIX)
    ? url.hostname.slice(0, -SUPABASE_HOST_SUFFIX.length)
    : url.host;
}

/**
 * fetch refuses a URL with a username or password and repeats the whole URL in its
 * error, so such a target could never be read and would print what it carries. Refused
 * here, by the variable's name only.
 */
function refuseUserinfo(url: URL, name: string): void {
  if (url.username !== '' || url.password !== '') {
    throw new Error(
      `${name} has a username or password in it. The key goes in its own variable, never in the URL.`,
    );
  }
}

/**
 * The first line the command prints: where it points. Only the URL's origin is shown,
 * so nothing a URL can carry besides (a username, a password, a query) reaches the screen.
 */
export function sweepTargetLine(target: SweepTarget): string {
  const place = target.local ? 'local stack' : 'NOT LOCAL';
  return `Target: ${target.ref} (${place}) ${new URL(target.url.trim()).origin}`;
}

/**
 * Which project the sweep reads (and, with `--delete`, removes from). The local stack
 * unless the sweep's own two variables name another: the variables the other scripts
 * share (`VITE_SUPABASE_URL`, `SUPABASE_SECRET_KEY`) can't point it at a hosted project,
 * so a shell left set up for something else never aims it there.
 */
export function sweepTargetFrom(
  env: SweepEnv,
  localEnv: () => { url: string; secretKey: string },
): SweepTarget {
  const explicitUrl = env.SWEEP_SUPABASE_URL?.trim() || undefined;
  const explicitKey = env.SWEEP_SUPABASE_SECRET_KEY?.trim() || undefined;

  if (explicitUrl === undefined && explicitKey === undefined) {
    const local = localEnv();
    if (!isLocalSupabaseUrl(local.url)) {
      throw new Error(
        'The local stack’s settings point at a project that is not local. To sweep a hosted project, set SWEEP_SUPABASE_URL and SWEEP_SUPABASE_SECRET_KEY.',
      );
    }
    const url = new URL(local.url.trim());
    refuseUserinfo(url, 'The local stack’s URL');
    return { ...local, local: true, ref: targetRef(url) };
  }
  if (explicitUrl === undefined) {
    throw new Error('SWEEP_SUPABASE_SECRET_KEY is set without SWEEP_SUPABASE_URL.');
  }
  if (explicitKey === undefined) {
    throw new Error('SWEEP_SUPABASE_URL is set without SWEEP_SUPABASE_SECRET_KEY.');
  }

  let url: URL;
  try {
    url = new URL(explicitUrl);
  } catch {
    throw new Error('SWEEP_SUPABASE_URL is not a URL.');
  }
  refuseUserinfo(url, 'SWEEP_SUPABASE_URL');
  return {
    url: explicitUrl,
    secretKey: explicitKey,
    local: isLocalSupabaseUrl(explicitUrl),
    ref: targetRef(url),
  };
}

/**
 * Why this run must not start, or null. The one check `--delete` passes before anything
 * is read: away from the local stack it needs the target's name typed out and files at
 * least a day old, and a name that is another target's is refused everywhere.
 */
export function sweepRefusal(options: SweepOptions, target: SweepTarget): string | null {
  if (!options.delete) return null;
  if (options.yesDeleteOn !== null && options.yesDeleteOn !== target.ref) {
    return `--yes-delete-on names ${options.yesDeleteOn}, but the target is ${target.ref}. To delete there, pass --yes-delete-on ${target.ref}.`;
  }
  if (target.local) return null;
  if (options.yesDeleteOn === null) {
    return `${target.ref} is not the local stack. To delete there, pass --yes-delete-on ${target.ref}.`;
  }
  if (options.olderThanHours < DEFAULT_OLDER_THAN_HOURS) {
    return `Away from the local stack --older-than can't be under ${DEFAULT_OLDER_THAN_HOURS} hours: a newer file may be an upload still being saved.`;
  }
  return null;
}
