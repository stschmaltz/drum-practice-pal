// Unit 21's migration (20261205000000_song_sessions.sql) from the app's side:
// who can read and write a whole-song session, which columns a client may
// send, the checks, the cascade with the song, the trigger that moves the
// song's last_played_at, and the two ways the app sends a session (the
// idempotent upsert and the keepalive request).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TablesInsert } from '../../src/lib/database.types.ts';
import { SESSION_MAX_DURATION_SECONDS } from '../../src/lib/schema.ts';
import { localSupabaseEnv } from '../../scripts/local-supabase.ts';
import {
  admin,
  anonClient,
  createTestUser,
  deleteTestUser,
  insertSong,
  PG,
  type TestUser,
} from './helpers';

// The app's own selects (src/features/practice/songSessions.ts), written out: that module imports
// through the `@/` alias, which the database test config doesn't have.
const SONG_SESSION_WITH_SONG_SELECT =
  'id, song_id, source, started_at, duration_seconds, speed_ratio, song:songs!song_sessions_song_fkey(title)';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();

type SongSessionInsert = TablesInsert<'song_sessions'> & { id: string };

/** A valid 60-second whole-song session on the tab, as songSessionInsert builds it. */
function songSessionRow(
  userId: string,
  songId: string,
  overrides: Record<string, unknown> = {},
): SongSessionInsert {
  return {
    id: crypto.randomUUID(),
    user_id: userId,
    song_id: songId,
    source: 'tab',
    started_at: '2026-11-20T10:00:00.000Z',
    duration_seconds: 60,
    speed_ratio: 1,
    ...overrides,
  };
}

let a: TestUser;
let b: TestUser;

beforeAll(async () => {
  a = await createTestUser('song-sessions-a');
  b = await createTestUser('song-sessions-b');
});

afterAll(async () => {
  await deleteTestUser(a);
  await deleteTestUser(b);
});

async function songSessionsAsAdmin(songId: string) {
  const { data, error } = await admin.from('song_sessions').select('*').eq('song_id', songId);
  if (error) throw error;
  return data;
}

async function lastPlayedAt(songId: string): Promise<string | null> {
  const { data, error } = await admin
    .from('songs')
    .select('last_played_at')
    .eq('id', songId)
    .single();
  if (error) throw error;
  return data.last_played_at;
}

/** Setup: a session that must go in, as the user. A refusal fails the test here. */
async function insertSongSession(user: TestUser, row: SongSessionInsert): Promise<void> {
  const { error } = await user.client.from('song_sessions').insert(row);
  if (error) throw error;
}

/** The app's "insert, on conflict do nothing" (logSession in src/features/practice/sessionsApi.ts). */
const upsertAsApp = (user: TestUser, row: SongSessionInsert) =>
  user.client.from('song_sessions').upsert(row, { onConflict: 'id', ignoreDuplicates: true });

