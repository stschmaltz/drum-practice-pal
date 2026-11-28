import {
  DEFAULT_OLDER_THAN_HOURS,
  findOrphanFiles,
  hoursToMs,
  isSongFilePath,
  parseSweepArgs,
  sweepRefusal,
  sweepTargetFrom,
  sweepTargetLine,
  type StoredObject,
  type SweepEnv,
  type SweepOptions,
  type SweepTarget,
} from '../../scripts/orphan-files.ts';
import { songFilePath } from '../../src/lib/schema.ts';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const SONG_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SONG_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SONG_3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const NOW = new Date('2026-11-28T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function hoursAgo(hours: number): string {
  return new Date(NOW.getTime() - hours * HOUR_MS).toISOString();
}

function stored(path: string, hours = 48, updatedHours = hours): StoredObject {
  return { path, createdAt: hoursAgo(hours), updatedAt: hoursAgo(updatedHours) };
}

const rules = { now: NOW, olderThanMs: DAY_MS };

describe('isSongFilePath', () => {
  it.each([
    [songFilePath(USER_A, SONG_1), true],
    [`${USER_A}/${SONG_1}.gp5`, false],
    [`${USER_A}/${SONG_1}`, false],
    [`${USER_A}/notes.gp`, false],
    [`${USER_A}/sub/${SONG_1}.gp`, false],
    [`${SONG_1}.gp`, false],
    [`not-a-user/${SONG_1}.gp`, false],
    [`${USER_A}/${SONG_1.toUpperCase()}.gp`, false],
    ['', false],
  ])('%s is a song file path: %s', (path, expected) => {
    expect(isSongFilePath(path)).toBe(expected);
  });
});

describe('findOrphanFiles', () => {
  it('lists a file with no songs row and leaves one that has its row', () => {
    const live = songFilePath(USER_A, SONG_1);
    const orphan = songFilePath(USER_A, SONG_2);
    expect(findOrphanFiles([stored(live), stored(orphan)], new Set([live]), rules)).toEqual([
      { path: orphan, reason: 'no-song-row', lastWrittenAt: hoursAgo(48), oldEnough: true },
    ]);
  });

  it('lists nothing when every file has its row', () => {
    const paths = [songFilePath(USER_A, SONG_1), songFilePath(USER_B, SONG_2)];
    expect(
      findOrphanFiles(
        paths.map((p) => stored(p)),
        new Set(paths),
        rules,
      ),
    ).toEqual([]);
  });

  it("does not take another user's row at the same song id for this file's", () => {
    const mine = songFilePath(USER_A, SONG_1);
    const theirs = songFilePath(USER_B, SONG_1);
    const orphans = findOrphanFiles([stored(mine)], new Set([theirs]), rules);
    expect(orphans.map((o) => o.path)).toEqual([mine]);
  });

  it('lists an object whose path is not a song file path, row or no row', () => {
    const odd = `${USER_A}/notes.txt`;
    const nested = `${USER_A}/old/${SONG_1}.gp`;
    const root = 'stray.gp';
    const orphans = findOrphanFiles(
      [stored(odd), stored(nested), stored(root)],
      new Set([odd]),
      rules,
    );
    expect(orphans.map((o) => [o.path, o.reason])).toEqual([
      [odd, 'not-a-song-path'],
      [nested, 'not-a-song-path'],
      [root, 'not-a-song-path'],
    ]);
  });

  it('marks an orphan old enough only once it is older than the limit', () => {
    const age = (hours: number) =>
      findOrphanFiles([stored(songFilePath(USER_A, SONG_1), hours)], new Set(), rules)[0]
        ?.oldEnough;
    expect(age(0)).toBe(false);
    expect(age(23.99)).toBe(false);
    // Exactly a day is not yet "older than a day".
    expect(age(24)).toBe(false);
    expect(age(24.01)).toBe(true);
    expect(age(24 * 30)).toBe(true);
  });

  it('goes by the later of created and updated: a file written again today is new', () => {
    const path = songFilePath(USER_A, SONG_1);
    const [orphan] = findOrphanFiles([stored(path, 72, 1)], new Set(), rules);
    expect(orphan).toMatchObject({ lastWrittenAt: hoursAgo(1), oldEnough: false });
  });

  it('never calls a file old enough when its age cannot be read', () => {
    const path = songFilePath(USER_A, SONG_1);
    const unreadable: StoredObject[] = [
      { path, createdAt: null, updatedAt: null },
      { path, createdAt: 'yesterday-ish', updatedAt: null },
      { path, createdAt: hoursAgo(72), updatedAt: 'garbage' },
    ];
    for (const object of unreadable) {
      expect(findOrphanFiles([object], new Set(), rules)[0]?.oldEnough).toBe(false);
    }
  });

  it('calls a file from the future (a clock that disagrees) too new', () => {
    const path = songFilePath(USER_A, SONG_1);
    expect(findOrphanFiles([stored(path, -5)], new Set(), rules)[0]?.oldEnough).toBe(false);
  });

  it('with a limit of 0 takes any file whose age is known', () => {
    const path = songFilePath(USER_A, SONG_3);
    const zero = { now: NOW, olderThanMs: 0 };
    expect(findOrphanFiles([stored(path, 0.001)], new Set(), zero)[0]?.oldEnough).toBe(true);
    expect(
      findOrphanFiles([{ path, createdAt: null, updatedAt: null }], new Set(), zero)[0]?.oldEnough,
    ).toBe(false);
  });

  it('keeps the order the objects were listed in', () => {
    const paths = [SONG_3, SONG_1, SONG_2].map((song) => songFilePath(USER_A, song));
    const orphans = findOrphanFiles(
      paths.map((p) => stored(p)),
      new Set(),
      rules,
    );
    expect(orphans.map((o) => o.path)).toEqual(paths);
  });
});

