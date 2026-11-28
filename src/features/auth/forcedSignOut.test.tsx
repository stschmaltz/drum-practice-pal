/**
 * Unit 20 batch 6, the whole path on real screens: the app's routes, guard and
 * AuthProvider, on a query client wired as the app's is. What the user sees
 * from a read refused for its access token to the end of it, whichever way it
 * ends (13.01), and a sign-out that arrives from elsewhere while "Sign out
 * anyway" is asking (13.05b).
 */
import { AuthApiError, AuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import { App } from '@/App';
import { clearOfflineData } from '@/features/offline/offlineData';
import { offlineDb, type OutboxEntry } from '@/features/offline/offlineDb';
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
  type FakeResult,
  type QueryCall,
} from '@/test/fakeSupabase';
import { settle } from '@/test/render';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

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

/** The app at `path`, signed in, on a client wired as queryClient.ts wires the app's. */
function openApp(path: string, session: Session = fakeSession()) {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: recoverRefusedTokens(() => client) }),
    defaultOptions: {
      queries: { retry: retryUnlessTokenRefused, retryDelay: 0 },
      mutations: { retry: false },
    },
  });
  localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(session));
  // As auth-js does: the session leaves storage, then every subscriber hears SIGNED_OUT.
  fakeSupabase.auth.signOut.mockImplementation(async () => {
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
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
const SIGN_IN_RAN_OUT =
  "Couldn't load your songs. Your sign-in has run out. Sign in again to carry on.";

beforeEach(resetFakeSupabase);

describe('a read refused for its token, on the Songs page', () => {
  it('shows its error only while the refresh is out, then "Loading…" for the second read, then the songs: no redirect, one refresh, two reads', async () => {
    const reads = serve(TOKEN_REFUSED);
    let answerRefresh!: (value: typeof REFRESHED) => void;
    fakeSupabase.auth.refreshSession.mockReturnValue(
      new Promise<typeof REFRESHED>((resolve) => (answerRefresh = resolve)),
    );
    openApp('/');
    expect(screen.getByText('Loading your songs…')).toBeInTheDocument();

    // The flash (a known gap, pinned): for as long as the refresh takes, the error is on show,
    // with its "Try again".
    const alert = await songsError();
    expect(alert).toHaveTextContent(SIGN_IN_RAN_OUT);
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    await settle();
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
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByText('Loading your songs…')).toBeInTheDocument();

    await act(async () => answerRead({ data: [], error: null }));
    expect(await screen.findByText(/No songs yet/)).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(songReads()).toBe(2);
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(where()).toBe('/');
  });

  it('"Try again" pressed during that flash starts no second refresh, and the page still recovers', async () => {
    const reads = serve(TOKEN_REFUSED);
    let answerRefresh!: (value: typeof REFRESHED) => void;
    fakeSupabase.auth.refreshSession.mockReturnValue(
      new Promise<typeof REFRESHED>((resolve) => (answerRefresh = resolve)),
    );
    openApp('/');
    const alert = await songsError();
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(songReads()).toBe(2));
    expect(await songsError()).toHaveTextContent(SIGN_IN_RAN_OUT);
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);

    reads.answer = null;
    await act(async () => answerRefresh(REFRESHED));
    expect(await screen.findByText(/No songs yet/)).toBeInTheDocument();
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(where()).toBe('/');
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
    // Nothing on the sign-in page says an error: it is the plain page.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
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

  it('stays signed in on the page when the refresh only lacked a connection; "Try again" then mends it', async () => {
    const reads = serve(TOKEN_REFUSED);
    fakeSupabase.auth.refreshSession.mockResolvedValueOnce({
      data: { session: null, user: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    });
    openApp('/');
    const alert = await songsError();
    await settle();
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
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(2);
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
    expect(await within(question).findByText('The speed of 1 loop')).toBeInTheDocument();

    // As auth-js tells every tab: the stored session is gone, then SIGNED_OUT.
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
    act(() => emitAuthEvent('SIGNED_OUT', null));

    expect(
      await screen.findByRole('button', { name: 'Email me a sign-in link' }),
    ).toBeInTheDocument();
    expect(where()).toBe('/login?next=%2Fsettings');
    expect(screen.queryByRole('group', { name: 'Sign out anyway' })).not.toBeInTheDocument();
    await settle();
    // Nobody confirmed anything: this tab signed nobody out and threw nothing away.
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect((await offlineDb.outbox.toArray()).map((entry) => entry.id)).toEqual(['speed-1']);
  });
});
