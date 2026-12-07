/**
 * Unit 20 batch 6, the whole path on real screens: the app's routes, guard and
 * AuthProvider, on a query client wired as the app's is. What the user sees
 * from a read refused for its access token to the end of it, whichever way it
 * ends (13.01), and a sign-out that arrives from elsewhere while "Sign out
 * anyway" is asking (13.05b).
 */
import { AuthApiError, AuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import { App } from '@/App';
import type { Loop } from '@/features/loops/loopForm';
import type { EngineMount } from '@/features/player/playerEngine';
import { loopKeys } from '@/features/loops/loopKeys';
import { clearOfflineData } from '@/features/offline/offlineData';
import { offlineDb, type OutboxEntry } from '@/features/offline/offlineDb';
import { hasUnsentWrites } from '@/features/offline/unsentWrites';
import type { Settings } from '@/features/settings/settingsForm';
import { AuthProvider } from '@/lib/AuthProvider';
import { recoverRefusedTokens, retryUnlessTokenRefused } from '@/lib/tokenRecovery';
import {
  emitAuthEvent,
  FAKE_AUTH_STORAGE_KEY,
  fakeSession,
  fakeSupabase,
  opArgs,
  queryResult,
  resetFakeSupabase,
  storageResult,
  type FakeResult,
  type QueryCall,
} from '@/test/fakeSupabase';
import { FakePlayerEngine } from '@/test/fakePlayerEngine';
import { followWrites } from '@/test/leftRetrying';
import { loopRow, loopTable } from '@/test/loopTable';
import { settle } from '@/test/render';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);
// The play screen (QA issue 1): each mount of the player gets a fake engine, and no video script.
vi.mock(
  '@/features/recordings/youTubePlayer',
  async () => (await import('@/test/fakeRecordingPlayer')).fakeYouTubePlayerModule,
);
const engines: FakePlayerEngine[] = [];
vi.mock('@/features/player/alphaTabEngine', () => ({
  createAlphaTabEngine: (mount: EngineMount) => {
    const engine = new FakePlayerEngine();
    engine.mount = mount;
    engines.push(engine);
    return engine;
  },
}));

const TOKEN_REFUSED: FakeResult = {
  data: null,
  error: { message: 'JWT expired', code: 'PGRST303' },
};
const SENT_AS_NOBODY: FakeResult = {
  data: null,
  error: { message: 'permission denied for table songs', code: '42501' },
};
const DROPPED: FakeResult = {
  data: null,
  error: { message: 'TypeError: Failed to fetch', code: '' },
};
const REFRESHED = { data: { session: {}, user: {} }, error: null };
const REFRESH_REFUSED = {
  data: { session: null, user: null },
  error: new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found'),
};

const isWrite = (call: QueryCall) =>
  ['update', 'upsert', 'insert', 'delete'].some((method) => opArgs(call, method) !== undefined);

/**
 * The server: every read answers `reads.answer` (an empty list once it is
 * `null`), and every write is dropped by the connection, so a queued write
 * stays unsent without a token refusal of its own.
 */
function serve(first: FakeResult | null) {
  const reads = { answer: first };
  queryResult.mockImplementation(async (call: QueryCall) => {
    if (isWrite(call)) return DROPPED;
    if (reads.answer) return reads.answer;
    return { data: call.table === 'user_settings' ? SETTINGS : [], error: null };
  });
  return reads;
}

/**
 * The server for the cases where a write is what meets the dead session: reads
 * as `serve`, and every write answers `writes` ('saved' is what a save gives
 * back) for as long as the device is signed in. Signed out, a write still on
 * its way goes out as nobody's and is refused as that.
 */
function serveWrites(reads: FakeResult | null, writes: FakeResult | 'saved') {
  const server = { reads, writes };
  queryResult.mockImplementation(async (call: QueryCall) => {
    if (isWrite(call)) {
      if (localStorage.getItem(FAKE_AUTH_STORAGE_KEY) === null) return SENT_AS_NOBODY;
      if (server.writes !== 'saved') return server.writes;
      if (call.table === 'loops') {
        return { data: loopRow('loop-1', { song_id: 'song-1', speed_ratio: 0.8 }), error: null };
      }
      return { data: null, error: null };
    }
    if (server.reads) return server.reads;
    return { data: call.table === 'user_settings' ? SETTINGS : [], error: null };
  });
  return server;
}