/** The request keepaliveInsert builds (src/lib/keepaliveInsert.ts) for song_sessions, as that user. */
async function keepaliveAs(user: TestUser, row: SongSessionInsert): Promise<Response> {
  const env = localSupabaseEnv();
  const session = await user.client.auth.getSession();
  if (session.error) throw session.error;
  const accessToken = session.data.session?.access_token;
  if (!accessToken) throw new Error('test user has no session');
  return fetch(`${env.url}/rest/v1/song_sessions?on_conflict=id`, {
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
  it.each(['tab', 'original', 'drumless'] as const)(
    'inserts a %s session with the columns logSession sends, created_at from the server',
    async (source) => {
      const song = await insertSong(a);
      const before = Date.now();
      const row = songSessionRow(a.id, song, {
        source,
        duration_seconds: 61,
        speed_ratio: 0.855556,
      });

      const { error } = await upsertAsApp(a, row);

      expect(error).toBeNull();
      const [saved] = await songSessionsAsAdmin(song);
      expect(saved).toMatchObject({
        id: row.id,
        user_id: a.id,
        song_id: song,
        source,
        duration_seconds: 61,
        speed_ratio: 0.855556,
      });
      expect(Date.parse(saved!.created_at)).toBeGreaterThanOrEqual(before - 5_000);
    },
  );

  it('a retry with the same id adds nothing and changes nothing', async () => {
    const song = await insertSong(a);
    const row = songSessionRow(a.id, song, { duration_seconds: 45 });

    expect((await upsertAsApp(a, row)).error).toBeNull();
    expect((await upsertAsApp(a, { ...row, duration_seconds: 500 })).error).toBeNull();

    const sessions = await songSessionsAsAdmin(song);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.duration_seconds).toBe(45);
  });

  it('the keepalive request logs once however often it is sent, and moves the song up', async () => {
    const song = await insertSong(a);
    const row = songSessionRow(a.id, song, { started_at: fromNow(-120_000) });

    const first = await keepaliveAs(a, row);
    const second = await keepaliveAs(a, row);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(await songSessionsAsAdmin(song)).toHaveLength(1);
    expect(Date.parse((await lastPlayedAt(song))!)).toBe(Date.parse(row.started_at!));
  });

  it('the keepalive request for a deleted song is refused with 23503 in its body, where the app reads it', async () => {
    const song = await insertSong(a);
    const { error } = await a.client.from('songs').delete().eq('id', song);
    if (error) throw error;

    const response = await keepaliveAs(a, songSessionRow(a.id, song));

    expect(response.ok).toBe(false);
    expect(await response.json()).toMatchObject({ code: PG.FOREIGN_KEY_VIOLATION });
  });

  it('the upsert for a deleted song is the foreign key error the app takes as "gone"', async () => {
    const song = await insertSong(a);
    const { error: deleteError } = await a.client.from('songs').delete().eq('id', song);
    if (deleteError) throw deleteError;

    const { error } = await upsertAsApp(a, songSessionRow(a.id, song));

    expect(error?.code).toBe(PG.FOREIGN_KEY_VIOLATION);
  });
});