describe('parseSweepArgs', () => {
  const defaults: SweepOptions = {
    delete: false,
    users: null,
    olderThanHours: DEFAULT_OLDER_THAN_HOURS,
    yesDeleteOn: null,
    help: false,
  };

  function parsed(...argv: string[]): SweepOptions {
    const result = parseSweepArgs(argv);
    if (!result.ok) throw new Error(result.error);
    return result.options;
  }

  function refused(...argv: string[]): string {
    const result = parseSweepArgs(argv);
    if (result.ok) throw new Error('expected a refusal');
    return result.error;
  }

  it('is a dry run over every folder, a day old, by default', () => {
    expect(DEFAULT_OLDER_THAN_HOURS).toBe(24);
    expect(parsed()).toEqual(defaults);
    expect(parsed('--dry-run')).toEqual(defaults);
  });

  it('deletes only when asked', () => {
    expect(parsed('--delete')).toEqual({ ...defaults, delete: true });
  });

  it('takes users repeated, comma-separated or both, once each', () => {
    expect(parsed('--user', USER_A).users).toEqual([USER_A]);
    expect(parsed('--user', `${USER_A},${USER_B}`).users).toEqual([USER_A, USER_B]);
    expect(parsed('--user', USER_A, '--user', USER_B, '--user', USER_A).users).toEqual([
      USER_A,
      USER_B,
    ]);
    expect(parsed(`--user=${USER_A}`).users).toEqual([USER_A]);
  });

  it('takes a user id in upper case as the lower-case folder Storage has, once', () => {
    // Postgres writes a uuid in lower case and Storage's prefixes are case-sensitive: an
    // upper-case scope kept as typed reads no folder and reports a clean, empty sweep.
    const lower = 'abcdef12-3456-4abc-8def-abcdef123456';
    const other = 'fedcba98-7654-4fed-8cba-fedcba987654';
    const upper = lower.toUpperCase();
    expect(upper).not.toBe(lower);
    expect(parsed('--user', upper)).toEqual(parsed('--user', lower));
    expect(parsed(`--user=${upper}`).users).toEqual([lower]);
    expect(parsed('--user', `${upper},${lower}`).users).toEqual([lower]);
    expect(parsed('--user', lower, '--user', upper, '--user', other.toUpperCase()).users).toEqual([
      lower,
      other,
    ]);
  });

  it('refuses a user that is not a uuid, or none after the flag', () => {
    expect(refused('--user', 'demo@drumpal.test')).toMatch(/--user/);
    expect(refused('--user', `${USER_A},`)).toMatch(/--user/);
    expect(refused('--user', '../other')).toMatch(/--user/);
    expect(refused('--user')).toMatch(/--user/);
    // A flag is never taken as the value: `--user --delete` must not become "every user".
    expect(refused('--user', '--delete')).toMatch(/--user/);
  });

  it('takes --older-than in hours, and refuses anything but a number from 0 up', () => {
    expect(parsed('--older-than', '48').olderThanHours).toBe(48);
    expect(parsed('--older-than', '0').olderThanHours).toBe(0);
    expect(parsed('--older-than=1.5').olderThanHours).toBe(1.5);
    for (const bad of ['-1', 'a day', '', 'NaN', 'Infinity', '1d']) {
      expect(refused('--older-than', bad)).toMatch(/--older-than/);
    }
    expect(refused('--older-than')).toMatch(/--older-than/);
  });

  it('takes --yes-delete-on only with --delete', () => {
    expect(parsed('--delete', '--yes-delete-on', 'abc').yesDeleteOn).toBe('abc');
    expect(refused('--yes-delete-on', 'abc')).toMatch(/--delete/);
    expect(refused('--delete', '--yes-delete-on')).toMatch(/--yes-delete-on/);
  });

  it('refuses --dry-run with --delete, and anything it does not know', () => {
    expect(refused('--dry-run', '--delete')).toMatch(/--dry-run/);
    expect(refused('--delet')).toMatch(/--delet/);
    expect(refused('--force')).toMatch(/--force/);
    expect(refused(USER_A)).toContain(USER_A);
  });

  it('reads --help', () => {
    expect(parsed('--help').help).toBe(true);
  });
});