/** What an earlier page left unsent: one of each kind of queued write, all user-1's. */
const SPEED: OutboxEntry = {
  kind: 'loopEdit',
  id: 'speed-1',
  userId: 'user-1',
  queuedAt: 1,
  songId: 'song-1',
  loopId: 'loop-1',
  changes: { speed_ratio: 0.8 },
};
const PRACTICE: OutboxEntry = {
  kind: 'session',
  id: 'session-1',
  userId: 'user-1',
  queuedAt: 2,
  record: {
    id: 'session-1',
    loopId: 'loop-1',
    startedAt: '2026-11-23T18:00:00.000Z',
    durationSeconds: 45,
    speedRatio: 0.8,
    repeats: 3,
  },
};
const PLAYED: OutboxEntry = {
  kind: 'songPlayed',
  id: 'played-1',
  userId: 'user-1',
  queuedAt: 3,
  songId: 'song-1',
  playedAt: '2026-11-23T18:05:00.000Z',
};

/** Every write the page has sent, as "table: what it carried", in the order sent. */
const writesSent = () =>
  queryResult.mock.calls
    .map(([call]) => call)
    .filter(isWrite)
    .map((call) => {
      const sent = (opArgs(call, 'update') ?? opArgs(call, 'upsert'))?.[0] as
        Record<string, unknown> | undefined;
      return `${call.table}: ${JSON.stringify(sent?.id ?? sent)}`;
    });
const SPEED_SENT = 'loops: {"speed_ratio":0.8}';
const PRACTICE_SENT = 'practice_sessions: "session-1"';
const PLAYED_SENT = 'songs: {"last_played_at":"2026-11-23T18:05:00.000Z"}';

const outboxIds = async () => (await offlineDb.outbox.toArray()).map((entry) => entry.id).sort();
const failedSaves = (client: QueryClient) =>
  client
    .getMutationCache()
    .getAll()
    .filter((mutation) => mutation.state.status === 'error');

/** The same user signs in again on the page that is showing. */
function signInAgain() {
  localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession()));
  fakeSupabase.auth.getSession.mockResolvedValue({ data: { session: fakeSession() }, error: null });
  act(() => emitAuthEvent('SIGNED_IN', fakeSession()));
}

const SETTINGS: Settings = {
  metronome_on: true,
  metronome_volume: 0.8,
  count_in_bars: 0,
  count_in_mode: 'start',
  metronome_sound: 'click',
  metronome_accent: true,
  metronome_accent_sound: 'click',
  metronome_subdivision: 1,
  drums_muted_default: false,
  week_starts_on: 1,
};

const songReads = () =>
  queryResult.mock.calls.filter(([call]) => call.table === 'songs' && !isWrite(call)).length;

function Where() {
  const location = useLocation();
  return (
    <output data-testid="where" hidden>
      {`${location.pathname}${location.search}`}
    </output>
  );
}

/** What ends the writes of each client a test opened: called when the test is over (below). */
const endWritesOfTest: (() => void)[] = [];

/** The app at `path`, signed in, on a client wired as queryClient.ts wires the app's. */
function openApp(
  path: string,
  session: Session = fakeSession(),
  cached: (client: QueryClient) => void = () => {},
) {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: recoverRefusedTokens(() => client) }),
    defaultOptions: {
      queries: { retry: retryUnlessTokenRefused, retryDelay: 0 },
      mutations: { retry: false },
    },
  });
  // From before anything is sent: a sign-out clears the client's mutation cache, and a write
  // it listed goes on retrying in memory.
  endWritesOfTest.push(followWrites(client));
  cached(client);
  localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(session));
  // As auth-js does: the session leaves storage, then every subscriber hears SIGNED_OUT.
  fakeSupabase.auth.signOut.mockImplementation(async () => {
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
    fakeSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    act(() => emitAuthEvent('SIGNED_OUT', null));
    return { error: null };
  });
  render(
    <QueryClientProvider client={client}>
      <AuthProvider onSignedOut={() => void clearOfflineData()}>
        <MemoryRouter initialEntries={[path]}>
          <App />
          <Where />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
  act(() => emitAuthEvent('INITIAL_SESSION', session));
  return client;
}

const where = () => screen.getByTestId('where').textContent;
const songsError = () => within(screen.getByRole('main')).findByRole('alert');
/** QA issue 2: why the sign-in page is suddenly on show, after a sign-out nobody pressed. */
const SIGNED_OUT_BY_SERVER =
  'You were signed out. Practice and speed changes not yet sent are kept on this device, and are sent when you sign in to the same account again.';
const SIGN_IN_RAN_OUT =
  "Couldn't load your songs. Your sign-in has run out. Sign in again to carry on.";

