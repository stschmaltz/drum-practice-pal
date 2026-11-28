import {
  DEFAULT_OLDER_THAN_HOURS,
  findOrphanFiles,
  isSongFilePath,
  parseSweepArgs,
  sweepRefusal,
  sweepTargetFrom,
  type StoredObject,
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