describe('sweepTargetFrom', () => {
  const local = () => ({ url: 'http://127.0.0.1:54321', secretKey: 'sb_secret_local' });
  const HOSTED = 'https://abcdefghijklmnopqrst.supabase.co';

  it('is the local stack when nothing names another', () => {
    expect(sweepTargetFrom({}, local)).toEqual({
      url: 'http://127.0.0.1:54321',
      secretKey: 'sb_secret_local',
      local: true,
      ref: '127.0.0.1:54321',
    });
  });

  it('is the hosted project only when both of its variables are given', () => {
    const neverAsked = () => {
      throw new Error('the local stack was asked for');
    };
    const env = { SWEEP_SUPABASE_URL: HOSTED, SWEEP_SUPABASE_SECRET_KEY: 'sb_secret_hosted' };
    expect(sweepTargetFrom(env, neverAsked)).toEqual({
      url: HOSTED,
      secretKey: 'sb_secret_hosted',
      local: false,
      ref: 'abcdefghijklmnopqrst',
    });
  });

  it('refuses half a target rather than falling back to the other', () => {
    expect(() => sweepTargetFrom({ SWEEP_SUPABASE_URL: HOSTED }, local)).toThrow(
      /SWEEP_SUPABASE_SECRET_KEY/,
    );
    expect(() => sweepTargetFrom({ SWEEP_SUPABASE_SECRET_KEY: 'k' }, local)).toThrow(
      /SWEEP_SUPABASE_URL/,
    );
  });

  it("refuses a default target that is not local (the other scripts' variables set to a hosted project)", () => {
    const hostedByDefault = () => ({ url: HOSTED, secretKey: 'sb_secret_hosted' });
    expect(() => sweepTargetFrom({}, hostedByDefault)).toThrow(/SWEEP_SUPABASE_URL/);
  });

  it('refuses a URL it cannot read, and never repeats a key in what it says', () => {
    const env = { SWEEP_SUPABASE_URL: 'not a url', SWEEP_SUPABASE_SECRET_KEY: 'sb_secret_hosted' };
    let message = '';
    try {
      sweepTargetFrom(env, local);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/SWEEP_SUPABASE_URL/);
    expect(message).not.toContain('sb_secret_hosted');
  });

  it('names a host that is not a Supabase project by its whole host', () => {
    const env = {
      SWEEP_SUPABASE_URL: 'https://db.example.com',
      SWEEP_SUPABASE_SECRET_KEY: 'k',
    };
    expect(sweepTargetFrom(env, local)).toMatchObject({ local: false, ref: 'db.example.com' });
  });

  it('calls a loopback URL given explicitly local too', () => {
    const env = { SWEEP_SUPABASE_URL: 'http://localhost:54421', SWEEP_SUPABASE_SECRET_KEY: 'k' };
    expect(sweepTargetFrom(env, local)).toMatchObject({ local: true, ref: 'localhost:54421' });
  });
});

describe('sweepRefusal', () => {
  const localTarget: SweepTarget = {
    url: 'http://127.0.0.1:54321',
    secretKey: 'k',
    local: true,
    ref: '127.0.0.1:54321',
  };
  const hosted: SweepTarget = {
    url: 'https://abcdefghijklmnopqrst.supabase.co',
    secretKey: 'k',
    local: false,
    ref: 'abcdefghijklmnopqrst',
  };
  const options = (overrides: Partial<SweepOptions> = {}): SweepOptions => ({
    delete: false,
    users: null,
    olderThanHours: 24,
    yesDeleteOn: null,
    help: false,
    ...overrides,
  });

  it('lets a dry run through anywhere', () => {
    expect(sweepRefusal(options(), localTarget)).toBeNull();
    expect(sweepRefusal(options(), hosted)).toBeNull();
    expect(sweepRefusal(options({ olderThanHours: 0 }), hosted)).toBeNull();
  });

  it('lets --delete through on the local stack', () => {
    expect(sweepRefusal(options({ delete: true }), localTarget)).toBeNull();
    expect(sweepRefusal(options({ delete: true, olderThanHours: 0 }), localTarget)).toBeNull();
  });

  it('refuses --delete on a hosted project without its ref spelled out', () => {
    expect(sweepRefusal(options({ delete: true }), hosted)).toMatch(
      /--yes-delete-on abcdefghijklmnopqrst/,
    );
    expect(sweepRefusal(options({ delete: true, yesDeleteOn: 'another' }), hosted)).toMatch(
      /--yes-delete-on abcdefghijklmnopqrst/,
    );
    expect(
      sweepRefusal(options({ delete: true, yesDeleteOn: 'abcdefghijklmnopqrst' }), hosted),
    ).toBeNull();
  });

  it('refuses a --yes-delete-on that names another target, local included', () => {
    expect(
      sweepRefusal(options({ delete: true, yesDeleteOn: 'abcdefghijklmnopqrst' }), localTarget),
    ).toMatch(/127\.0\.0\.1:54321/);
  });

  it('refuses to delete files under a day old on a hosted project', () => {
    const confirmed = { delete: true, yesDeleteOn: 'abcdefghijklmnopqrst' };
    expect(sweepRefusal(options({ ...confirmed, olderThanHours: 23 }), hosted)).toMatch(
      /--older-than/,
    );
    expect(sweepRefusal(options({ ...confirmed, olderThanHours: 24 }), hosted)).toBeNull();
    expect(sweepRefusal(options({ ...confirmed, olderThanHours: 72 }), hosted)).toBeNull();
  });
});

// From here on: the Test stage's tables. Each row is one way of spelling a path, a
// time, a command line or a target, and what must come of it.

describe('isSongFilePath, spelled other ways', () => {
  const good = songFilePath(USER_A, SONG_1);
  it.each([
    ['a trailing slash', `${good}/`],
    ['a leading slash', `/${good}`],
    ['a doubled slash', `${USER_A}//${SONG_1}.gp`],
    ['a backslash', `${USER_A}\\${SONG_1}.gp`],
    ['an upper-case extension', `${USER_A}/${SONG_1}.GP`],
    ['an upper-case user folder', `${USER_A.replace('1', 'A').toUpperCase()}/${SONG_1}.gp`],
    ['the extension twice', `${good}.gp`],
    ['no song id', `${USER_A}/.gp`],
    ['a space before the name', `${USER_A}/ ${SONG_1}.gp`],
    ['a space after the name', `${good} `],
    ['a newline after the name', `${good}\n`],
    ['a song id in braces', `${USER_A}/{${SONG_1}}.gp`],
    ['a song id without its hyphens', `${USER_A}/${SONG_1.replaceAll('-', '')}.gp`],
    ['dots for a folder', `../${SONG_1}.gp`],
    ['a folder above the user', `gp-files/${good}`],
    ['two song files as one path', `${good}/${good}`],
    ['the user id alone', USER_A],
    ['a slash alone', '/'],
  ])('%s is not one', (_name, path) => {
    expect(isSongFilePath(path)).toBe(false);
    // So, row or no row, the sweep lists it as a file that doesn't belong.
    const [orphan] = findOrphanFiles([stored(path)], new Set([path, good]), rules);
    expect(orphan).toMatchObject({ path, reason: 'not-a-song-path' });
  });

  it('takes any uuid the database could hold, whatever its version', () => {
    const nil = '00000000-0000-0000-0000-000000000000';
    const v7 = '018f4e5a-7b3c-7d2e-9f10-a1b2c3d4e5f6';
    expect(isSongFilePath(songFilePath(nil, v7))).toBe(true);
  });
});