describe('what a client cannot write', () => {
  it("can't choose created_at: the whole insert is refused", async () => {
    const song = await insertSong(a);
    const { error } = await a.client
      .from('song_sessions')
      .insert(songSessionRow(a.id, song, { created_at: '2020-01-01T00:00:00.000Z' }));
    expect(error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect(await songSessionsAsAdmin(song)).toEqual([]);
  });

  it('created_at is the server clock even for the service role', async () => {
    const song = await insertSong(a);
    const before = Date.now();
    const { error } = await admin
      .from('song_sessions')
      .insert(songSessionRow(a.id, song, { created_at: '2020-01-01T00:00:00.000Z' }));
    expect(error).toBeNull();
    const [saved] = await songSessionsAsAdmin(song);
    expect(Date.parse(saved!.created_at)).toBeGreaterThanOrEqual(before - 5_000);
  });

  it('has no update: the row stays as logged', async () => {
    const song = await insertSong(a);
    const row = songSessionRow(a.id, song);
    await insertSongSession(a, row);

    const { error } = await a.client
      .from('song_sessions')
      .update({ duration_seconds: 9_000 })
      .eq('id', row.id);

    expect(error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect((await songSessionsAsAdmin(song))[0]?.duration_seconds).toBe(60);
  });

  it('has no delete: the row stays', async () => {
    const song = await insertSong(a);
    const row = songSessionRow(a.id, song);
    await insertSongSession(a, row);

    const { error } = await a.client.from('song_sessions').delete().eq('id', row.id);

    expect(error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect(await songSessionsAsAdmin(song)).toHaveLength(1);
  });

  it('anon can neither read nor write', async () => {
    const song = await insertSong(a);
    await insertSongSession(a, songSessionRow(a.id, song));
    const anon = anonClient();

    const read = await anon.from('song_sessions').select('id').eq('song_id', song);
    const write = await anon.from('song_sessions').insert(songSessionRow(a.id, song));

    expect(read.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect(write.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect(await songSessionsAsAdmin(song)).toHaveLength(1);
  });
});

describe('row-level security is owner-only', () => {
  it("another user reads none of A's sessions, and no error tells the song exists", async () => {
    const song = await insertSong(a);
    await insertSongSession(a, songSessionRow(a.id, song));

    const asB = await b.client.from('song_sessions').select('id').eq('song_id', song);

    expect(asB.error).toBeNull();
    expect(asB.data).toEqual([]);
  });

  it("can't log to another user's song, as themselves or as the owner", async () => {
    const songOfA = await insertSong(a);

    const asSelf = await b.client.from('song_sessions').insert(songSessionRow(b.id, songOfA));
    // The (song_id, user_id) foreign key: B has no such song.
    expect(asSelf.error?.code).toBe(PG.FOREIGN_KEY_VIOLATION);
    const asOwner = await b.client.from('song_sessions').insert(songSessionRow(a.id, songOfA));
    // The insert policy's with check.
    expect(asOwner.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);

    expect(await songSessionsAsAdmin(songOfA)).toEqual([]);
    expect(await lastPlayedAt(songOfA)).toBeNull();
  });

  it("an id that is another user's session changes nothing of theirs and logs nothing", async () => {
    const songOfA = await insertSong(a);
    const theirs = songSessionRow(a.id, songOfA, { duration_seconds: 77 });
    await insertSongSession(a, theirs);
    const before = await songSessionsAsAdmin(songOfA);
    const songOfB = await insertSong(b);

    const { error, data } = await upsertAsApp(b, {
      ...songSessionRow(b.id, songOfB, { duration_seconds: 500 }),
      id: theirs.id,
    }).select('id');

    expect(error).toBeNull();
    expect(data).toEqual([]);
    expect(await songSessionsAsAdmin(songOfA)).toEqual(before);
    expect(await songSessionsAsAdmin(songOfB)).toEqual([]);
    expect(await lastPlayedAt(songOfB)).toBeNull();
  });
});

describe('checks', () => {
  it('accepts exactly a day and refuses a second more', async () => {
    const song = await insertSong(a);
    const day = await a.client
      .from('song_sessions')
      .insert(songSessionRow(a.id, song, { duration_seconds: SESSION_MAX_DURATION_SECONDS }));
    expect(day.error).toBeNull();

    const more = await a.client
      .from('song_sessions')
      .insert(songSessionRow(a.id, song, { duration_seconds: SESSION_MAX_DURATION_SECONDS + 1 }));
    expect(more.error?.code).toBe(PG.CHECK_VIOLATION);
  });

  it('refuses a negative duration', async () => {
    const song = await insertSong(a);
    const { error } = await a.client
      .from('song_sessions')
      .insert(songSessionRow(a.id, song, { duration_seconds: -1 }));
    expect(error?.code).toBe(PG.CHECK_VIOLATION);
  });

  it.each([
    [0.25, null],
    [2, null],
    [0.24, PG.CHECK_VIOLATION],
    [2.01, PG.CHECK_VIOLATION],
  ])('speed %s: %s', async (speed_ratio, code) => {
    const song = await insertSong(a);
    const { error } = await a.client
      .from('song_sessions')
      .insert(songSessionRow(a.id, song, { speed_ratio }));
    expect(error?.code ?? null).toBe(code);
  });

  it('refuses a source that is not tab, original or drumless (a Spotify link is never timed)', async () => {
    const song = await insertSong(a);
    const { error } = await a.client
      .from('song_sessions')
      .insert(songSessionRow(a.id, song, { source: 'spotify' }));
    expect(error?.code).toBe(PG.INVALID_TEXT_REPRESENTATION);
    expect(await songSessionsAsAdmin(song)).toEqual([]);
  });

  it('accepts a start 23 hours ahead and one long past (an outbox replay)', async () => {
    const song = await insertSong(a);
    const ahead = await a.client
      .from('song_sessions')
      .insert(songSessionRow(a.id, song, { started_at: fromNow(23 * HOUR_MS) }));
    const past = await a.client
      .from('song_sessions')
      .insert(songSessionRow(a.id, song, { started_at: '2025-01-01T10:00:00.000Z' }));
    expect(ahead.error).toBeNull();
    expect(past.error).toBeNull();
  });

  it('refuses a start more than a day ahead, for the service role too, and the song stays unplayed', async () => {
    const song = await insertSong(a);
    const asUser = await a.client
      .from('song_sessions')
      .insert(songSessionRow(a.id, song, { started_at: fromNow(DAY_MS + 60_000) }));
    const asAdmin = await admin
      .from('song_sessions')
      .insert(songSessionRow(a.id, song, { started_at: fromNow(30 * DAY_MS) }));

    expect(asUser.error?.code).toBe(PG.CHECK_VIOLATION);
    expect(asAdmin.error?.code).toBe(PG.CHECK_VIOLATION);
    expect(await songSessionsAsAdmin(song)).toEqual([]);
    expect(await lastPlayedAt(song)).toBeNull();
  });
});

describe("the song's last_played_at", () => {
  it('a session moves an unplayed song to its start', async () => {
    const song = await insertSong(a);
    const startedAt = fromNow(-10 * 60_000);

    await insertSongSession(a, songSessionRow(a.id, song, { started_at: startedAt }));

    expect(Date.parse((await lastPlayedAt(song))!)).toBe(Date.parse(startedAt));
  });

  it('keeps the later time: an older session logged afterwards (a replay) never moves it back', async () => {
    const song = await insertSong(a);
    const newer = fromNow(-60_000);
    await insertSongSession(a, songSessionRow(a.id, song, { started_at: newer }));

    await insertSongSession(a, songSessionRow(a.id, song, { started_at: fromNow(-3 * DAY_MS) }));

    expect(Date.parse((await lastPlayedAt(song))!)).toBe(Date.parse(newer));
    expect(await songSessionsAsAdmin(song)).toHaveLength(2);
  });

  it('keeps the later time against an "opened the recording" stamp after the session', async () => {
    const song = await insertSong(a);
    const opened = fromNow(-60_000);
    const stamp = await a.client.from('songs').update({ last_played_at: opened }).eq('id', song);
    if (stamp.error) throw stamp.error;

    await insertSongSession(a, songSessionRow(a.id, song, { started_at: fromNow(-HOUR_MS) }));

    expect(Date.parse((await lastPlayedAt(song))!)).toBe(Date.parse(opened));
  });

  it('a later session moves it on from an earlier stamp', async () => {
    const song = await insertSong(a);
    const stamp = await a.client
      .from('songs')
      .update({ last_played_at: fromNow(-DAY_MS) })
      .eq('id', song);
    if (stamp.error) throw stamp.error;
    const startedAt = fromNow(-60_000);

    await insertSongSession(a, songSessionRow(a.id, song, { started_at: startedAt }));

    expect(Date.parse((await lastPlayedAt(song))!)).toBe(Date.parse(startedAt));
  });

  it('a start ahead of the clock moves it to now at most', async () => {
    const song = await insertSong(a);

    await insertSongSession(a, songSessionRow(a.id, song, { started_at: fromNow(20 * HOUR_MS) }));

    expect(Math.abs(Date.parse((await lastPlayedAt(song))!) - Date.now())).toBeLessThan(60_000);
  });

  it("moves only the session's own song", async () => {
    const song = await insertSong(a);
    const other = await insertSong(a);

    await insertSongSession(a, songSessionRow(a.id, song, { started_at: fromNow(-60_000) }));

    expect(await lastPlayedAt(other)).toBeNull();
  });
});

describe('the cascade and the read', () => {
  it("deleting the song takes its whole-song sessions with it, and nobody else's", async () => {
    const song = await insertSong(a);
    const kept = await insertSong(a);
    await insertSongSession(a, songSessionRow(a.id, song));
    await insertSongSession(a, songSessionRow(a.id, kept));

    const { error } = await a.client.from('songs').delete().eq('id', song);

    expect(error).toBeNull();
    expect(await songSessionsAsAdmin(song)).toEqual([]);
    expect(await songSessionsAsAdmin(kept)).toHaveLength(1);
  });

  it("Stats' read gives each session with its song's title, only the user's, in start order", async () => {
    const song = await insertSong(a, { title: 'Played Through' });
    const songOfB = await insertSong(b, { title: 'Not Mine' });
    const later = songSessionRow(a.id, song, {
      source: 'original',
      started_at: fromNow(-HOUR_MS),
    });
    const earlier = songSessionRow(a.id, song, { started_at: fromNow(-2 * HOUR_MS) });
    await insertSongSession(a, later);
    await insertSongSession(a, earlier);
    await insertSongSession(b, songSessionRow(b.id, songOfB));

    const { data, error } = await a.client
      .from('song_sessions')
      .select(SONG_SESSION_WITH_SONG_SELECT)
      .eq('user_id', a.id)
      .eq('song_id', song)
      .order('started_at')
      .order('id');

    expect(error).toBeNull();
    expect(data?.map((row) => row.id)).toEqual([earlier.id, later.id]);
    expect(data?.[1]).toMatchObject({ source: 'original', song: { title: 'Played Through' } });
    const everything = await a.client.from('song_sessions').select('song_id');
    expect(everything.error).toBeNull();
    expect(everything.data?.some((row) => row.song_id === songOfB)).toBe(false);
  });
});
