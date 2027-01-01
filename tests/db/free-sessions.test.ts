// Unit 23's migration (20261206010000_free_sessions.sql) and Unit 33's `drill`
// (20270101120000_free_session_drill.sql) from the app's side:
// who can read and write a free practice session, which columns a client may
// send, the checks, and the two ways the app sends a session (the idempotent
// upsert and the keepalive request).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TablesInsert } from '../../src/lib/database.types.ts';
import {
  DRILL_KEY_MAX_LENGTH,
  FREE_BEAT_UNITS,
  FREE_BEATS_PER_BAR_MAX,
  FREE_BPM_MAX,
  FREE_BPM_MIN,
  SESSION_MAX_DURATION_SECONDS,
} from '../../src/lib/schema.ts';
import { localSupabaseEnv } from '../../scripts/local-supabase.ts';
import { admin, anonClient, createTestUser, deleteTestUser, PG, type TestUser } from './helpers';

// The app's own select (src/features/practice/freeSessions.ts), written out: that module imports
// through the `@/` alias, which the database test config doesn't have.
const FREE_SESSION_SELECT =
  'id, started_at, duration_seconds, bpm, beats_per_bar, beat_unit, drill';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();

type FreeSessionInsert = TablesInsert<'free_sessions'> & { id: string };

/** A valid 60-second free session at 120 in 4/4, as freeSessionInsert builds it. */
function freeSessionRow(
  userId: string,
  overrides: Record<string, unknown> = {},
): FreeSessionInsert {
  return {
    id: crypto.randomUUID(),
    user_id: userId,
    started_at: '2026-12-01T10:00:00.000Z',
    duration_seconds: 60,
    bpm: 120,
    beats_per_bar: 4,
    beat_unit: 4,
    drill: null,
    ...overrides,
  };
}

let a: TestUser;
let b: TestUser;

beforeAll(async () => {
  a = await createTestUser('free-sessions-a');
  b = await createTestUser('free-sessions-b');
});

afterAll(async () => {
  await deleteTestUser(a);
  await deleteTestUser(b);
});

async function freeSessionsAsAdmin(userId: string) {
  const { data, error } = await admin
    .from('free_sessions')
    .select('*')
    .eq('user_id', userId)
    .order('started_at')
    .order('id');
  if (error) throw error;
  return data;
}

const rowAsAdmin = async (id: string) => {
  const { data, error } = await admin.from('free_sessions').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
};

/** Setup: a session that must go in, as the user. A refusal fails the test here. */
async function insertFreeSession(user: TestUser, row: FreeSessionInsert): Promise<void> {
  const { error } = await user.client.from('free_sessions').insert(row);
  if (error) throw error;
}

/** The app's "insert, on conflict do nothing" (logSession in src/features/practice/sessionsApi.ts). */
const upsertAsApp = (user: TestUser, row: FreeSessionInsert) =>
  user.client.from('free_sessions').upsert(row, { onConflict: 'id', ignoreDuplicates: true });

/** The request keepaliveInsert builds (src/lib/keepaliveInsert.ts) for free_sessions, as that user. */
async function keepaliveAs(user: TestUser, row: FreeSessionInsert): Promise<Response> {
  const env = localSupabaseEnv();
  const session = await user.client.auth.getSession();
  if (session.error) throw session.error;
  const accessToken = session.data.session?.access_token;
  if (!accessToken) throw new Error('test user has no session');
  return fetch(`${env.url}/rest/v1/free_sessions?on_conflict=id`, {
    method: 'POST',
    keepalive: true,
    headers: {
      apikey: env.publishableKey,
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=ignore-duplicates,return=minimal',
    },
    body: JSON.stringify(row),
  });
}