describe('findOrphanFiles, ages at the edges', () => {
  const path = songFilePath(USER_A, SONG_1);
  const oldEnough = (object: Partial<StoredObject>, olderThanMs = DAY_MS) =>
    findOrphanFiles([{ path, createdAt: null, updatedAt: null, ...object }], new Set(), {
      now: NOW,
      olderThanMs,
    })[0]?.oldEnough;

  // NOW is 2026-11-28T12:00:00Z. The limit is a day, so the edge is the 27th at 12:00Z.
  it.each([
    ['a millisecond under the limit', '2026-11-27T12:00:00.001Z', false],
    ['exactly at the limit', '2026-11-27T12:00:00.000Z', false],
    ['a millisecond over the limit', '2026-11-27T11:59:59.999Z', true],
    ['the edge, written in a zone west of UTC', '2026-11-27T05:00:00.000-07:00', false],
    ['just over, written in a zone west of UTC', '2026-11-27T04:59:59.999-07:00', true],
    ['the edge, written in a zone east of UTC', '2026-11-27T21:30:00.000+09:30', false],
    ['just over, written in a zone east of UTC', '2026-11-27T21:29:59.999+09:30', true],
    // The date alone would read as "yesterday" east of UTC and "two days ago" west of it.
    ['yesterday by the calendar but only 13 h ago', '2026-11-27T23:00:00.000Z', false],
    ['today by a calendar east of UTC, but 25 h ago', '2026-11-28T01:00:00.000+14:00', true],
    ['Postgres’ own spelling, microseconds and +00', '2026-11-27T11:59:59.999999+00:00', true],
    ['this very moment', NOW.toISOString(), false],
    ['a millisecond from now', '2026-11-28T12:00:00.001Z', false],
    ['next year', '2027-11-28T12:00:00.000Z', false],
    ['the epoch', '1970-01-01T00:00:00.000Z', true],
    ['an empty string', '', false],
    ['words', 'last Tuesday', false],
    // With no zone a time is read in this machine's own, so the same file would be a
    // day old on one laptop and not on another: never old enough, however long ago.
    ['a month ago with no zone', '2026-10-28T12:00:00.000', false],
    ['a month ago with no zone, Postgres’ spelling', '2026-10-28 12:00:00.123456', false],
    ['a month ago as an HTTP date', 'Wed, 28 Oct 2026 12:00:00 GMT', false],
    ['a month ago, Postgres’ spelling with its zone', '2026-10-28 12:00:00.123456+00', true],
    ['a month ago with an offset and no colon', '2026-10-28T12:00:00-0700', true],
    ['a month ago with a lower-case z', '2026-10-28T12:00:00z', true],
  ])('%s (%s): old enough is %s', (_name, stamp, expected) => {
    expect(oldEnough({ createdAt: stamp, updatedAt: stamp })).toBe(expected);
    // The same from either timestamp alone.
    expect(oldEnough({ createdAt: stamp })).toBe(expected);
    expect(oldEnough({ updatedAt: stamp })).toBe(expected);
  });

  it('a single timestamp in the future, or unreadable, outweighs an old one', () => {
    const old = hoursAgo(24 * 30);
    expect(oldEnough({ createdAt: old, updatedAt: hoursAgo(-1) })).toBe(false);
    expect(oldEnough({ createdAt: hoursAgo(-1), updatedAt: old })).toBe(false);
    expect(oldEnough({ createdAt: old, updatedAt: '' })).toBe(false);
    expect(oldEnough({ createdAt: 'null', updatedAt: old })).toBe(false);
    expect(oldEnough({ createdAt: old, updatedAt: old })).toBe(true);
  });

  it('with a limit of 0 still leaves the future and the unknown', () => {
    expect(oldEnough({ createdAt: NOW.toISOString() }, 0)).toBe(true);
    expect(oldEnough({ createdAt: hoursAgo(-0.001) }, 0)).toBe(false);
    expect(oldEnough({}, 0)).toBe(false);
    expect(oldEnough({ createdAt: 'soon' }, 0)).toBe(false);
  });

  it('says when an orphan was last written in UTC, whatever zone Storage wrote it in', () => {
    const [orphan] = findOrphanFiles(
      [{ path, createdAt: '2026-11-20T08:00:00+02:00', updatedAt: '2026-11-21T01:00:00-05:00' }],
      new Set(),
      rules,
    );
    expect(orphan?.lastWrittenAt).toBe('2026-11-21T06:00:00.000Z');
  });

  it('counts hours as hours', () => {
    expect(hoursToMs(24)).toBe(DAY_MS);
    expect(hoursToMs(0)).toBe(0);
    expect(hoursToMs(1.5)).toBe(90 * 60 * 1000);
  });
});