beforeEach(resetFakeSupabase);
// Several tests here end with a write still unsent, on purpose: dropped by the connection, or
// refused for its token with no word on the session. Such a write is tried again 1, 2, 4, …
// seconds later, on real timers, and every test's page shares the one fake Supabase client: left
// alone, its next try is one more write to whichever test is running by then, counted as that
// test's or the first thing to meet that test's dead session. So a test's writes end with it.
afterEach(() => {
  // The screen first: its unmount can start a write of its own.
  cleanup();
  for (const endWrites of endWritesOfTest.splice(0)) endWrites();
});

describe('a read refused for its token, on the Songs page', () => {
  // QA issue 3: the red "Couldn't load… Sign in again" used to show for as long as the
  // refresh took, telling the user to do what they needn't.
  it('shows a loading line, never its error or "Try again", while the refresh is out, then "Loading…" for the second read, then the songs: no redirect, one refresh, two reads', async () => {
    const reads = serve(TOKEN_REFUSED);
    let answerRefresh!: (value: typeof REFRESHED) => void;
    fakeSupabase.auth.refreshSession.mockReturnValue(
      new Promise<typeof REFRESHED>((resolve) => (answerRefresh = resolve)),
    );
    openApp('/');
    expect(screen.getByText('Loading your songs…')).toBeInTheDocument();

    // The read is refused and the one refresh goes out: still a loading line.
    await waitFor(() => expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(songReads()).toBe(1));
    await settle();
    expect(within(screen.getByRole('main')).getByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.queryByText(/sign-in has run out/)).not.toBeInTheDocument();
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(songReads()).toBe(1);
    expect(where()).toBe('/');

    // The second read is held, so what shows during it can be seen.
    let answerRead!: (value: FakeResult) => void;
    queryResult.mockImplementation(async (call: QueryCall) => {
      if (isWrite(call)) return DROPPED;
      if (call.table !== 'songs') return { data: [], error: null };
      return new Promise<FakeResult>((resolve) => (answerRead = resolve));
    });
    reads.answer = null;
    // auth-js tells its subscribers before it answers the caller.
    act(() => emitAuthEvent('TOKEN_REFRESHED', fakeSession()));
    await act(async () => answerRefresh(REFRESHED));
    await waitFor(() => expect(screen.getByText('Loading your songs…')).toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await act(async () => answerRead({ data: [], error: null }));
    expect(await screen.findByText(/No songs yet/)).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(songReads()).toBe(2);
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(where()).toBe('/');
  });

  it('a refresh that is out and then refused never shows the error either: the loading line, then the sign-in page', async () => {
    serve(TOKEN_REFUSED);
    let answerRefresh!: (value: typeof REFRESH_REFUSED) => void;
    fakeSupabase.auth.refreshSession.mockReturnValue(
      new Promise<typeof REFRESH_REFUSED>((resolve) => (answerRefresh = resolve)),
    );
    const alerts: string[] = [];
    const watcher = new MutationObserver(() => {
      for (const alert of document.querySelectorAll('[role="alert"]')) {
        alerts.push(alert.textContent ?? '');
      }
    });
    watcher.observe(document.body, { childList: true, subtree: true });
    try {
      openApp('/');
      await waitFor(() => expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1));
      await settle();
      expect(within(screen.getByRole('main')).getByText('Loading…')).toBeInTheDocument();

      await act(async () => answerRefresh(REFRESH_REFUSED));
      expect(
        await screen.findByRole('button', { name: 'Email me a sign-in link' }),
      ).toBeInTheDocument();
      await settle();
    } finally {
      watcher.disconnect();
    }
    expect(alerts).toEqual([]);
  });

  it('goes to the sign-in page with the way back when the server will not refresh, keeping what was unsent; signing in again returns to the same search', async () => {
    const speed: OutboxEntry = {
      kind: 'loopEdit',
      id: 'speed-1',
      userId: 'user-1',
      queuedAt: 1,
      songId: 'song-1',
      loopId: 'loop-1',
      changes: { speed_ratio: 0.8 },
    };
    await offlineDb.outbox.put(speed);
    await offlineDb.songFiles.put({
      userId: 'user-1',
      songId: 'song-1',
      bytes: new Uint8Array([1, 2, 3]),
    });
    const reads = serve(TOKEN_REFUSED);
    fakeSupabase.auth.refreshSession.mockResolvedValue(REFRESH_REFUSED);
    openApp('/?q=fill&sort=added');

    expect(
      await screen.findByRole('button', { name: 'Email me a sign-in link' }),
    ).toBeInTheDocument();
    // The path and its search, encoded, and nothing else.
    expect(where()).toBe('/login?next=%2F%3Fq%3Dfill%26sort%3Dadded');
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' });
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    // Nothing on the sign-in page says an error; one fixed line says why it is on show.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText(SIGNED_OUT_BY_SERVER)).toBeInTheDocument();
    // 13.05a: the device is emptied of files, not of the write that never arrived.
    await waitFor(async () => expect(await offlineDb.songFiles.count()).toBe(0));
    expect((await offlineDb.outbox.toArray()).map((entry) => entry.id)).toEqual(['speed-1']);

    // The same user signs in again on this page: back where they were.
    reads.answer = null;
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession()));
    act(() => emitAuthEvent('SIGNED_IN', fakeSession()));
    expect(await screen.findByRole('heading', { level: 1, name: 'Songs' })).toBeInTheDocument();
    expect(where()).toBe('/?q=fill&sort=added');
  });

  // QA issue 2: the line is for the sign-out nobody pressed, and only for that one.
  it('says why on the sign-in page after a forced sign-out, through the code step too, and not after the user’s own sign-out that follows', async () => {
    const reads = serve(TOKEN_REFUSED);
    fakeSupabase.auth.refreshSession.mockResolvedValue(REFRESH_REFUSED);
    openApp('/');
    const send = await screen.findByRole('button', { name: 'Email me a sign-in link' });
    const line = screen.getByText(SIGNED_OUT_BY_SERVER);
    // A note, not an error: nothing here is the user's to put right.
    expect(line).not.toHaveAttribute('role');
    await userEvent.type(screen.getByLabelText('Email'), 'drummer@drumpal.test');
    await userEvent.click(send);
    expect(await screen.findByLabelText(/code/i)).toBeInTheDocument();
    expect(screen.getByText(SIGNED_OUT_BY_SERVER)).toBeInTheDocument();

    reads.answer = null;
    signInAgain();
    expect(await screen.findByRole('heading', { level: 1, name: 'Songs' })).toBeInTheDocument();
    const signOut = screen.getAllByRole('button', { name: 'Sign out' })[0]!;
    await waitFor(() => expect(signOut).toBeEnabled());
    fireEvent.click(signOut);
    expect(
      await screen.findByRole('button', { name: 'Email me a sign-in link' }),
    ).toBeInTheDocument();
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(SIGNED_OUT_BY_SERVER)).not.toBeInTheDocument();
  });

  it('stays signed in on the page when the refresh only lacked a connection; "Try again" then mends it', async () => {
    const reads = serve(TOKEN_REFUSED);
    // Every refresh until "Try again", not only the first: the page's reads are refused in
    // more than one burst (its settings read goes out ahead of its lists), and each burst
    // that finds no refresh on its way asks for one.
    fakeSupabase.auth.refreshSession.mockResolvedValue({
      data: { session: null, user: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    });
    openApp('/');
    const alert = await songsError();
    await settle();
    const refreshesBefore = fakeSupabase.auth.refreshSession.mock.calls.length;
    expect(refreshesBefore).toBeGreaterThanOrEqual(1);
    // Known gap, pinned: nothing reads again by itself, so the error stays.
    expect(alert).toHaveTextContent(SIGN_IN_RAN_OUT);
    expect(songReads()).toBe(1);
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(where()).toBe('/');

    fakeSupabase.auth.refreshSession.mockImplementation(async () => {
      reads.answer = null;
      return REFRESHED;
    });
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No songs yet/)).toBeInTheDocument();
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(refreshesBefore + 1);
  });

  it('a read sent with no session (42501) asks for no refresh, says the server refused it, and is read again when supabase-js refreshes', async () => {
    const reads = serve(SENT_AS_NOBODY);
    openApp('/');
    const alert = await songsError();
    expect(alert).toHaveTextContent(
      "Couldn't load your songs. The server refused it. Try again, or reload the page.",
    );
    await settle();
    expect(fakeSupabase.auth.refreshSession).not.toHaveBeenCalled();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    const readsBefore = songReads();

    reads.answer = null;
    act(() => emitAuthEvent('TOKEN_REFRESHED', fakeSession()));
    expect(await screen.findByText(/No songs yet/)).toBeInTheDocument();
    expect(songReads()).toBe(readsBefore + 1);
    expect(where()).toBe('/');
  });
});

