import { OUTSIDE_SELECT } from '@/features/outside/outsideForm';
import { PAGE_SIZE } from '@/lib/fetchAllPages';
import {
  opArgs,
  queryResult,
  resetFakeSupabase,
  type FakeResult,
  type QueryCall,
} from '@/test/fakeSupabase';
import { FREE_SESSION_SELECT } from './freeSessions';
import { SESSION_SELECT, type PracticeSession } from './sessions';
import { SONG_SESSION_WITH_SONG_SELECT } from './songSessions';
import { fetchAllSessions, fetchLoopSessions, logSession, logSessionOnExit } from './sessionsApi';
import type { FreeSessionRecord, SessionRecord, SongSessionRecord } from './sessionTracker';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const USER = 'user-1';
const LOOP = 'loop-1';

const ok = (data: unknown): FakeResult => ({ data, error: null });
const fail = (message: string, code?: string): FakeResult => ({
  data: null,
  error: { message, code },
});

const calls = () => queryResult.mock.calls.map(([call]) => call);
const eqs = (call: QueryCall) =>
  call.ops.filter((op) => op.method === 'eq').map((op) => op.args as [string, unknown]);

const session = (id: string): PracticeSession => ({
  id,
  loop_id: LOOP,
  started_at: '2026-11-23T18:00:00.000Z',
  duration_seconds: 60,
  speed_ratio: 1,
  repeats: 4,
});

const record: SessionRecord = {
  id: 'session-1',
  loopId: LOOP,
  startedAt: '2026-11-23T18:00:00.000Z',
  durationSeconds: 61,
  speedRatio: 0.855556,
  repeats: 7,
};