describe('parseSweepArgs, every way round', () => {
  const ok = (...argv: string[]) => {
    const result = parseSweepArgs(argv);
    return result.ok ? result.options : null;
  };

  it.each([
    [['--delete', '--dry-run']],
    [['--dry-run', '--delete']],
    [['--dry-run', '--user', USER_A, '--delete']],
    [['--delete', '--dry-run', '--dry-run']],
    [['--delete', '--help', '--dry-run']],
  ])('refuses %j: a dry run and a delete at once', (argv) => {
    expect(ok(...argv)).toBeNull();
  });

  it.each([
    [['--delete=true']],
    [['--delete=false']],
    [['--delete=']],
    [['--dry-run=false']],
    [['--help=1']],
    [['-delete']],
    [['-d']],
    [['delete']],
    [['--DELETE']],
    [['--delete ']],
    [['--delete', 'yes']],
    [['--delete', USER_A]],
    [['--no-dry-run']],
    [['--users', USER_A]],
    [['--older', '48']],
    [['--yes']],
    [['--yes-delete-on-abc']],
    [['--']],
    [['']],
    [['--delete', '']],
    [['—delete']],
  ])('refuses %j rather than guess', (argv) => {
    expect(ok(...argv)).toBeNull();
  });

  it.each([
    ['--user', '--delete'],
    ['--user', '--user'],
    ['--user', '--older-than'],
    ['--older-than', '--delete'],
    ['--older-than', '--user'],
    ['--yes-delete-on', '--delete'],
    ['--yes-delete-on', '--dry-run'],
    ['--yes-delete-on', '--yes-delete-on'],
  ])('refuses %s followed by %s: a flag is never another flag’s value', (flag, next) => {
    expect(ok('--delete', flag, next)).toBeNull();
    expect(ok(flag, next, USER_A)).toBeNull();
    expect(ok(flag, next, '48')).toBeNull();
  });

  it.each([
    ['an email', 'demo@drumpal.test'],
    ['a star', '*'],
    ['"all"', 'all'],
    ['an empty value', ''],
    ['a uuid and a trailing comma', `${USER_A},`],
    ['a leading comma', `,${USER_A}`],
    ['two commas', `${USER_A},,${USER_B}`],
    ['a space after the comma', `${USER_A}, ${USER_B}`],
    ['a uuid with a slash', `${USER_A}/`],
    ['a path under a uuid', `${USER_A}/old`],
    ['a parent folder', '..'],
    ['a uuid in braces', `{${USER_A}}`],
    ['a uuid short by one digit', USER_A.slice(0, -1)],
    ['a uuid with a newline', `${USER_A}\n`],
    ['a uuid with a space', ` ${USER_A}`],
    ['a percent sign for LIKE', `${USER_A.slice(0, 8)}%`],
  ])('refuses --user with %s', (_name, value) => {
    expect(ok('--user', value)).toBeNull();
    expect(ok(`--user=${value}`)).toBeNull();
    // A bad user after a good one must not leave the good one as the scope, nor none.
    expect(ok('--delete', '--user', USER_A, '--user', value)).toBeNull();
  });

  it('never widens the scope: a repeated --user adds, and no spelling gives "every folder"', () => {
    expect(ok('--user', USER_A, `--user=${USER_B}`)?.users).toEqual([USER_A, USER_B]);
    expect(ok('--user', `${USER_A},${USER_A}`)?.users).toEqual([USER_A]);
    expect(ok('--delete', '--user', USER_A)?.users).toEqual([USER_A]);
    expect(ok('--user', USER_A, '--delete')?.users).toEqual([USER_A]);
    expect(ok('--user=')).toBeNull();
  });

  it('takes the last of a repeated --older-than or --yes-delete-on', () => {
    expect(ok('--older-than', '48', '--older-than', '0')?.olderThanHours).toBe(0);
    expect(ok('--older-than=0', '--older-than=72')?.olderThanHours).toBe(72);
    expect(ok('--delete', '--yes-delete-on', 'a', '--yes-delete-on=b')?.yesDeleteOn).toBe('b');
    expect(ok('--delete', '--delete')?.delete).toBe(true);
  });

  it.each(['-1', '-0.5', '1,5', '24h', 'h', 'one', '1 2', '--1', 'NaN', '-Infinity', '0x', '1e'])(
    'refuses --older-than %s',
    (value) => {
      expect(ok('--older-than', value)).toBeNull();
      expect(ok(`--older-than=${value}`)).toBeNull();
    },
  );

  it('refuses a --yes-delete-on with nothing in it, with or without --delete', () => {
    expect(ok('--delete', '--yes-delete-on=')).toBeNull();
    expect(ok('--delete', '--yes-delete-on', '')).toBeNull();
    expect(ok('--yes-delete-on=abc')).toBeNull();
    expect(ok('--dry-run', '--yes-delete-on', 'abc')).toBeNull();
  });

  it('keeps an = inside a value', () => {
    expect(ok('--delete', '--yes-delete-on=a=b')?.yesDeleteOn).toBe('a=b');
  });
});