// Checklist, "every tab hears it": the question is open in this tab when the device is signed
// out from somewhere else (the server ends the session; another tab's read was refused).
describe('a sign-out from elsewhere while "Sign out anyway" is asking', () => {
  it('takes the page to the sign-in page with the way back, asks the server nothing more, and deletes none of what was listed', async () => {
    await offlineDb.outbox.put({
      kind: 'loopEdit',
      id: 'speed-1',
      userId: 'user-1',
      queuedAt: 1,
      songId: 'song-1',
      loopId: 'loop-1',
      changes: { speed_ratio: 0.8 },
    });
    serve(null);
    openApp('/settings');
    const account = within(await screen.findByRole('main'));
    await userEvent.click(await account.findByRole('button', { name: 'Sign out anyway' }));
    const question = await screen.findByRole('group', { name: 'Sign out anyway' });
    expect(await within(question).findByText('The new speed of 1 loop')).toBeInTheDocument();

    // As auth-js tells every tab: the stored session is gone, then SIGNED_OUT.
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
    act(() => emitAuthEvent('SIGNED_OUT', null));

    expect(
      await screen.findByRole('button', { name: 'Email me a sign-in link' }),
    ).toBeInTheDocument();
    expect(where()).toBe('/login?next=%2Fsettings');
    expect(screen.queryByRole('group', { name: 'Sign out anyway' })).not.toBeInTheDocument();
    // Signed out from elsewhere (another tab, perhaps by the user): this page can't say why.
    expect(screen.queryByText(SIGNED_OUT_BY_SERVER)).not.toBeInTheDocument();
    await settle();
    // Nobody confirmed anything: this tab signed nobody out and threw nothing away.
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect((await offlineDb.outbox.toArray()).map((entry) => entry.id)).toEqual(['speed-1']);
  });
});