const sentRow = {
  id: 'session-1',
  user_id: USER,
  loop_id: LOOP,
  started_at: '2026-11-23T18:00:00.000Z',
  duration_seconds: 61,
  speed_ratio: 0.855556,
  repeats: 7,
};

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  resetFakeSupabase();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchAllSessions', () => {
  // Copilot review on #30: a session replayed between two page requests, with an earlier
  // start, moves the rows along, and the next page begins with the last row of the page
  // before. Counted twice it doubled its time and passes on the Stats page.
  it('keeps one copy of a session that two pages both returned', async () => {
    const firstPage = Array.from({ length: PAGE_SIZE }, (_, i) => session(`p1-${i}`));
    const repeated = firstPage[PAGE_SIZE - 1]!;
    const pages = [ok(firstPage), ok([repeated, session('last')])];
    queryResult.mockImplementation(async (call) =>
      call.table === 'practice_sessions' ? pages.shift()! : ok([]),
    );

    const sessions = await fetchAllSessions(USER);

    expect(sessions).toHaveLength(PAGE_SIZE + 1);
    expect(sessions.filter((each) => each.id === repeated.id)).toHaveLength(1);
    expect(sessions.at(-1)?.id).toBe('last');
  });

  it("reads every whole song's session too, marked as such, into one list by start (Unit 21)", async () => {
    const songRow = {
      id: 'song-session-1',
      song_id: 'song-1',
      source: 'original',
      started_at: '2026-11-22T18:00:00.000Z',
      duration_seconds: 300,
      speed_ratio: 0.75,
      song: { title: 'Back in Black' },
    };
    queryResult.mockImplementation(async (call) =>
      call.table === 'song_sessions'
        ? ok([songRow])
        : call.table === 'practice_sessions'
          ? ok([session('loop-session')])
          : ok([]),
    );

    const sessions = await fetchAllSessions(USER);

    expect(sessions).toEqual([{ ...songRow, kind: 'song' }, session('loop-session')]);
    const songCall = calls().find((call) => call.table === 'song_sessions')!;
    expect(eqs(songCall)).toEqual([['user_id', USER]]);
    expect(opArgs(songCall, 'select')).toEqual([SONG_SESSION_WITH_SONG_SELECT]);
  });

  it('reads every free practice session too, marked as such, into the one list by start (Unit 23)', async () => {
    const freeRow = {
      id: 'free-session-1',
      started_at: '2026-11-21T18:00:00.000Z',
      duration_seconds: 600,
      bpm: 96,
      beats_per_bar: 6,
      beat_unit: 8,
    };
    queryResult.mockImplementation(async (call) =>
      call.table === 'free_sessions'
        ? ok([freeRow])
        : call.table === 'practice_sessions'
          ? ok([session('loop-session')])
          : ok([]),
    );

    const sessions = await fetchAllSessions(USER);

    expect(sessions).toEqual([{ ...freeRow, kind: 'free' }, session('loop-session')]);
    const freeCall = calls().find((call) => call.table === 'free_sessions')!;
    expect(eqs(freeCall)).toEqual([['user_id', USER]]);
    expect(opArgs(freeCall, 'select')).toEqual([FREE_SESSION_SELECT]);
    expect(freeCall.ops.filter((op) => op.method === 'order').map((op) => op.args)).toEqual([
      ['started_at'],
      ['id'],
    ]);
    expect(opArgs(freeCall, 'range')).toEqual([0, PAGE_SIZE - 1]);
  });

  it('reads every page of the free sessions, one copy of a row two pages both returned', async () => {
    const free = (id: string) => ({
      id,
      started_at: '2026-11-21T18:00:00.000Z',
      duration_seconds: 60,
      bpm: 120,
      beats_per_bar: 4,
      beat_unit: 4,
    });
    const firstPage = Array.from({ length: PAGE_SIZE }, (_, i) => free(`p1-${i}`));
    const pages = [ok(firstPage), ok([firstPage[PAGE_SIZE - 1]!, free('last')])];
    queryResult.mockImplementation(async (call) =>
      call.table === 'free_sessions' ? pages.shift()! : ok([]),
    );

    const sessions = await fetchAllSessions(USER);

    expect(sessions).toHaveLength(PAGE_SIZE + 1);
    expect(new Set(sessions.map((each) => each.id)).size).toBe(PAGE_SIZE + 1);
  });

  it('reads practice added by hand too (Unit 22), marked, with its day kept as a date, in day order', async () => {
    const before = {
      id: 'out-1',
      practised_on: '2026-11-20',
      minutes: 30,
      note: 'Drumeo',
      created_at: '2026-11-20T21:00:00.000Z',
    };
    const after = {
      id: 'out-2',
      practised_on: '2026-11-26',
      minutes: 45,
      note: null,
      created_at: '2026-11-27T01:00:00.000Z',
    };
    queryResult.mockImplementation(async (call) =>
      call.table === 'outside_practice'
        ? ok([before, after])
        : call.table === 'practice_sessions'
          ? ok([session('loop-session')])
          : ok([]),
    );

    const sessions = await fetchAllSessions(USER);

    expect(sessions).toEqual([
      { ...before, kind: 'outside', duration_seconds: 1800 },
      session('loop-session'),
      { ...after, kind: 'outside', duration_seconds: 2700 },
    ]);
    const outsideCall = calls().find((call) => call.table === 'outside_practice')!;
    expect(eqs(outsideCall)).toEqual([['user_id', USER]]);
    expect(opArgs(outsideCall, 'select')).toEqual([OUTSIDE_SELECT]);
  });

  it('keeps one copy of an entry added by hand that two pages both returned', async () => {
    const entry = (id: string) => ({
      id,
      practised_on: '2026-11-20',
      minutes: 10,
      note: null,
      created_at: '2026-11-20T21:00:00.000Z',
    });
    const firstPage = Array.from({ length: PAGE_SIZE }, (_, i) => entry(`o-${i}`));
    const pages = [ok(firstPage), ok([firstPage[PAGE_SIZE - 1], entry('last')])];
    queryResult.mockImplementation(async (call) =>
      call.table === 'outside_practice' ? pages.shift()! : ok([]),
    );

    const sessions = await fetchAllSessions(USER);

    expect(sessions).toHaveLength(PAGE_SIZE + 1);
  });

  it.each(['practice_sessions', 'song_sessions', 'outside_practice', 'free_sessions'])(
    'fails whole when %s fails',
    async (table) => {
      queryResult.mockImplementation(async (call) =>
        call.table === table
          ? fail('boom')
          : call.table === 'practice_sessions'
            ? ok([session('a')])
            : ok([]),
      );
      await expect(fetchAllSessions(USER)).rejects.toMatchObject({ message: 'boom' });
    },
  );
});