describe('what the app writes', () => {
  it('round trips an optional backing key without imposing a catalogue on older builds', async () => {
    const row = freeSessionRow(a.id, { groove: 'z'.repeat(64), bpm: 240 });
    expect((await upsertAsApp(a, row)).error).toBeNull();
    expect(await rowAsAdmin(row.id)).toMatchObject({ groove: row.groove, bpm: 240 });
    const legacy = freeSessionRow(a.id);
    await insertFreeSession(a, legacy);
    expect(await rowAsAdmin(legacy.id)).toMatchObject({ groove: null });
    for (const groove of ['', 'x'.repeat(65)]) {
      const result = await upsertAsApp(a, freeSessionRow(a.id, { groove }));
      expect(result.error?.code).toBe(PG.CHECK_VIOLATION);
    }
  });

  it('inserts a session with the columns logSession sends, created_at from the server', async () => {
    const row = freeSessionRow(a.id, {
      started_at: fromNow(-120_000),
      duration_seconds: 95,
      bpm: 105,
      beats_per_bar: 7,
      beat_unit: 8,
    });
    const before = Date.now();
    const { error } = await upsertAsApp(a, row);
    expect(error).toBeNull();

    const saved = await rowAsAdmin(row.id);
    expect(saved).toMatchObject({
      id: row.id,
      user_id: a.id,
      duration_seconds: 95,
      bpm: 105,
      beats_per_bar: 7,
      beat_unit: 8,
    });
    expect(Date.parse(saved!.started_at)).toBe(Date.parse(row.started_at));
    expect(Date.parse(saved!.created_at)).toBeGreaterThanOrEqual(before - 5000);
  });

  it('a retry under the same id adds nothing and changes nothing', async () => {
    const row = freeSessionRow(a.id, { duration_seconds: 45 });
    expect((await upsertAsApp(a, row)).error).toBeNull();
    expect((await upsertAsApp(a, { ...row, duration_seconds: 999, bpm: 200 })).error).toBeNull();

    expect(await rowAsAdmin(row.id)).toMatchObject({ duration_seconds: 45, bpm: 120 });
  });

  it('the keepalive request logs it once, and again changes nothing', async () => {
    const row = freeSessionRow(a.id, { started_at: fromNow(-60_000) });
    const first = await keepaliveAs(a, row);
    expect(first.status).toBe(201);
    const second = await keepaliveAs(a, { ...row, duration_seconds: 500 });
    expect(second.ok).toBe(true);

    expect(await rowAsAdmin(row.id)).toMatchObject({ duration_seconds: 60 });
  });

  // Every meter the page offers (clickScore.ts, FREE_METERS), at both ends of its tempo: what
  // a session at the page's extremes sends, by both of the app's ways, and reads back as.
  it.each(
    (
      [
        [2, 4],
        [3, 4],
        [4, 4],
        [5, 4],
        [6, 8],
        [7, 8],
      ] as const
    ).flatMap(([beats, unit]) => [FREE_BPM_MIN, FREE_BPM_MAX].map((bpm) => ({ beats, unit, bpm }))),
  )(
    'takes $bpm BPM in $beats/$unit by the upsert and by keepalive, and reads each back as sent',
    async ({ beats, unit, bpm }) => {
      const sent = { bpm, beats_per_bar: beats, beat_unit: unit };
      const upserted = freeSessionRow(a.id, sent);
      expect((await upsertAsApp(a, upserted)).error).toBeNull();
      const keptAlive = freeSessionRow(a.id, sent);
      expect((await keepaliveAs(a, keptAlive)).status).toBe(201);

      const { data, error } = await a.client
        .from('free_sessions')
        .select(FREE_SESSION_SELECT)
        .in('id', [upserted.id, keptAlive.id]);
      expect(error).toBeNull();
      expect(data).toHaveLength(2);
      for (const row of data!) expect(row).toMatchObject({ ...sent, duration_seconds: 60 });
    },
  );

  it('a session of the 30-second minimum and one of the idle stop’s hour both go in whole', async () => {
    const shortest = freeSessionRow(a.id, { duration_seconds: 30 });
    const anHour = freeSessionRow(a.id, { duration_seconds: 3600 });
    expect((await upsertAsApp(a, shortest)).error).toBeNull();
    expect((await upsertAsApp(a, anHour)).error).toBeNull();

    expect(await rowAsAdmin(shortest.id)).toMatchObject({ duration_seconds: 30 });
    expect(await rowAsAdmin(anHour.id)).toMatchObject({ duration_seconds: 3600 });
  });

  it("is read back by the app's select, the owner's rows only, in start order", async () => {
    const early = freeSessionRow(a.id, { started_at: '2026-11-01T10:00:00.000Z', bpm: 88 });
    const late = freeSessionRow(a.id, { started_at: '2026-11-02T10:00:00.000Z', bpm: 99 });
    await insertFreeSession(a, late);
    await insertFreeSession(a, early);
    await insertFreeSession(b, freeSessionRow(b.id, { started_at: '2026-11-01T12:00:00.000Z' }));

    const { data, error } = await a.client
      .from('free_sessions')
      .select(FREE_SESSION_SELECT)
      .eq('user_id', a.id)
      .in('id', [early.id, late.id])
      .order('started_at')
      .order('id');
    expect(error).toBeNull();
    expect(data?.map((each) => each.bpm)).toEqual([88, 99]);
    expect(Object.keys(data![0]!).sort()).toEqual(FREE_SESSION_SELECT.split(', ').sort());
  });
});