// 20 batch 6, Test bug 1, on real screens: while practising, the queued write is what meets
// a dead session first (reads are cached). Here the writes are what an earlier page left,
// sent by the signed-in layout's replay through the same mutations a live edit uses.
describe('a queued write that is the first thing refused for its token', () => {
  const RATE_LIMITED = {
    data: { session: null, user: null },
    error: new AuthApiError('Request rate limit reached', 429, 'over_request_rate_limit'),
  };

  it('with the refresh refused too: the sign-in page with the way back and no alert, both rows kept; signing in again sends each once', async () => {
    await offlineDb.outbox.bulkPut([SPEED, PRACTICE]);
    // Every read is answered: nothing but the writes meets the dead session.
    const server = serveWrites(null, TOKEN_REFUSED);
    fakeSupabase.auth.refreshSession.mockResolvedValue(REFRESH_REFUSED);
    const client = openApp('/?q=fill');

    expect(
      await screen.findByRole('button', { name: 'Email me a sign-in link' }),
    ).toBeInTheDocument();
    expect(where()).toBe('/login?next=%2F%3Fq%3Dfill');
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' });
    await settle();
    await settle();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // The speed was sent once and refused; the session's turn came after the sign-out, so it
    // was sent by nobody (QA fix round 1). Both are still on the device (13.05a).
    expect(writesSent().sort()).toEqual([SPEED_SENT]);
    expect(await outboxIds()).toEqual(['session-1', 'speed-1']);
    expect(failedSaves(client)).toEqual([]);

    server.writes = 'saved';
    signInAgain();
    expect(await screen.findByRole('heading', { level: 1, name: 'Songs' })).toBeInTheDocument();
    expect(where()).toBe('/?q=fill');
    await waitFor(async () => expect(await outboxIds()).toEqual([]));
    await settle();
    // Each once more, and no more: the old sends were final, the replay is the only sender.
    expect(writesSent().sort()).toEqual([SPEED_SENT, SPEED_SENT, PRACTICE_SENT]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(failedSaves(client)).toEqual([]);
    expect(hasUnsentWrites(client, 'user-1')).toBe(false);
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1);
  });

  // Checklist, interleavings: one of each kind of queued write and the page's reads, all
  // refused while one refresh is out.
  it('three writes and the reads refused in one burst: one sign-out, every row kept, the optimistic speed gone with the cache, and no failed save after signing in again', async () => {
    await offlineDb.outbox.bulkPut([SPEED, PRACTICE, PLAYED]);
    const server = serveWrites(TOKEN_REFUSED, TOKEN_REFUSED);
    let answerRefresh!: (value: typeof REFRESH_REFUSED) => void;
    fakeSupabase.auth.refreshSession.mockReturnValue(
      new Promise<typeof REFRESH_REFUSED>((resolve) => (answerRefresh = resolve)),
    );
    const loops = loopKeys.forSong('user-1', 'song-1');
    const client = openApp('/', fakeSession(), (it) =>
      it.setQueryData(loops, [loopRow('loop-1', { song_id: 'song-1', speed_ratio: 1 })]),
    );

    // All of it refused before the refresh answers: the reads (drawn as still loading while
    // their refresh is out) and the three writes.
    await waitFor(() => expect(songReads()).toBeGreaterThan(0));
    expect(await within(screen.getByRole('main')).findByText('Loading…')).toBeInTheDocument();
    await waitFor(() =>
      expect(writesSent().sort()).toEqual([SPEED_SENT, PRACTICE_SENT, PLAYED_SENT]),
    );
    await settle();
    expect(client.getQueryData<Loop[]>(loops)?.[0]?.speed_ratio).toBe(0.8);
    // The reads ask for one refresh between them; each write asks for its own, which
    // auth-js answers from the one request (its lock, and a failure kept for a minute).
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(4);
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();

    await act(async () => answerRefresh(REFRESH_REFUSED));
    expect(
      await screen.findByRole('button', { name: 'Email me a sign-in link' }),
    ).toBeInTheDocument();
    await settle();
    await settle();
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' });
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(4);
    expect(where()).toBe('/login');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(await outboxIds()).toEqual(['played-1', 'session-1', 'speed-1']);
    // Nothing of the last sign-in is left in memory: no loops, no optimistic 80%, no failure.
    expect(client.getQueryData(loops)).toBeUndefined();
    expect(client.getQueryCache().findAll({ queryKey: loopKeys.forUser('user-1') })).toEqual([]);
    expect(failedSaves(client)).toEqual([]);
    expect(writesSent()).toHaveLength(3);

    server.reads = null;
    server.writes = 'saved';
    signInAgain();
    expect(await screen.findByRole('heading', { level: 1, name: 'Songs' })).toBeInTheDocument();
    await waitFor(async () => expect(await outboxIds()).toEqual([]));
    await settle();
    expect(writesSent().slice(3).sort()).toEqual([SPEED_SENT, PRACTICE_SENT, PLAYED_SENT]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(failedSaves(client)).toEqual([]);
    expect(hasUnsentWrites(client, 'user-1')).toBe(false);
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1);
  });

  // The refresh says nothing about the session (a rate limit that never lifts), so the write
  // is retried without limit. The user must not be stuck signed in behind it.
  it('with a refresh that never says either way: the write is retried, "Sign out anyway" lists it, and signing out that way works', async () => {
    await offlineDb.outbox.put(SPEED);
    serveWrites(null, TOKEN_REFUSED);
    fakeSupabase.auth.refreshSession.mockResolvedValue(RATE_LIMITED);
    openApp('/settings');

    // Sent, refused, and sent again a second later: still pending, still signed in.
    await waitFor(() => expect(writesSent()).toEqual([SPEED_SENT, SPEED_SENT]), { timeout: 3000 });
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(where()).toBe('/settings');
    expect(await outboxIds()).toEqual(['speed-1']);

    const account = within(await screen.findByRole('main'));
    await userEvent.click(await account.findByRole('button', { name: 'Sign out anyway' }));
    const question = await screen.findByRole('group', { name: 'Sign out anyway' });
    expect(await within(question).findByText('The new speed of 1 loop')).toBeInTheDocument();
    await userEvent.click(within(question).getByRole('button', { name: 'Sign out and lose them' }));

    expect(
      await screen.findByRole('button', { name: 'Email me a sign-in link' }),
    ).toBeInTheDocument();
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' });
    await waitFor(async () => expect(await outboxIds()).toEqual([]));
    // "Sign out anyway" was the user's own, and what wasn't saved is gone: no such line.
    expect(screen.queryByText(SIGNED_OUT_BY_SERVER)).not.toBeInTheDocument();
  });
});