describe('sweepTargetFrom, a URL spelled other ways', () => {
  const never = () => {
    throw new Error('the local stack was asked for');
  };
  const target = (url: string) =>
    sweepTargetFrom({ SWEEP_SUPABASE_URL: url, SWEEP_SUPABASE_SECRET_KEY: 'k' }, never);

  it.each([
    ['http://127.0.0.1:54321', '127.0.0.1:54321'],
    ['http://127.0.0.1:54421', '127.0.0.1:54421'],
    ['http://127.0.0.1:54321/', '127.0.0.1:54321'],
    ['  http://127.0.0.1:54321  ', '127.0.0.1:54321'],
    ['http://localhost:54321', 'localhost:54321'],
    ['http://LOCALHOST:54321', 'localhost:54321'],
    ['http://localhost', 'localhost'],
    ['https://localhost:8443/', 'localhost:8443'],
    ['http://[::1]:54321', '[::1]:54321'],
    ['http://[0:0:0:0:0:0:0:1]:54321', '[::1]:54321'],
  ])('%s is the local stack, named %s', (url, ref) => {
    expect(target(url)).toMatchObject({ local: true, ref });
  });

  it.each([
    // A LAN address is another machine's stack, or anything else on the network.
    ['http://192.168.1.20:54321', '192.168.1.20:54321'],
    ['http://10.0.0.5:54321', '10.0.0.5:54321'],
    ['http://172.16.4.4:54321', '172.16.4.4:54321'],
    ['http://0.0.0.0:54321', '0.0.0.0:54321'],
    ['http://127.0.0.2:54321', '127.0.0.2:54321'],
    ['http://drum-laptop.local:54321', 'drum-laptop.local:54321'],
    // Names made to look local.
    ['http://localhost.evil.test:54321', 'localhost.evil.test:54321'],
    ['http://127.0.0.1.evil.test', '127.0.0.1.evil.test'],
    ['http://localhost.:54321', 'localhost.:54321'],
    ['https://abcdefghijklmnopqrst.supabase.co/?host=localhost', 'abcdefghijklmnopqrst'],
    ['https://abcdefghijklmnopqrst.supabase.co/#localhost', 'abcdefghijklmnopqrst'],
    // The hosted project, spelled other ways.
    ['https://abcdefghijklmnopqrst.supabase.co', 'abcdefghijklmnopqrst'],
    ['https://abcdefghijklmnopqrst.supabase.co/', 'abcdefghijklmnopqrst'],
    ['https://abcdefghijklmnopqrst.supabase.co:443', 'abcdefghijklmnopqrst'],
    ['https://abcdefghijklmnopqrst.supabase.co:8443', 'abcdefghijklmnopqrst'],
    ['https://ABCDEFGHIJKLMNOPQRST.SUPABASE.CO', 'abcdefghijklmnopqrst'],
    ['http://abcdefghijklmnopqrst.supabase.co', 'abcdefghijklmnopqrst'],
    [' https://abcdefghijklmnopqrst.supabase.co\n', 'abcdefghijklmnopqrst'],
    // Not Supabase's own domain: the whole host is the name.
    [
      'https://abcdefghijklmnopqrst.supabase.co.evil.test',
      'abcdefghijklmnopqrst.supabase.co.evil.test',
    ],
    ['https://evilsupabase.co', 'evilsupabase.co'],
    ['https://api.drumpal.example', 'api.drumpal.example'],
  ])('%s is NOT local, named %s', (url, ref) => {
    const found = target(url);
    expect(found).toMatchObject({ local: false, ref });
    // And so a delete there needs that name typed out, whatever else is given.
    const base = { users: null, olderThanHours: 24, help: false, delete: true };
    expect(sweepRefusal({ ...base, yesDeleteOn: null }, found)).not.toBeNull();
    expect(sweepRefusal({ ...base, yesDeleteOn: 'localhost' }, found)).not.toBeNull();
    expect(sweepRefusal({ ...base, yesDeleteOn: '127.0.0.1:54321' }, found)).not.toBeNull();
    expect(sweepRefusal({ ...base, yesDeleteOn: ref }, found)).toBeNull();
  });

  it.each([
    'not a url',
    'abcdefghijklmnopqrst',
    '//abcdefghijklmnopqrst.supabase.co',
    'abcdefghijklmnopqrst.supabase.co',
  ])('refuses %s, which is no URL', (url) => {
    expect(() => target(url)).toThrow(/SWEEP_SUPABASE_URL is not a URL/);
  });

  it('refuses the two variables the wrong way round without repeating either', () => {
    const env = {
      SWEEP_SUPABASE_URL: 'sb_secret_the_wrong_way_round',
      SWEEP_SUPABASE_SECRET_KEY: 'https://abcdefghijklmnopqrst.supabase.co',
    };
    let message = '';
    try {
      sweepTargetFrom(env, never);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBe('SWEEP_SUPABASE_URL is not a URL.');
  });

  const HOSTED_URL = 'https://abcdefghijklmnopqrst.supabase.co';
  it.each([
    [{ SWEEP_SUPABASE_URL: HOSTED_URL }],
    [{ SWEEP_SUPABASE_URL: HOSTED_URL, SWEEP_SUPABASE_SECRET_KEY: '' }],
    [{ SWEEP_SUPABASE_URL: HOSTED_URL, SWEEP_SUPABASE_SECRET_KEY: '  ' }],
    [{ SWEEP_SUPABASE_URL: 'http://127.0.0.1:54321' }],
    [{ SWEEP_SUPABASE_SECRET_KEY: 'sb_secret_hosted' }],
    [{ SWEEP_SUPABASE_URL: '', SWEEP_SUPABASE_SECRET_KEY: 'sb_secret_hosted' }],
    [{ SWEEP_SUPABASE_URL: ' \t', SWEEP_SUPABASE_SECRET_KEY: 'sb_secret_hosted' }],
  ] as [SweepEnv][])('refuses half a target, %j, and never asks for the local stack', (env) => {
    let message = '';
    try {
      sweepTargetFrom(env, never);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/^SWEEP_SUPABASE_(URL|SECRET_KEY) is set without SWEEP_SUPABASE_/);
    expect(message).not.toContain('sb_secret');
  });

  it('with both of its variables empty it is the local stack, as with neither', () => {
    const local = () => ({ url: 'http://127.0.0.1:54321', secretKey: 'sb_secret_local' });
    const env = { SWEEP_SUPABASE_URL: '', SWEEP_SUPABASE_SECRET_KEY: ' ' };
    expect(sweepTargetFrom(env, local)).toMatchObject({
      local: true,
      secretKey: 'sb_secret_local',
    });
  });

  it.each([
    HOSTED_URL,
    'http://192.168.1.20:54321',
    'http://localhost.evil.test:54321',
    'not a url',
    '',
  ])('refuses the shared variables pointing at "%s", for a dry run too', (url) => {
    const shared = () => ({ url, secretKey: 'sb_secret_shared' });
    let message = '';
    try {
      sweepTargetFrom({}, shared);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/not local/);
    expect(message).not.toContain('sb_secret_shared');
  });

  it('never takes its key from the shared variables when its own URL is given', () => {
    // The local stack's settings aren't read at all, so their key can't reach a hosted URL.
    expect(target(HOSTED_URL).secretKey).toBe('k');
  });
});

describe('the whole gate: command line and target together', () => {
  const HOSTED_REF = 'abcdefghijklmnopqrst';
  const HOSTED_URL = `https://${HOSTED_REF}.supabase.co`;
  const LOCAL_URL = 'http://127.0.0.1:54321';
  const targets: Record<string, { env: SweepEnv; shared: string }> = {
    local: { env: {}, shared: LOCAL_URL },
    'local, named by the sweep’s own variables': {
      env: { SWEEP_SUPABASE_URL: LOCAL_URL, SWEEP_SUPABASE_SECRET_KEY: 'k' },
      shared: HOSTED_URL,
    },
    hosted: {
      env: { SWEEP_SUPABASE_URL: HOSTED_URL, SWEEP_SUPABASE_SECRET_KEY: 'k' },
      shared: LOCAL_URL,
    },
    'a LAN address': {
      env: { SWEEP_SUPABASE_URL: 'http://192.168.1.20:54321', SWEEP_SUPABASE_SECRET_KEY: 'k' },
      shared: LOCAL_URL,
    },
    'hosted by the shared variables only': { env: {}, shared: HOSTED_URL },
    'hosted, URL only': { env: { SWEEP_SUPABASE_URL: HOSTED_URL }, shared: LOCAL_URL },
    'key only': { env: { SWEEP_SUPABASE_SECRET_KEY: 'k' }, shared: LOCAL_URL },
  };

  type Outcome = 'refused' | 'help' | 'dry run' | 'delete';

  /** What `main()` in sweep-orphan-files.ts does with a command line and an environment. */
  function outcome(argv: string[], targetName: string): { outcome: Outcome; local?: boolean } {
    const args = parseSweepArgs(argv);
    if (!args.ok) return { outcome: 'refused' };
    if (args.options.help) return { outcome: 'help' };
    const { env, shared } = targets[targetName]!;
    let target: SweepTarget;
    try {
      target = sweepTargetFrom(env, () => ({ url: shared, secretKey: 'shared-key' }));
    } catch {
      return { outcome: 'refused' };
    }
    if (sweepRefusal(args.options, target) !== null) return { outcome: 'refused' };
    return { outcome: args.options.delete ? 'delete' : 'dry run', local: target.local };
  }

  const flagSets: string[][] = [
    [],
    ['--dry-run'],
    ['--delete'],
    ['--delete', '--dry-run'],
    ['--user', USER_A],
    ['--user', 'everyone'],
    ['--older-than', '0'],
    ['--older-than', '23.9'],
    ['--older-than', '24'],
    ['--older-than', '720'],
    ['--yes-delete-on', HOSTED_REF],
    ['--yes-delete-on', `${HOSTED_REF}.supabase.co`],
    ['--yes-delete-on', HOSTED_REF.toUpperCase()],
    ['--yes-delete-on', 'local'],
    ['--yes-delete-on', '127.0.0.1:54321'],
    ['--yes-delete-on', '192.168.1.20:54321'],
    ['--yes-delete-on'],
    ['--force'],
    ['--yes'],
    ['--help'],
  ];

  /** Every pair of flag sets, both ways round, with and without `--delete` in front. */
  const commandLines: string[][] = [];
  for (const first of flagSets) {
    for (const second of flagSets) {
      commandLines.push([...first, ...second]);
      commandLines.push(['--delete', ...first, ...second]);
    }
  }

  it('builds enough command lines to mean something', () => {
    expect(commandLines.length).toBe(800);
    const outcomes = new Set(
      Object.keys(targets).flatMap((name) =>
        commandLines.map((argv) => outcome(argv, name).outcome),
      ),
    );
    expect(outcomes).toEqual(new Set(['refused', 'help', 'dry run', 'delete']));
  });

  it.each(Object.keys(targets))('on %s, nothing deletes without --delete', (name) => {
    for (const argv of commandLines) {
      if (outcome(argv, name).outcome === 'delete') expect(argv).toContain('--delete');
    }
  });

  it.each(Object.keys(targets))('on %s, nothing deletes with --dry-run or --help given', (name) => {
    for (const argv of commandLines) {
      if (argv.includes('--dry-run') || argv.includes('--help')) {
        expect(outcome(argv, name).outcome, argv.join(' ')).not.toBe('delete');
      }
    }
  });

  it.each([
    ['hosted', HOSTED_REF],
    ['a LAN address', '192.168.1.20:54321'],
  ])('on %s, a delete has its name typed out last and no --older-than under 24', (name, ref) => {
    let deletes = 0;
    for (const argv of commandLines) {
      const result = outcome(argv, name);
      if (result.outcome !== 'delete') continue;
      deletes++;
      const line = argv.join(' ');
      expect(result.local).toBe(false);
      // The name that counts is the last one given, and it is this target's exactly.
      const named = argv.flatMap((arg, i) => (arg === '--yes-delete-on' ? [argv[i + 1]] : []));
      expect(named.at(-1), line).toBe(ref);
      const ages = argv.flatMap((arg, i) => (arg === '--older-than' ? [Number(argv[i + 1])] : []));
      expect(ages.length === 0 || ages.at(-1)! >= 24, line).toBe(true);
    }
    // The rule isn't satisfied by refusing everything.
    expect(deletes).toBeGreaterThan(0);
  });

  it.each(['hosted by the shared variables only', 'hosted, URL only', 'key only'])(
    'on %s, nothing runs at all, not even a dry run',
    (name) => {
      for (const argv of commandLines) {
        expect(['refused', 'help'], argv.join(' ')).toContain(outcome(argv, name).outcome);
      }
    },
  );

  it.each(['local', 'local, named by the sweep’s own variables'])(
    'on %s, a delete needs no name, and is refused with another target’s',
    (name) => {
      const run = (...argv: string[]) => outcome(argv, name).outcome;
      expect(outcome(['--delete'], name)).toEqual({ outcome: 'delete', local: true });
      expect(run('--delete', '--older-than', '0')).toBe('delete');
      expect(run('--delete', '--yes-delete-on', '127.0.0.1:54321')).toBe('delete');
      expect(run('--delete', '--yes-delete-on', HOSTED_REF)).toBe('refused');
      expect(run('--delete', '--yes-delete-on', 'localhost:54321')).toBe('refused');
    },
  );

  it.each([
    [['--delete'], 'refused'],
    [['--delete', '--yes-delete-on', HOSTED_REF], 'delete'],
    [
      ['--delete', `--yes-delete-on=${HOSTED_REF}`, '--user', USER_A, '--older-than', '48'],
      'delete',
    ],
    [['--delete', '--yes-delete-on', HOSTED_REF, '--older-than', '24'], 'delete'],
    [['--delete', '--yes-delete-on', HOSTED_REF, '--older-than', '23.999'], 'refused'],
    [['--delete', '--yes-delete-on', HOSTED_REF, '--older-than', '0'], 'refused'],
    [
      ['--delete', '--yes-delete-on', HOSTED_REF, '--older-than', '48', '--older-than', '1'],
      'refused',
    ],
    [['--delete', '--yes-delete-on', HOSTED_REF, '--yes-delete-on', 'other'], 'refused'],
    [['--delete', '--yes-delete-on', ` ${HOSTED_REF}`], 'refused'],
    [['--delete', '--yes-delete-on', `${HOSTED_REF}.supabase.co`], 'refused'],
    [['--delete', '--yes-delete-on', HOSTED_URL], 'refused'],
    [['--delete', '--yes-delete-on', HOSTED_REF.toUpperCase()], 'refused'],
    [['--delete', '--yes-delete-on', HOSTED_REF.slice(0, -1)], 'refused'],
    [['--delete', '--yes-delete-on', '*'], 'refused'],
    [['--delete', '--yes-delete-on', 'yes'], 'refused'],
    [['--delete', '--yes-delete-on', 'true'], 'refused'],
    [['--delete', '--yes-delete-on', '--user', USER_A], 'refused'],
    [['--yes-delete-on', HOSTED_REF], 'refused'],
    [['--older-than', '0'], 'dry run'],
    [['--user', USER_A], 'dry run'],
    [[], 'dry run'],
  ] as [string[], Outcome][])('on the hosted project, %j is: %s', (argv, expected) => {
    expect(outcome(argv, 'hosted').outcome).toBe(expected);
  });
});

// From Review: a URL can carry a username and password, and neither may reach the screen.
describe('a target URL with a username or password in it', () => {
  const never = () => {
    throw new Error('the local stack was asked for');
  };
  const PASSWORD = 'hunter2-not-for-the-screen';

  it.each([
    `http://user:${PASSWORD}@127.0.0.1:54321`,
    `https://user:${PASSWORD}@abcdefghijklmnopqrst.supabase.co`,
    `https://${PASSWORD}@abcdefghijklmnopqrst.supabase.co`,
    `https://:${PASSWORD}@abcdefghijklmnopqrst.supabase.co`,
    // A loopback name where the username goes: the hosted project, made to look local.
    'https://localhost@abcdefghijklmnopqrst.supabase.co',
    'https://127.0.0.1:54321@abcdefghijklmnopqrst.supabase.co',
  ])('is refused as the sweep’s own URL, without being repeated: %s', (url) => {
    // fetch refuses such a URL and says the whole of it in its error, so it never works
    // and would print the password when the first request failed.
    let message = '';
    try {
      sweepTargetFrom({ SWEEP_SUPABASE_URL: url, SWEEP_SUPABASE_SECRET_KEY: 'k' }, never);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/SWEEP_SUPABASE_URL.*username or password/);
    expect(message).not.toContain(PASSWORD);
  });

  it('is refused from the shared variables too', () => {
    const local = () => ({ url: `http://user:${PASSWORD}@127.0.0.1:54321`, secretKey: 'k' });
    let message = '';
    try {
      sweepTargetFrom({}, local);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/username or password/);
    expect(message).not.toContain(PASSWORD);
  });

  it.each([
    [
      'http://127.0.0.1:54321',
      true,
      'Target: 127.0.0.1:54321 (local stack) http://127.0.0.1:54321',
    ],
    [
      'https://abcdefghijklmnopqrst.supabase.co/',
      false,
      'Target: abcdefghijklmnopqrst (NOT LOCAL) https://abcdefghijklmnopqrst.supabase.co',
    ],
    // Whatever a target is built from, its line shows the origin and nothing more.
    [
      `https://user:${PASSWORD}@abcdefghijklmnopqrst.supabase.co/x?apikey=${PASSWORD}#${PASSWORD}`,
      false,
      'Target: abcdefghijklmnopqrst (NOT LOCAL) https://abcdefghijklmnopqrst.supabase.co',
    ],
  ])('the first line of output shows only the origin of %s', (url, local, line) => {
    const target: SweepTarget = {
      url,
      secretKey: 'k',
      local,
      ref: local ? '127.0.0.1:54321' : 'abcdefghijklmnopqrst',
    };
    expect(sweepTargetLine(target)).toBe(line);
  });
});