describe('the drill it was on (Unit 33)', () => {
  it('goes in by the upsert and by keepalive, and is read back as sent', async () => {
    const upserted = freeSessionRow(a.id, { drill: 'single-paradiddle', bpm: 92 });
    expect((await upsertAsApp(a, upserted)).error).toBeNull();
    const keptAlive = freeSessionRow(a.id, { drill: 'single-paradiddle', bpm: 92 });
    expect((await keepaliveAs(a, keptAlive)).status).toBe(201);

    const { data, error } = await a.client
      .from('free_sessions')
      .select(FREE_SESSION_SELECT)
      .in('id', [upserted.id, keptAlive.id]);
    expect(error).toBeNull();
    expect(data).toHaveLength(2);
    for (const row of data!) expect(row).toMatchObject({ drill: 'single-paradiddle', bpm: 92 });
  });

  it('is null for the metronome alone, sent as null or, by the build before drills, not sent at all', async () => {
    const sentNull = freeSessionRow(a.id);
    expect((await upsertAsApp(a, sentNull)).error).toBeNull();
    const older: FreeSessionInsert & { id: string } = freeSessionRow(a.id);
    delete older.drill;
    expect((await upsertAsApp(a, older)).error).toBeNull();
    expect((await keepaliveAs(a, { ...older, id: crypto.randomUUID() })).status).toBe(201);

    expect(await rowAsAdmin(sentNull.id)).toMatchObject({ drill: null });
    expect(await rowAsAdmin(older.id)).toMatchObject({ drill: null });
  });

  it('can’t be changed once logged', async () => {
    const row = freeSessionRow(a.id, { drill: 'flam-tap' });
    await insertFreeSession(a, row);
    const update = await a.client
      .from('free_sessions')
      .update({ drill: 'flam-accent' })
      .eq('id', row.id);
    expect(update.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect(await rowAsAdmin(row.id)).toMatchObject({ drill: 'flam-tap' });
  });

  it('takes a key the app may no longer have, up to the longest one', async () => {
    const row = freeSessionRow(a.id, { drill: 'x'.repeat(DRILL_KEY_MAX_LENGTH) });
    await insertFreeSession(a, row);
    expect((await rowAsAdmin(row.id))?.drill).toHaveLength(DRILL_KEY_MAX_LENGTH);
  });

  it.each([
    ['a key that is too long', 'x'.repeat(DRILL_KEY_MAX_LENGTH + 1)],
    ['an empty key', ''],
    ['a name in place of a key', 'Single paradiddle'],
    ['a key with a line after it', 'flam-tap\n'],
  ])('refuses %s', async (_what, drill) => {
    const row = freeSessionRow(a.id, { drill });
    const { error } = await a.client.from('free_sessions').insert(row);
    expect(error?.code).toBe(PG.CHECK_VIOLATION);
    expect(await rowAsAdmin(row.id)).toBeNull();
  });
});

describe('grants', () => {
  it('refuses created_at from a client, and takes the server clock for the service role too', async () => {
    const refused = await a.client
      .from('free_sessions')
      .insert(freeSessionRow(a.id, { created_at: '2020-01-01T00:00:00.000Z' }));
    expect(refused.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);

    const row = freeSessionRow(a.id, { created_at: '2020-01-01T00:00:00.000Z' });
    const asService = await admin.from('free_sessions').insert(row);
    expect(asService.error).toBeNull();
    const saved = await rowAsAdmin(row.id);
    expect(Date.parse(saved!.created_at)).toBeGreaterThan(Date.parse('2026-01-01T00:00:00.000Z'));
  });

  it('gives a client no update and no delete', async () => {
    const row = freeSessionRow(a.id);
    await insertFreeSession(a, row);

    const update = await a.client
      .from('free_sessions')
      .update({ duration_seconds: 5 })
      .eq('id', row.id);
    expect(update.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    const remove = await a.client.from('free_sessions').delete().eq('id', row.id);
    expect(remove.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);

    expect(await rowAsAdmin(row.id)).toMatchObject({ duration_seconds: 60 });
  });

  it('gives anon nothing', async () => {
    const row = freeSessionRow(a.id);
    await insertFreeSession(a, row);
    const anon = anonClient();

    const read = await anon.from('free_sessions').select('id').eq('id', row.id);
    const write = await anon.from('free_sessions').insert(freeSessionRow(a.id));
    expect(read.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect(write.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
  });
});

describe('row-level security', () => {
  it("another user reads none of them, and can't log one as the owner", async () => {
    const row = freeSessionRow(a.id);
    await insertFreeSession(a, row);

    const asB = await b.client.from('free_sessions').select('id').eq('id', row.id);
    expect(asB.error).toBeNull();
    expect(asB.data).toEqual([]);

    const forged = freeSessionRow(a.id);
    const asOwner = await b.client.from('free_sessions').insert(forged);
    expect(asOwner.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect(await rowAsAdmin(forged.id)).toBeNull();
  });

  it("another user's session id changes nothing of theirs", async () => {
    const theirs = freeSessionRow(a.id, { duration_seconds: 77 });
    await insertFreeSession(a, theirs);

    // "On conflict do nothing" under an id that is taken, by someone who can't see the row.
    const { error } = await upsertAsApp(
      b,
      freeSessionRow(b.id, { id: theirs.id, duration_seconds: 5 }),
    );
    // Stopped as a duplicate, without a word: the id is taken, and nothing says by whom.
    expect(error).toBeNull();

    expect(await rowAsAdmin(theirs.id)).toMatchObject({ user_id: a.id, duration_seconds: 77 });
    expect((await freeSessionsAsAdmin(b.id)).some((row) => row.id === theirs.id)).toBe(false);
  });
});

describe('checks', () => {
  it.each<[string, Record<string, unknown>]>([
    ['a day exactly', { duration_seconds: SESSION_MAX_DURATION_SECONDS }],
    ['no time at all', { duration_seconds: 0 }],
    ['the slowest BPM', { bpm: FREE_BPM_MIN }],
    ['the fastest BPM', { bpm: FREE_BPM_MAX }],
    ['one beat to a bar', { beats_per_bar: 1 }],
    ['the most beats to a bar', { beats_per_bar: FREE_BEATS_PER_BAR_MAX }],
    ...FREE_BEAT_UNITS.map((unit): [string, Record<string, unknown>] => [
      `a beat unit of ${unit}`,
      { beat_unit: unit },
    ]),
    ['a start 23 hours ahead', { started_at: fromNow(23 * HOUR_MS) }],
    ['a start long past', { started_at: '2001-01-01T00:00:00.000Z' }],
  ])('accepts %s', async (_what, overrides) => {
    const row = freeSessionRow(a.id, overrides);
    const { error } = await a.client.from('free_sessions').insert(row);
    expect(error).toBeNull();
    expect(await rowAsAdmin(row.id)).not.toBeNull();
  });

  it.each([
    ['a second over a day', { duration_seconds: SESSION_MAX_DURATION_SECONDS + 1 }],
    ['a negative duration', { duration_seconds: -1 }],
    ['a BPM under the slowest', { bpm: FREE_BPM_MIN - 1 }],
    ['a BPM over the fastest', { bpm: FREE_BPM_MAX + 1 }],
    ['no beats to a bar', { beats_per_bar: 0 }],
    ['too many beats to a bar', { beats_per_bar: FREE_BEATS_PER_BAR_MAX + 1 }],
    ['a beat unit that is no note', { beat_unit: 3 }],
    ['a beat unit of 0', { beat_unit: 0 }],
  ])('refuses %s', async (_what, overrides) => {
    const row = freeSessionRow(a.id, overrides);
    const { error } = await a.client.from('free_sessions').insert(row);
    expect(error?.code).toBe(PG.CHECK_VIOLATION);
    expect(await rowAsAdmin(row.id)).toBeNull();
  });

  it.each([
    ['a BPM', { bpm: null }],
    ['beats to a bar', { beats_per_bar: null }],
    ['a beat unit', { beat_unit: null }],
    ['a duration', { duration_seconds: null }],
    ['a start', { started_at: null }],
  ])('refuses a row with no %s', async (_what, overrides) => {
    const row = freeSessionRow(a.id, overrides);
    const { error } = await a.client.from('free_sessions').insert(row);
    expect(error?.code).toBe(PG.NOT_NULL_VIOLATION);
    expect(await rowAsAdmin(row.id)).toBeNull();
  });

  it('refuses a BPM that is no whole number', async () => {
    const row = freeSessionRow(a.id, { bpm: 120.5 });
    const { error } = await a.client.from('free_sessions').insert(row);
    // An integer column: PostgREST can't read 120.5 into it.
    expect(error?.code).toBe(PG.INVALID_TEXT_REPRESENTATION);
    expect(await rowAsAdmin(row.id)).toBeNull();
  });

  it('refuses a start more than a day ahead, for the user and for the service role', async () => {
    const row = freeSessionRow(a.id, { started_at: fromNow(DAY_MS + HOUR_MS) });
    const asUser = await a.client.from('free_sessions').insert(row);
    expect(asUser.error?.code).toBe(PG.CHECK_VIOLATION);
    const asService = await admin.from('free_sessions').insert(row);
    expect(asService.error?.code).toBe(PG.CHECK_VIOLATION);
    expect(await rowAsAdmin(row.id)).toBeNull();

    // The keepalive request reads the code from the response body, as keepaliveInsert does.
    const response = await keepaliveAs(a, row);
    expect(response.ok).toBe(false);
    expect(((await response.json()) as { code?: string }).code).toBe(PG.CHECK_VIOLATION);
  });
});

describe('the user’s account', () => {
  it('takes its free sessions with it when it is deleted, and nobody else’s', async () => {
    const leaving = await createTestUser('free-sessions-leaving');
    const mine = freeSessionRow(leaving.id);
    const kept = freeSessionRow(a.id);
    await insertFreeSession(leaving, mine);
    await insertFreeSession(a, kept);

    await deleteTestUser(leaving);

    expect(await rowAsAdmin(mine.id)).toBeNull();
    expect(await rowAsAdmin(kept.id)).not.toBeNull();
  });
});

// Accepted 21.1 in docs/plan.md, for Unit 23's kind (23 Review): what a page of a build from
// before this unit does with a free session it finds in the outbox. It reads every `session`
// entry that isn't a whole song's as a loop's, so it sends the record's id, start and length
// to practice_sessions with no loop. Pinned as what happens today: the table refuses it, and
// nothing is written anywhere.
describe('a free session replayed by a page of an older build', () => {
  it('is refused as a loop’s session with no loop (23502), by the upsert and by the keepalive request, and leaves no row', async () => {
    const id = crypto.randomUUID();
    // sessionInsert(userId, record) for a record with no loopId, speedRatio or repeats: the
    // undefined fields drop out of the JSON.
    const asLoops = { id, user_id: a.id, started_at: fromNow(-60_000), duration_seconds: 60 };

    const upserted = await a.client
      .from('practice_sessions')
      // The row an older build really sends: it lacks what the table's type asks for.
      .upsert(asLoops as never, { onConflict: 'id', ignoreDuplicates: true });
    expect(upserted.error?.code).toBe(PG.NOT_NULL_VIOLATION);

    const env = localSupabaseEnv();
    const session = await a.client.auth.getSession();
    if (session.error) throw session.error;
    const response = await fetch(`${env.url}/rest/v1/practice_sessions?on_conflict=id`, {
      method: 'POST',
      keepalive: true,
      headers: {
        apikey: env.publishableKey,
        Authorization: `Bearer ${session.data.session?.access_token}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=ignore-duplicates,return=minimal',
      },
      body: JSON.stringify(asLoops),
    });
    expect(response.ok).toBe(false);
    expect(((await response.json()) as { code?: string }).code).toBe(PG.NOT_NULL_VIOLATION);

    const inLoops = await admin.from('practice_sessions').select('id').eq('id', id);
    if (inLoops.error) throw inLoops.error;
    expect(inLoops.data).toEqual([]);
    expect(await rowAsAdmin(id)).toBeNull();
  });
});