// Copilot review on #43: auth-js removes the session and then throws before any subscriber
// has heard SIGNED_OUT. The device is signed out; the confirm's promise and the page follow.
describe('"Sign out anyway" confirmed, and the sign-out throws after the session was removed', () => {
  it("deletes what was listed, nobody else's, and puts the sign-in page on show", async () => {
    await offlineDb.outbox.bulkPut([SPEED, { ...PRACTICE, id: 'theirs', userId: 'user-2' }]);
    serve(null);
    openApp('/settings');
    const signOutAsAuthJsDoes = fakeSupabase.auth.signOut.getMockImplementation()!;
    fakeSupabase.auth.signOut
      .mockImplementationOnce(async () => {
        localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
        throw new Error('channel closed');
      })
      .mockImplementation(signOutAsAuthJsDoes);

    const account = within(await screen.findByRole('main'));
    await userEvent.click(await account.findByRole('button', { name: 'Sign out anyway' }));
    const question = await screen.findByRole('group', { name: 'Sign out anyway' });
    expect(await within(question).findByText('The new speed of 1 loop')).toBeInTheDocument();
    await userEvent.click(within(question).getByRole('button', { name: 'Sign out and lose them' }));

    await waitFor(async () => expect(await outboxIds()).toEqual(['theirs']));
    expect(
      await screen.findByRole('button', { name: 'Email me a sign-in link' }),
    ).toBeInTheDocument();
    expect(where()).toBe('/login?next=%2Fsettings');
    expect(screen.queryByText(/Couldn't sign out/)).not.toBeInTheDocument();
    expect(screen.queryByText(SIGNED_OUT_BY_SERVER)).not.toBeInTheDocument();
  });
});

// Known gap (20 batch 6, fixes after Test), pinned: where storage can't be read (site data
// blocked), sessionRefresh.ts takes the device for signed out already and forces nothing.
describe('a session the server ended, on a device whose storage cannot be read', () => {
  it('leaves the user signed in under "Your sign-in has run out" with only "Try again"; their own Sign out is the way on', async () => {
    serve(TOKEN_REFUSED);
    fakeSupabase.auth.refreshSession.mockResolvedValue(REFRESH_REFUSED);
    openApp('/');
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    try {
      const alert = await songsError();
      expect(alert).toHaveTextContent(SIGN_IN_RAN_OUT);
      await settle();
      // Asked once for each burst of refusals (the settings read goes out ahead of the
      // lists), and then no more: nothing loops.
      const asked = fakeSupabase.auth.refreshSession.mock.calls.length;
      expect(asked).toBeGreaterThanOrEqual(1);
      await settle();
      expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(asked);
      expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
      expect(where()).toBe('/');

      // "Try again" asks the server again and gets the same two answers.
      await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
      await waitFor(() =>
        expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(asked + 1),
      );
      await settle();
      expect(await songsError()).toHaveTextContent(SIGN_IN_RAN_OUT);
      expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
      expect(where()).toBe('/');
      // The copy says to sign in again, and nothing in it does that.
      expect(within(screen.getByRole('main')).queryByRole('link')).not.toBeInTheDocument();

      // The way on: the nav's own Sign out, which is not behind the refused reads.
      fireEvent.click(screen.getAllByRole('button', { name: 'Sign out' })[0]!);
      expect(
        await screen.findByRole('button', { name: 'Email me a sign-in link' }),
      ).toBeInTheDocument();
      expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' });
    } finally {
      getItem.mockRestore();
    }
  });
});

// 20 batch 6, QA issue 1: the server ends the session while a loop sounds, and the loop's own
// speed save is the first thing to meet it. The play screen unmounts after the sign-out, with
// the whole sitting's play time still in the tracker.
describe('a sign-out the server forces while a loop is playing', () => {
  const SONG = '11111111-1111-4111-8111-111111111111';
  const verse = loopRow('verse', {
    song_id: SONG,
    name: 'Verse',
    start_bar: 5,
    end_bar: 8,
    speed_ratio: 0.8,
  });
  const song = {
    id: SONG,
    title: 'Groove 120',
    artist: 'Fixture Band',
    original_tempo: 120,
    bar_count: 16,
    drum_track_index: 1,
    created_at: '2026-11-20T12:00:00Z',
  };
  const ok = (data: unknown): FakeResult => ({ data, error: null });

  /**
   * The song with its Verse loop. Signed in, every write is saved until `dead`, then refused
   * for its token; signed out, a write could only have gone as nobody and is refused as that.
   */
  /** A write of this test's: Verse's own edit, or a session of it. */
  const isAboutVerse = (call: QueryCall) =>
    call.ops.some((op) => op.method === 'eq' && op.args[1] === 'verse') ||
    (opArgs(call, 'upsert')?.[0] as { loop_id?: string } | undefined)?.loop_id === 'verse';

  function serveSong() {
    const loops = loopTable([verse]);
    const server = { dead: false };
    queryResult.mockImplementation(async (call: QueryCall) => {
      if (isWrite(call)) {
        // A write an earlier test left retrying in memory (loop-1's speed): taken as saved, or
        // on a slow machine it meets the dead session first and signs out before Verse's nudge
        // has been sent (Unit 22 Test: the stray write comes from this file's earlier tests).
        if (!isAboutVerse(call)) return ok(null);
        if (localStorage.getItem(FAKE_AUTH_STORAGE_KEY) === null) return SENT_AS_NOBODY;
        if (server.dead) return TOKEN_REFUSED;
        return call.table === 'loops' ? loops.answer(call) : ok(null);
      }
      if (call.table === 'user_settings') return ok(SETTINGS);
      if (call.table === 'loops') return loops.answer(call);
      const byId = call.ops.some((op) => op.method === 'eq' && op.args[0] === 'id');
      if (call.table === 'songs' && byId) return ok(song);
      return ok([]);
    });
    storageResult.mockImplementation(async ({ method }) =>
      method === 'download' ? ok(new Blob([new Uint8Array([1, 2, 3])])) : ok({}),
    );
    return server;
  }

  const sessionsSent = () =>
    queryResult.mock.calls
      .map(([call]) => opArgs(call, 'upsert')?.[0] as Record<string, unknown> | undefined)
      .filter((row) => row?.loop_id === 'verse');
  const speedsSent = () =>
    queryResult.mock.calls
      .map(([call]) => call)
      .filter((call) => call.ops.some((op) => op.method === 'eq' && op.args[1] === 'verse'))
      .flatMap((call) => opArgs(call, 'update') ?? []);

  // The play screen is a lazy route, and the first import of it and all it draws takes about a
  // second cold, more on a busy machine: longer than a wait's default second. Loaded here, with
  // time to spare, the waits in the test cover only what the page does.
  beforeAll(async () => {
    await import('@/features/song/SongPage');
  }, 60_000);

  beforeEach(() => {
    engines.length = 0;
    // Only the clock: the queries and Testing Library keep their real timers.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-23T18:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the practice being played with the speed that met the dead session, sends neither as nobody, and logs the session once when the same user signs in again', async () => {
    const server = serveSong();
    fakeSupabase.auth.refreshSession.mockResolvedValue(REFRESH_REFUSED);
    openApp(`/songs/${SONG}/play`);
    // The play screen is a lazy route: its first import in this file can take over waitFor's
    // second on a busy machine (the whole suite in parallel), on main as on Unit 22's branch.
    await waitFor(() => expect(engines[0]?.loadScore).toHaveBeenCalled(), { timeout: 10_000 });
    const engine = engines[0]!;
    act(() => engine.finishLoading({ barCount: 16, trackCount: 3 }));
    const user = userEvent.setup();
    // The loop sheet closes when "Play loop" starts playback: its controls stay in the page.
    const hidden = { hidden: true };
    const panel = within(await screen.findByTestId('loop-panel'));
    await user.click(await panel.findByRole('button', { name: 'Play loop Verse', ...hidden }));
    act(() => engine.fire('stateChanged', { playing: true }));
    vi.setSystemTime(Date.now() + 45_000);

    // The server ends the session; the loop plays on, and a nudge of its speed finds out.
    server.dead = true;
    await user.click(panel.getByRole('button', { name: 'Slower by 5%', ...hidden }));

    expect(
      await screen.findByRole('button', { name: 'Email me a sign-in link' }),
    ).toBeInTheDocument();
    expect(where()).toBe(`/login?next=%2Fsongs%2F${SONG}%2Fplay`);
    await settle();
    await settle();
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' });
    // The speed went once, under the dead token; the session was sent by nobody.
    expect(speedsSent()).toEqual([{ speed_ratio: 0.75 }]);
    expect(sessionsSent()).toEqual([]);
    // And that one write is all the server was sent: nothing of an earlier test's arrives here.
    expect(writesSent()).toEqual(['loops: {"speed_ratio":0.75}']);
    const kept = await offlineDb.outbox.toArray();
    expect(kept.map((entry) => `${entry.kind} of ${entry.userId}`).sort()).toEqual([
      'loopEdit of user-1',
      'session of user-1',
    ]);
    const practice = kept.find((entry) => entry.kind === 'session')!;
    // At the speed those 45 seconds were played at: the nudge had played nothing yet.
    expect(practice).toMatchObject({
      record: { loopId: 'verse', durationSeconds: 45, speedRatio: 0.8 },
    });

    server.dead = false;
    signInAgain();
    await waitFor(async () => expect(await outboxIds()).toEqual([]));
    await settle();
    expect(sessionsSent()).toEqual([
      expect.objectContaining({ id: practice.id, user_id: 'user-1', duration_seconds: 45 }),
    ]);
    expect(speedsSent()).toEqual([{ speed_ratio: 0.75 }, { speed_ratio: 0.75 }]);
    expect(writesSent()).toHaveLength(3);
    expect(where()).toBe(`/songs/${SONG}/play`);
  });
});