describe('fetchLoopSessions', () => {
  it("reads the loop's sessions, scoped to the user, newest first in a total order", async () => {
    queryResult.mockResolvedValueOnce(ok([session('a'), session('b')]));

    expect(await fetchLoopSessions(USER, LOOP)).toEqual([session('a'), session('b')]);

    const [call] = calls();
    expect(call!.table).toBe('practice_sessions');
    expect(opArgs(call!, 'select')).toEqual([SESSION_SELECT]);
    expect(eqs(call!)).toEqual([
      ['user_id', USER],
      ['loop_id', LOOP],
    ]);
    expect(call!.ops.filter((op) => op.method === 'order').map((op) => op.args)).toEqual([
      ['started_at', { ascending: false }],
      ['id'],
    ]);
    expect(opArgs(call!, 'range')).toEqual([0, PAGE_SIZE - 1]);
  });

  it('reads every page, not only the first', async () => {
    const fullPage = Array.from({ length: PAGE_SIZE }, (_, i) => session(`p1-${i}`));
    queryResult.mockResolvedValueOnce(ok(fullPage)).mockResolvedValueOnce(ok([session('last')]));

    const sessions = await fetchLoopSessions(USER, LOOP);

    expect(sessions).toHaveLength(PAGE_SIZE + 1);
    expect(opArgs(calls()[1]!, 'range')).toEqual([PAGE_SIZE, PAGE_SIZE * 2 - 1]);
  });

  // 20 batch 5 Review: the same miss as fetchAllSessions. A session logged between two page
  // requests (newest first, so it sorts before the offset) makes the next page begin with the
  // last row of the page before. History adds a day's sessions up, so the copy would double
  // that session's time and passes in its day's row with nothing to show for it.
  it('keeps one copy of a session that two pages both returned', async () => {
    const firstPage = Array.from({ length: PAGE_SIZE }, (_, i) => session(`p1-${i}`));
    const repeated = firstPage[PAGE_SIZE - 1]!;
    queryResult
      .mockResolvedValueOnce(ok(firstPage))
      .mockResolvedValueOnce(ok([repeated, session('last')]));

    const sessions = await fetchLoopSessions(USER, LOOP);

    expect(sessions).toHaveLength(PAGE_SIZE + 1);
    expect(sessions.filter((each) => each.id === repeated.id)).toHaveLength(1);
    expect(sessions.at(-1)?.id).toBe('last');
  });

  it('throws when a page fails, the second included', async () => {
    const fullPage = Array.from({ length: PAGE_SIZE }, (_, i) => session(`p1-${i}`));
    queryResult.mockResolvedValueOnce(ok(fullPage)).mockResolvedValueOnce(fail('boom'));

    await expect(fetchLoopSessions(USER, LOOP)).rejects.toMatchObject({ message: 'boom' });
  });
});

describe('logSession', () => {
  it('inserts the session under its own id, leaving a row that already has it alone', async () => {
    queryResult.mockResolvedValueOnce(ok(null));

    expect(await logSession(USER, record)).toBe('logged');

    const [call] = calls();
    expect(call!.table).toBe('practice_sessions');
    expect(opArgs(call!, 'upsert')).toEqual([
      sentRow,
      { onConflict: 'id', ignoreDuplicates: true },
    ]);
  });

  it('says the loop is gone, without throwing, when the loop was deleted', async () => {
    queryResult.mockResolvedValueOnce(fail('violates foreign key constraint', '23503'));

    expect(await logSession(USER, record)).toBe('loopGone');
  });

  it.each([
    ['a refused value', '23514'],
    ['a missing grant', '42501'],
    ['a failure with no code', undefined],
  ])('throws on %s', async (_what, code) => {
    queryResult.mockResolvedValueOnce(fail('nope', code));

    await expect(logSession(USER, record)).rejects.toMatchObject({ message: 'nope' });
  });
});

describe('logSessionOnExit', () => {
  it('sends the same row with keepalive and the token it was given', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 201 }));

    expect(await logSessionOnExit('the-token', USER, record)).toBe('logged');

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain('/rest/v1/practice_sessions?on_conflict=id');
    expect(init).toMatchObject({ keepalive: true });
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer the-token');
    expect(JSON.parse(init?.body as string)).toEqual(sentRow);
    // Not through supabase-js, which can't ask for keepalive.
    expect(queryResult).not.toHaveBeenCalled();
  });

  it('says the loop is gone when the loop was deleted', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ code: '23503' }), { status: 409 }));

    expect(await logSessionOnExit('the-token', USER, record)).toBe('loopGone');
  });

  it('reports any other refusal, and a dead network, as failed', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: '23514' }), { status: 400 }),
    );
    expect(await logSessionOnExit('the-token', USER, record)).toBe('failed');

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await logSessionOnExit('the-token', USER, record)).toBe('failed');
  });
});

describe('a whole song’s session (Unit 21)', () => {
  const songRecord: SongSessionRecord = {
    kind: 'song',
    id: 'song-session-1',
    songId: 'song-1',
    source: 'drumless',
    startedAt: '2026-11-23T18:00:00.000Z',
    durationSeconds: 90,
    speedRatio: 0.75,
  };
  const songRow = {
    id: 'song-session-1',
    user_id: USER,
    song_id: 'song-1',
    source: 'drumless',
    started_at: '2026-11-23T18:00:00.000Z',
    duration_seconds: 90,
    speed_ratio: 0.75,
  };

  it('goes to song_sessions under its own id, leaving a row that already has it alone', async () => {
    queryResult.mockResolvedValueOnce(ok(null));

    expect(await logSession(USER, songRecord)).toBe('logged');

    const [call] = calls();
    expect(call!.table).toBe('song_sessions');
    expect(opArgs(call!, 'upsert')).toEqual([
      songRow,
      { onConflict: 'id', ignoreDuplicates: true },
    ]);
  });

  it('says it is gone, without throwing, when the song was deleted', async () => {
    queryResult.mockResolvedValueOnce(fail('violates foreign key constraint', '23503'));
    expect(await logSession(USER, songRecord)).toBe('loopGone');
  });

  it('goes with keepalive to song_sessions from a page on its way out', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 201 }));

    expect(await logSessionOnExit('the-token', USER, songRecord)).toBe('logged');

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain('/rest/v1/song_sessions?on_conflict=id');
    expect(init).toMatchObject({ keepalive: true });
    expect(JSON.parse(init?.body as string)).toEqual(songRow);
  });
});

describe('a free practice session (Unit 23)', () => {
  const freeRecord: FreeSessionRecord = {
    kind: 'free',
    id: 'free-session-1',
    startedAt: '2026-11-23T18:00:00.000Z',
    durationSeconds: 90,
    bpm: 105,
    beatsPerBar: 7,
    beatUnit: 8,
  };
  const freeRow = {
    id: 'free-session-1',
    user_id: USER,
    started_at: '2026-11-23T18:00:00.000Z',
    duration_seconds: 90,
    bpm: 105,
    beats_per_bar: 7,
    beat_unit: 8,
    drill: null,
  };

  it('goes to free_sessions under its own id, leaving a row that already has it alone', async () => {
    queryResult.mockResolvedValueOnce(ok(null));

    expect(await logSession(USER, freeRecord)).toBe('logged');

    const [call] = calls();
    expect(call!.table).toBe('free_sessions');
    expect(opArgs(call!, 'upsert')).toEqual([
      freeRow,
      { onConflict: 'id', ignoreDuplicates: true },
    ]);
  });

  it.each([
    ['a refused value', '23514'],
    ['a missing grant', '42501'],
  ])('throws on %s', async (_what, code) => {
    queryResult.mockResolvedValueOnce(fail('nope', code));
    await expect(logSession(USER, freeRecord)).rejects.toMatchObject({ message: 'nope' });
  });

  it('goes with keepalive to free_sessions from a page on its way out', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 201 }));

    expect(await logSessionOnExit('the-token', USER, freeRecord)).toBe('logged');

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain('/rest/v1/free_sessions?on_conflict=id');
    expect(init).toMatchObject({ keepalive: true });
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer the-token');
    expect(JSON.parse(init?.body as string)).toEqual(freeRow);
    expect(queryResult).not.toHaveBeenCalled();
  });

  it('reports a refusal from a page on its way out as failed', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: '23514' }), { status: 400 }),
    );
    expect(await logSessionOnExit('the-token', USER, freeRecord)).toBe('failed');
  });
});
