import { AuthRetryableFetchError } from '@supabase/supabase-js';
import { StrictMode } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { Route } from 'react-router';
import { FOCUS_WAIT_MS } from '@/lib/useFocusWhenReady';
import {
  FAKE_AUTH_STORAGE_KEY,
  fakeSession,
  emitAuthEvent,
  fakeSupabase,
  queryResult,
  resetFakeSupabase,
} from '@/test/fakeSupabase';
import { songKeys } from '@/features/library/useSongs';
import { loopKeys } from '@/features/loops/loopKeys';
import { listKeys } from '@/features/lists/listKeys';
import { outsideKeys } from '@/features/outside/outsideKeys';
import { songLinkKeys } from '@/features/recordings/songLinkKeys';
import { offlineDb, type OutboxEntry } from '@/features/offline/offlineDb';
import { settingsKeys } from '@/features/settings/useSettings';
import { sessionKeys } from '@/features/practice/sessionKeys';
import type { TrackedRecord } from '@/features/practice/sessionTracker';
import { useLogSession } from '@/features/practice/useSessions';
import { buttonClass, cardClass, dangerButtonClass, dangerPanelClass } from '@/components/styles';
import { expectLocked, expectUnlocked } from '@/test/locked';
import { renderRoutes, settle, signedInAs, testQueryClient } from '@/test/render';
import { SignOutButton } from './SignOutButton';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

beforeEach(resetFakeSupabase);

describe('SignOutButton', () => {
  it('signs out of this device only', async () => {
    renderRoutes(<Route path="/" element={<SignOutButton />} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() =>
      expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' }),
    );
  });

  it('says when signing out failed', async () => {
    fakeSupabase.auth.signOut.mockResolvedValue({ error: { message: 'Failed to fetch' } });
    renderRoutes(<Route path="/" element={<SignOutButton />} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't sign out. Something went wrong. Try again.",
    );
  });
});

describe('SignOutButton offline', () => {
  it('is off with a reason while offline (it would empty the device), and signs out once back online', async () => {
    renderRoutes(<Route path="/" element={<SignOutButton />} />);
    act(() => onlineManager.setOnline(false));
    const button = screen.getByRole('button', { name: 'Sign out' });
    expect(button).toBeDisabled();
    expect(screen.getByTestId('offline-note')).toHaveTextContent(
      "You can sign out once you're back online.",
    );
    fireEvent.click(button);
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();

    act(() => onlineManager.setOnline(true));
    expect(screen.queryByTestId('offline-note')).not.toBeInTheDocument();
    await userEvent.click(button);
    await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
  });
});

describe('SignOutButton offline, pressed before it has caught up', () => {
  it('refuses: signing out would empty the device of what is queued', async () => {
    renderRoutes(<Route path="/" element={<SignOutButton />} />);
    const button = screen.getByRole('button', { name: 'Sign out' });
    act(() => {
      onlineManager.setOnline(false);
      // The connection went a moment ago; React hasn't drawn the button off yet.
      expect(button).toBeEnabled();
      fireEvent.click(button);
    });
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });
});

describe('SignOutButton with writes on their way', () => {
  /** A write of `mutationKey` the server hasn't answered yet; `answer()` lets it land. */
  function pendingWrite(queryClient: QueryClient, mutationKey: readonly unknown[]) {
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    void queryClient
      .getMutationCache()
      .build(queryClient, { mutationKey, mutationFn: () => answered })
      .execute(undefined);
    return () => act(() => answer());
  }

  it.each([
    ['a loop edit', loopKeys.writes('user-1')],
    ['a practice session log', sessionKeys.logs('user-1')],
    // Bug hunt S2: signed out mid-upload, the rest of it ran as nobody and left a file behind.
    ['a song upload, edit or delete', songKeys.writes('user-1')],
    ['a settings save', settingsKeys.writes('user-1')],
    // Unit 14: a save of a song's links, and the queued time a recording was opened.
    ['a save of a song’s recordings', songLinkKeys.writes('user-1')],
    ['a recording-opened time', songKeys.plays('user-1')],
  ])(
    'is off with a reason while %s is unanswered online, and signs out once it lands',
    async (_case, key) => {
      const queryClient = testQueryClient();
      const answer = pendingWrite(queryClient, key);
      renderRoutes(<Route path="/" element={<SignOutButton />} />, { queryClient });
      const button = screen.getByRole('button', { name: 'Sign out' });
      await waitFor(() => expect(button).toBeDisabled());
      expect(screen.getByTestId('offline-note')).toHaveTextContent('still on their way');
      fireEvent.click(button);
      await settle();
      expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();

      answer();
      await waitFor(() => expect(button).toBeEnabled());
      expect(screen.queryByTestId('offline-note')).not.toBeInTheDocument();
      await userEvent.click(button);
      await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
    },
  );

  it('refuses a press that comes before the button has caught up with a write just started', async () => {
    const queryClient = testQueryClient();
    renderRoutes(<Route path="/" element={<SignOutButton />} />, { queryClient });
    const button = screen.getByRole('button', { name: 'Sign out' });
    expect(button).toBeEnabled();
    pendingWrite(queryClient, loopKeys.writes('user-1'));
    // Still enabled on screen: TanStack Query tells React on a timer.
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("is not held up by another user's writes", async () => {
    const queryClient = testQueryClient();
    pendingWrite(queryClient, loopKeys.writes('someone-else'));
    renderRoutes(<Route path="/" element={<SignOutButton />} />, { queryClient });
    await settle();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
  });
});

// Bug hunt D3: another tab's queued write is only in the outbox the tabs share, which
// signing out empties; this tab's mutation cache knows nothing of it.
describe('SignOutButton with another tab’s writes in the outbox', () => {
  const otherTabsEdit = {
    kind: 'loopEdit',
    id: 'queued-elsewhere',
    userId: 'user-1',
    queuedAt: 1,
    songId: 'song-1',
    loopId: 'loop-1',
    changes: { speed_ratio: 0.8 },
  } as const;

  it('is off with a reason while the user has an outbox entry, and signs out once it has gone', async () => {
    await offlineDb.outbox.put(otherTabsEdit);
    renderRoutes(<Route path="/" element={<SignOutButton />} />);
    const button = screen.getByRole('button', { name: 'Sign out' });
    await waitFor(() => expect(button).toBeDisabled());
    expect(screen.getByTestId('offline-note')).toHaveTextContent('still on their way');

    await act(() => offlineDb.outbox.delete(otherTabsEdit.id));
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
  });

  it('refuses a press that comes before the button has caught up with the entry', async () => {
    renderRoutes(<Route path="/" element={<SignOutButton />} />);
    const button = screen.getByRole('button', { name: 'Sign out' });
    await settle();
    await offlineDb.outbox.put(otherTabsEdit);
    fireEvent.click(button);
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("is not held up by another user's entries", async () => {
    await offlineDb.outbox.put({ ...otherTabsEdit, userId: 'someone-else' });
    renderRoutes(<Route path="/" element={<SignOutButton />} />);
    await settle();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
  });
});

// Unit 20 Test (13.23): a write held back for want of a session is still on its way,
// between its tries too. Signing out would empty the outbox it waits in.
describe('SignOutButton with a write held back because supabase-js has no session', () => {
  function LogsASession() {
    const { mutate } = useLogSession();
    return (
      <button
        type="button"
        onClick={() =>
          mutate({
            id: 's1',
            loopId: 'loop-1',
            startedAt: '2026-11-23T18:00:00.000Z',
            durationSeconds: 45,
            speedRatio: 0.8,
            repeats: 3,
          })
        }
      >
        Log
      </button>
    );
  }

  it('is off with its reason while the write waits, refuses a press, and signs out once the write has landed', async () => {
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession()));
    let lost = true;
    fakeSupabase.auth.getSession.mockImplementation(async () =>
      lost
        ? { data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) }
        : { data: { session: fakeSession() }, error: null },
    );
    queryResult.mockResolvedValue({ data: null, error: null });
    renderRoutes(
      <Route
        path="/"
        element={
          <>
            <LogsASession />
            <SignOutButton />
          </>
        }
      />,
    );
    const button = screen.getByRole('button', { name: 'Sign out' });
    fireEvent.click(screen.getByRole('button', { name: 'Log' }));

    await waitFor(() => expect(fakeSupabase.auth.getSession).toHaveBeenCalledTimes(1));
    await settle();
    // Held back, between tries: nothing was sent, and nothing may empty the device.
    expect(queryResult).not.toHaveBeenCalled();
    expect(button).toBeDisabled();
    expect(screen.getByTestId('offline-note')).toHaveTextContent('still on their way');
    fireEvent.click(button);
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();

    lost = false;
    await waitFor(() => expect(button).toBeEnabled(), { timeout: 3000 });
    expect(queryResult).toHaveBeenCalledTimes(1);
    await userEvent.click(button);
    await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
  });
});

// 13.05b: behind a connection that reports online and never answers, the writes never
// land and Sign out would stay off for good. "Sign out anyway" is the way round, and the
// one thing in the app that throws unsent writes away: only after saying which.
describe('Sign out anyway', () => {
  const speed: OutboxEntry = {
    kind: 'loopEdit',
    id: 'speed-1',
    userId: 'user-1',
    queuedAt: 1,
    songId: 'song-1',
    loopId: 'loop-1',
    changes: { speed_ratio: 0.8 },
  };
  const practice = (id: string, userId = 'user-1'): OutboxEntry => ({
    kind: 'session',
    id,
    userId,
    queuedAt: 2,
    record: {
      id,
      loopId: 'loop-1',
      startedAt: '2026-11-23T18:00:00.000Z',
      durationSeconds: 45,
      speedRatio: 0.8,
      repeats: 3,
    },
  });
  const queuedIds = async () => (await offlineDb.outbox.toArray()).map((entry) => entry.id).sort();

  /** The button with writes that never arrive, the note and "Sign out anyway" on show. */
  async function renderWithUnsent(...entries: OutboxEntry[]) {
    await offlineDb.outbox.bulkPut(entries);
    const view = renderRoutes(<Route path="/" element={<SignOutButton />} />);
    const opener = await screen.findByRole('button', { name: 'Sign out anyway' });
    return { ...view, opener };
  }
  const question = () => screen.getByRole('group', { name: 'Sign out anyway' });
  const confirmButton = () =>
    within(question()).getByRole('button', { name: 'Sign out and lose them' });

  it('is not offered while nothing is waiting', async () => {
    renderRoutes(<Route path="/" element={<SignOutButton />} />);
    await settle();
    expect(screen.queryByRole('button', { name: 'Sign out anyway' })).not.toBeInTheDocument();

    await act(() => offlineDb.outbox.put(speed));
    expect(await screen.findByRole('button', { name: 'Sign out anyway' })).toBeInTheDocument();
  });

  it('is locked offline, where signing out is off too: a press asks nothing', async () => {
    const { opener } = await renderWithUnsent(speed);
    opener.focus();
    act(() => onlineManager.setOnline(false));
    // Locked, not taken away: focus is on it.
    expectLocked(opener);
    expect(opener).toHaveFocus();
    expect(screen.getByTestId('offline-note')).toHaveTextContent('back online');
    fireEvent.click(opener);
    expect(screen.queryByRole('group', { name: 'Sign out anyway' })).not.toBeInTheDocument();

    act(() => onlineManager.setOnline(true));
    expectUnlocked(opener);
    await userEvent.click(opener);
    expect(question()).toBeInTheDocument();
  });

  it('refuses a press made before it has caught up with the connection going', async () => {
    const { opener } = await renderWithUnsent(speed);
    act(() => {
      onlineManager.setOnline(false);
      fireEvent.click(opener);
    });
    expect(screen.queryByRole('group', { name: 'Sign out anyway' })).not.toBeInTheDocument();
  });

  it('hands focus to Sign out when the writes arrive and take it away from under the focus', async () => {
    const { opener } = await renderWithUnsent(speed);
    opener.focus();
    await act(() => offlineDb.outbox.delete(speed.id));
    await waitFor(() => expect(opener).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign out' })).toHaveFocus());
  });

  it('leaves focus alone when the writes arrive and it was somewhere else', async () => {
    const { opener } = await renderWithUnsent(speed);
    opener.focus();
    opener.blur();
    await act(() => offlineDb.outbox.delete(speed.id));
    await waitFor(() => expect(opener).not.toBeInTheDocument());
    await settle();
    expect(document.body).toHaveFocus();
  });

  it('asks in place first, saying what would be lost, and signs nobody out or deletes anything by asking', async () => {
    const { opener } = await renderWithUnsent(speed, practice('s1'), practice('s2'));
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeDisabled();
    await userEvent.click(opener);

    await waitFor(() => expect(question()).toHaveFocus());
    expect(question()).toHaveTextContent(
      "These haven't reached the server yet. If you sign out now they are deleted from this device and can't be got back:",
    );
    const lines = within(question()).getAllByRole('listitem');
    await waitFor(() =>
      expect(lines.map((line) => line.textContent)).toEqual([
        '2 practice sessions',
        'The new speed of 1 loop',
      ]),
    );
    expect(screen.queryByRole('button', { name: 'Sign out anyway' })).not.toBeInTheDocument();
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(await queuedIds()).toEqual(['s1', 's2', 'speed-1']);
  });

  it('"Keep waiting" puts the question away, hands focus back and loses nothing', async () => {
    const { opener } = await renderWithUnsent(speed);
    await userEvent.click(opener);
    await userEvent.click(within(question()).getByRole('button', { name: 'Keep waiting' }));

    expect(screen.queryByRole('group', { name: 'Sign out anyway' })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Sign out anyway' })).toHaveFocus(),
    );
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(await queuedIds()).toEqual(['speed-1']);
  });

  it("signs out of this device once confirmed, and only then deletes the user's unsent writes, nobody else's", async () => {
    const { opener } = await renderWithUnsent(speed, practice('s1'), practice('theirs', 'u2'));
    await userEvent.click(opener);
    await userEvent.click(confirmButton());

    await waitFor(() =>
      expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' }),
    );
    await waitFor(async () => expect(await queuedIds()).toEqual(['theirs']));
  });

  it('deletes them when the device is signed out though the server could not be told (the connection that never answers)', async () => {
    // auth-js removes the local session first; the request to revoke it then fails.
    fakeSupabase.auth.signOut.mockResolvedValue({ error: { message: 'Failed to fetch' } });
    const { opener } = await renderWithUnsent(speed);
    await userEvent.click(opener);
    await userEvent.click(confirmButton());
    await waitFor(async () => expect(await queuedIds()).toEqual([]));
  });

  // 20 batch 6 Review: the connection this is for answers nothing, the server's revoke
  // included. auth-js removes the session and says SIGNED_OUT first, then awaits that
  // request with no time limit: the promised delete must not wait for it.
  it('deletes them as soon as the device is signed out, though the server never answers the revoke', async () => {
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession()));
    fakeSupabase.auth.signOut.mockImplementation(() => {
      localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
      act(() => emitAuthEvent('SIGNED_OUT', null));
      return new Promise(() => {});
    });
    const { opener } = await renderWithUnsent(speed, practice('s1'), practice('theirs', 'u2'));
    await userEvent.click(opener);
    await userEvent.click(confirmButton());
    await waitFor(async () => expect(await queuedIds()).toEqual(['theirs']));
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('deletes nothing when the sign-out failed and the user is still signed in, and says it failed', async () => {
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession()));
    fakeSupabase.auth.signOut.mockResolvedValue({ error: { message: 'storage is locked' } });
    const { opener } = await renderWithUnsent(speed);
    await userEvent.click(opener);
    await userEvent.click(confirmButton());

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't sign out.");
    expect(await queuedIds()).toEqual(['speed-1']);
    // Still asking: the user can try again or keep waiting.
    expectUnlocked(confirmButton());
  });

  it('signs out once for a confirm pressed twice', async () => {
    let finish!: (result: { error: null }) => void;
    fakeSupabase.auth.signOut.mockReturnValue(
      new Promise<{ error: null }>((resolve) => (finish = resolve)),
    );
    const { opener } = await renderWithUnsent(speed);
    await userEvent.click(opener);
    const confirm = confirmButton();
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() =>
      expectLocked(within(question()).getByRole('button', { name: 'Signing out…' })),
    );
    fireEvent.click(within(question()).getByRole('button', { name: 'Signing out…' }));
    // "Keep waiting" is locked too: the sign-out is under way.
    fireEvent.click(within(question()).getByRole('button', { name: 'Keep waiting' }));
    expect(question()).toBeInTheDocument();
    await act(async () => finish({ error: null }));
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1);
  });

  it('is locked, not taken away, when the connection goes while it is asking; a press then does nothing', async () => {
    const { opener } = await renderWithUnsent(speed);
    await userEvent.click(opener);
    const confirm = confirmButton();
    confirm.focus();
    act(() => onlineManager.setOnline(false));

    expectLocked(confirm);
    expect(confirm).toHaveFocus();
    fireEvent.click(confirm);
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(await queuedIds()).toEqual(['speed-1']);

    act(() => onlineManager.setOnline(true));
    expectUnlocked(confirm);
    await userEvent.click(confirm);
    await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
  });

  it('refuses a confirm pressed before it has caught up with the connection going', async () => {
    const { opener } = await renderWithUnsent(speed);
    await userEvent.click(opener);
    const confirm = confirmButton();
    act(() => {
      onlineManager.setOnline(false);
      fireEvent.click(confirm);
    });
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it('keeps its list up to date, and says so when everything has arrived while it was asking', async () => {
    const { opener } = await renderWithUnsent(speed, practice('s1'));
    await userEvent.click(opener);
    const confirm = confirmButton();
    confirm.focus();
    await within(question()).findByText('1 practice session');

    await act(() => offlineDb.outbox.delete('s1'));
    await waitFor(() =>
      expect(within(question()).queryByText('1 practice session')).not.toBeInTheDocument(),
    );
    expect(within(question()).getByText('The new speed of 1 loop')).toBeInTheDocument();

    await act(() => offlineDb.outbox.delete('speed-1'));
    await waitFor(() =>
      expect(question()).toHaveTextContent(
        'Everything has arrived now, so signing out loses nothing.',
      ),
    );
    // The same button, still focused, now a plain sign-out.
    expect(confirm).toHaveFocus();
    expect(confirm).toHaveTextContent('Sign out');
    expect(confirm).not.toHaveTextContent('lose');
    await userEvent.click(confirm);
    await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
  });

  it('deletes nothing it has not named: a write queued after "Everything has arrived" stops that press', async () => {
    const { opener } = await renderWithUnsent(speed);
    await userEvent.click(opener);
    const confirm = confirmButton();
    await act(() => offlineDb.outbox.delete('speed-1'));
    await waitFor(() => expect(confirm).toHaveTextContent(/^Sign out$/));

    // Queued a moment ago (another tab, a hidden page): the button hasn't caught up.
    await offlineDb.outbox.put(practice('late'));
    fireEvent.click(confirm);
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(await queuedIds()).toEqual(['late']);
    // Now it says what would go, and can be confirmed.
    expect(await within(question()).findByText('1 practice session')).toBeInTheDocument();
    await userEvent.click(confirmButton());
    await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
    await waitFor(async () => expect(await queuedIds()).toEqual([]));
  });

  it('names a save this page is still sending, which has no entry to count', async () => {
    const queryClient = testQueryClient();
    void queryClient
      .getMutationCache()
      .build(queryClient, {
        mutationKey: settingsKeys.writes('user-1'),
        mutationFn: () => new Promise(() => {}),
      })
      .execute(undefined);
    renderRoutes(<Route path="/" element={<SignOutButton />} />, { queryClient });
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out anyway' }));
    await waitFor(() =>
      expect(
        within(question())
          .getAllByRole('listitem')
          .map((line) => line.textContent),
      ).toEqual(['A save that is still in progress']),
    );
  });

  it('in the sidebar, where there is no room to ask, points to Settings instead', async () => {
    await offlineDb.outbox.put(speed);
    renderRoutes(
      <>
        <Route path="/" element={<SignOutButton anyway="inSettings" />} />
        <Route path="/settings" element={<p>Settings page</p>} />
      </>,
    );
    const link = await screen.findByRole('link', { name: 'Sign out anyway, in Settings' });
    expect(screen.queryByRole('button', { name: 'Sign out anyway' })).not.toBeInTheDocument();
    await userEvent.click(link);
    expect(await screen.findByText('Settings page')).toBeInTheDocument();
  });

  // 20 batch 6 Test: the rest of the question's windows.
  const lines = () =>
    within(question())
      .getAllByRole('listitem')
      .map((line) => line.textContent);
  const loopEdit = (id: string, loopId: string, changes: object): OutboxEntry => ({
    kind: 'loopEdit',
    id,
    userId: 'user-1',
    queuedAt: 3,
    songId: 'song-1',
    loopId,
    changes,
  });
  const played = (id: string, songId: string): OutboxEntry => ({
    kind: 'songPlayed',
    id,
    userId: 'user-1',
    queuedAt: 4,
    songId,
    playedAt: '2026-11-23T18:00:00.000Z',
  });
  /** A write this page is sending, under `mutationKey`, that never answers. */
  function pendingWrite(queryClient: QueryClient, mutationKey: readonly unknown[]) {
    void queryClient
      .getMutationCache()
      .build(queryClient, { mutationKey, mutationFn: () => new Promise(() => {}) })
      .execute(undefined);
  }

  it('lists every kind that is waiting in its own words, loops and songs counted once each, in one fixed order', async () => {
    const queryClient = testQueryClient();
    pendingWrite(queryClient, songKeys.writes('user-1'));
    await offlineDb.outbox.bulkPut([
      played('p1', 'song-1'),
      played('p2', 'song-1'),
      played('p3', 'song-2'),
      loopEdit('name', 'loop-3', { name: 'Fill' }),
      loopEdit('done', 'loop-1', { status: 'finished' }),
      speed,
      loopEdit('speed-again', 'loop-1', { speed_ratio: 0.85 }),
      loopEdit('speed-2', 'loop-2', { speed_ratio: 0.5 }),
      practice('s1'),
      practice('s2'),
      // Someone else's, on the same device: never counted here.
      practice('theirs', 'u2'),
    ]);
    renderRoutes(<Route path="/" element={<SignOutButton />} />, { queryClient });
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out anyway' }));
    await waitFor(() =>
      expect(lines()).toEqual([
        '2 practice sessions',
        'The new speeds of 2 loops',
        '1 loop marked finished',
        '1 other change to a loop',
        'The last-played time of 2 songs',
        'A save that is still in progress',
      ]),
    );
  });

  it('says what it can without a count when the outbox cannot be read, and still signs out on the confirm', async () => {
    const queryClient = testQueryClient();
    pendingWrite(queryClient, sessionKeys.logs('user-1'));
    pendingWrite(queryClient, settingsKeys.writes('user-1'));
    // A database that won't open: every read of the table is refused.
    const blocked = () => Promise.reject(new Error('blocked'));
    const where = vi.spyOn(offlineDb.outbox, 'where').mockImplementation((() => ({
      equals: () => ({ toArray: blocked, count: blocked, sortBy: blocked, delete: blocked }),
    })) as never);
    try {
      renderRoutes(<Route path="/" element={<SignOutButton />} />, { queryClient });
      await userEvent.click(await screen.findByRole('button', { name: 'Sign out anyway' }));
      // Not the same as an outbox read and found empty, which would name the save alone.
      await waitFor(() =>
        expect(lines()).toEqual([
          'Your latest practice or changes',
          'A save that is still in progress',
        ]),
      );
      await userEvent.click(confirmButton());
      await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
    } finally {
      where.mockRestore();
    }
  });

  it('names a queued write that has no row to count (its entry could not be written)', async () => {
    const queryClient = testQueryClient();
    pendingWrite(queryClient, loopKeys.writes('user-1'));
    renderRoutes(<Route path="/" element={<SignOutButton />} />, { queryClient });
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out anyway' }));
    await waitFor(() => expect(lines()).toEqual(['Your latest practice or changes']));
  });

  it('adds to its list a write another tab queues while it is asking', async () => {
    const { opener } = await renderWithUnsent(speed);
    await userEvent.click(opener);
    await waitFor(() => expect(lines()).toEqual(['The new speed of 1 loop']));
    // Another tab's write: straight into the database the tabs share.
    await act(() => offlineDb.outbox.bulkPut([practice('tab-1'), practice('tab-2')]));
    await waitFor(() =>
      expect(lines()).toEqual(['2 practice sessions', 'The new speed of 1 loop']),
    );
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it('deletes nothing until the device is signed out: the rows are all there while the sign-out is under way', async () => {
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession()));
    let finish!: (result: { error: null }) => void;
    fakeSupabase.auth.signOut.mockReturnValue(
      new Promise<{ error: null }>((resolve) => (finish = resolve)),
    );
    const { opener } = await renderWithUnsent(speed, practice('s1'), practice('theirs', 'u2'));
    await userEvent.click(opener);
    await userEvent.click(confirmButton());
    await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
    await settle();
    expect(await queuedIds()).toEqual(['s1', 'speed-1', 'theirs']);

    // auth-js removes the session, then answers.
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
    await act(async () => finish({ error: null }));
    await waitFor(async () => expect(await queuedIds()).toEqual(['theirs']));
  });

  it('deletes nothing when the sign-out throws with the session still stored, and says it failed', async () => {
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession()));
    fakeSupabase.auth.signOut.mockRejectedValue(new Error('lock timed out'));
    const { opener } = await renderWithUnsent(speed);
    await userEvent.click(opener);
    await userEvent.click(confirmButton());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Couldn't sign out.");
    // Fixed copy, never the error's own words.
    expect(alert).not.toHaveTextContent('lock timed out');
    expect(await queuedIds()).toEqual(['speed-1']);
  });

  // Copilot review on #43: auth-js can throw after it has removed the session (storage that
  // failed part-way, a channel to the other tabs that had closed). The device is signed out
  // then, and what the confirm promised holds: the writes it named must not be there to be
  // sent at the next sign-in.
  it("deletes what it named, nobody else's, when the sign-out throws with the session already removed", async () => {
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession()));
    fakeSupabase.auth.signOut.mockImplementation(async () => {
      localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
      throw new Error('channel closed');
    });
    const { opener } = await renderWithUnsent(speed, practice('s1'), practice('theirs', 'u2'));
    await userEvent.click(opener);
    await userEvent.click(confirmButton());
    await waitFor(async () => expect(await queuedIds()).toEqual(['theirs']));
  });

  it('"Stay signed in", once everything has arrived, puts the question away and hands focus to Sign out, now on', async () => {
    const { opener } = await renderWithUnsent(speed);
    await userEvent.click(opener);
    await act(() => offlineDb.outbox.delete('speed-1'));
    await userEvent.click(
      await within(question()).findByRole('button', { name: 'Stay signed in' }),
    );

    expect(screen.queryByRole('group', { name: 'Sign out anyway' })).not.toBeInTheDocument();
    const signOut = screen.getByRole('button', { name: 'Sign out' });
    await waitFor(() => expect(signOut).toHaveFocus());
    expect(signOut).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Sign out anyway' })).not.toBeInTheDocument();
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it('"Keep waiting" still answers with the connection gone, and focus goes back to the opener, locked', async () => {
    const { opener } = await renderWithUnsent(speed);
    await userEvent.click(opener);
    act(() => onlineManager.setOnline(false));
    await userEvent.click(within(question()).getByRole('button', { name: 'Keep waiting' }));

    expect(screen.queryByRole('group', { name: 'Sign out anyway' })).not.toBeInTheDocument();
    const back = screen.getByRole('button', { name: 'Sign out anyway' });
    await waitFor(() => expect(back).toHaveFocus());
    expectLocked(back);
    expect(await queuedIds()).toEqual(['speed-1']);
  });

  // The build's known gap, closed in 20 batch 6 Review: the confirm deletes the rows the list
  // was counted from, not whatever is in the outbox when the delete runs.
  it('deletes only what it named: a write queued in the instant before the confirm, which the list had not caught up with, is kept for the next sign-in', async () => {
    const { opener } = await renderWithUnsent(speed, practice('theirs', 'u2'));
    await userEvent.click(opener);
    const confirm = confirmButton();
    await waitFor(() => expect(lines()).toEqual(['The new speed of 1 loop']));
    await offlineDb.outbox.put(practice('late'));
    fireEvent.click(confirm);
    await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
    await waitFor(async () => expect(await queuedIds()).toEqual(['late', 'theirs']));
    await settle();
    expect(await queuedIds()).toEqual(['late', 'theirs']);
  });

  it('under StrictMode asks once, signs out once and deletes once; "Keep waiting" first changes nothing', async () => {
    await offlineDb.outbox.bulkPut([speed, practice('s1'), practice('theirs', 'u2')]);
    renderRoutes(
      <Route
        path="/"
        element={
          <StrictMode>
            <SignOutButton />
          </StrictMode>
        }
      />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out anyway' }));
    expect(screen.getAllByRole('group', { name: 'Sign out anyway' })).toHaveLength(1);
    await waitFor(() => expect(question()).toHaveFocus());
    await waitFor(() => expect(lines()).toEqual(['1 practice session', 'The new speed of 1 loop']));
    await userEvent.click(within(question()).getByRole('button', { name: 'Keep waiting' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Sign out anyway' })).toHaveFocus(),
    );
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(await queuedIds()).toEqual(['s1', 'speed-1', 'theirs']);

    await userEvent.click(screen.getByRole('button', { name: 'Sign out anyway' }));
    await userEvent.click(confirmButton());
    await waitFor(async () => expect(await queuedIds()).toEqual(['theirs']));
    await settle();
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' });
  });

  // 13.05a: what the first user left on the device is not the next user's to wait for,
  // to be asked about, or to lose.
  it('another user signed in on the device is offered no "Sign out anyway" for the first user\'s kept writes, and their sign-out leaves them', async () => {
    await offlineDb.outbox.bulkPut([speed, practice('s1')]);
    renderRoutes(<Route path="/" element={<SignOutButton />} />, { auth: signedInAs('u2') });
    await settle();
    expect(screen.queryByRole('button', { name: 'Sign out anyway' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('offline-note')).not.toBeInTheDocument();
    const signOut = screen.getByRole('button', { name: 'Sign out' });
    expect(signOut).toBeEnabled();
    await userEvent.click(signOut);
    await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
    await settle();
    expect(await queuedIds()).toEqual(['s1', 'speed-1']);
  });
});

// 20 batch 6, QA fix round 1 (QA issues 5 to 8): where the question is, what is read out with
// it, and how it is drawn once nothing would be lost.
describe('Sign out anyway, where it is and what is said', () => {
  const speed: OutboxEntry = {
    kind: 'loopEdit',
    id: 'speed-1',
    userId: 'user-1',
    queuedAt: 1,
    songId: 'song-1',
    loopId: 'loop-1',
    changes: { speed_ratio: 0.8 },
  };
  const question = () => screen.getByRole('group', { name: 'Sign out anyway' });
  const ARRIVED = 'Everything has arrived now, so signing out loses nothing.';
  // jsdom has no scrollIntoView.
  const scrolledIntoView = vi.fn<(this: Element, options?: ScrollIntoViewOptions) => void>();
  const scrolled = () => scrolledIntoView.mock.contexts;

  beforeEach(() => {
    scrolledIntoView.mockReset();
    Element.prototype.scrollIntoView = scrolledIntoView;
  });
  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  async function openQuestion() {
    await offlineDb.outbox.put(speed);
    renderRoutes(<Route path="/" element={<SignOutButton />} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out anyway' }));
    await within(question()).findByText('The new speed of 1 loop');
  }

  it('brings the whole question on screen when it opens, at once and no further than needed (issue 6)', async () => {
    await openQuestion();
    expect(question()).toHaveFocus();
    // Once as it opens, and once more when the list read from the outbox made it taller.
    expect(scrolled().length).toBeGreaterThan(0);
    expect(new Set(scrolled())).toEqual(new Set([question()]));
    expect(scrolledIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  });

  it('comes on screen again when a line is added while focus is in it, and is left alone once focus has gone elsewhere (issue 6)', async () => {
    await openQuestion();
    scrolledIntoView.mockClear();
    await act(() =>
      offlineDb.outbox.put({ ...speed, id: 'done', changes: { status: 'finished' } }),
    );
    await within(question()).findByText('1 loop marked finished');
    // The scroll is an effect, which can run after the line is drawn.
    await waitFor(() => expect(scrolled()).toEqual([question()]));

    scrolledIntoView.mockClear();
    (document.activeElement as HTMLElement).blur();
    await act(() => offlineDb.outbox.delete('done'));
    await waitFor(() =>
      expect(within(question()).queryByText('1 loop marked finished')).not.toBeInTheDocument(),
    );
    expect(scrolled()).toEqual([]);
  });

  it('is described by its warning and its list, so both are read when it takes focus (issue 7)', async () => {
    await openQuestion();
    const description = question().getAttribute('aria-describedby')!.split(' ');
    const said = description.map((id) => document.getElementById(id)?.textContent).join(' ');
    expect(said).toContain("These haven't reached the server yet.");
    expect(said).toContain('The new speed of 1 loop');
  });

  it('says "Everything has arrived now" in a polite live region that was there, empty, from the start (issue 7)', async () => {
    await openQuestion();
    const status = within(question()).getByRole('status');
    expect(status).toBeEmptyDOMElement();

    await act(() => offlineDb.outbox.delete('speed-1'));
    await waitFor(() => expect(status).toHaveTextContent(ARRIVED));
    // The same element, so it is a change to a region already listened to.
    expect(within(question()).getByRole('status')).toBe(status);
    // And it is what the group is now described by.
    expect(question()).toHaveAccessibleDescription(ARRIVED);

    // Something is queued again, then arrives again: said again.
    await act(() => offlineDb.outbox.put(speed));
    await waitFor(() => expect(status).toBeEmptyDOMElement());
    await act(() => offlineDb.outbox.delete('speed-1'));
    await waitFor(() => expect(status).toHaveTextContent(ARRIVED));
  });

  it('is a destructive confirm only while something would be lost: once all has arrived it is a plain card with a plain button, the same button (issue 8)', async () => {
    await openQuestion();
    const confirm = within(question()).getByRole('button', { name: 'Sign out and lose them' });
    confirm.focus();
    expect(confirm.className).toBe(dangerButtonClass);
    expect(question().className).toContain(dangerPanelClass);

    await act(() => offlineDb.outbox.delete('speed-1'));
    await waitFor(() => expect(confirm).toHaveTextContent(/^Sign out$/));
    expect(confirm).toHaveFocus();
    expect(confirm.className).toBe(buttonClass);
    expect(question().className).not.toContain(dangerPanelClass);
    expect(question().className).toContain(cardClass);
  });

  describe('"Sign out anyway, in Settings" (issue 5)', () => {
    const sidebar = <SignOutButton anyway="inSettings" />;
    const link = () => screen.findByRole('link', { name: 'Sign out anyway, in Settings' });
    const button = () => screen.findByRole('button', { name: 'Sign out anyway' });

    async function renderShell(path: string) {
      await offlineDb.outbox.put(speed);
      renderRoutes(
        <>
          <Route path="/" element={sidebar} />
          <Route
            path="/settings"
            element={
              <>
                {sidebar}
                <main>
                  <SignOutButton />
                </main>
              </>
            }
          />
        </>,
        { path },
      );
    }

    it('lands on the Settings page’s own button: focused and scrolled into view', async () => {
      await renderShell('/');
      await userEvent.click(await link());
      const target = await button();
      await waitFor(() => expect(target).toHaveFocus());
      expect(scrolled()).toHaveLength(1);
      expect(scrolled()[0]).toContainElement(target);
      expect(scrolledIntoView).toHaveBeenCalledWith({ block: 'nearest' });
      await settle();
      expect(scrolled()).toHaveLength(1);
    });

    it('does the same when pressed on Settings itself, every time', async () => {
      await renderShell('/settings');
      const target = await button();
      await settle();
      // Opening Settings from its tab asks for nothing.
      expect(target).not.toHaveFocus();
      expect(scrolled()).toEqual([]);

      await userEvent.click(await link());
      await waitFor(() => expect(target).toHaveFocus());
      expect(scrolled()).toHaveLength(1);
      await userEvent.click(await link());
      await waitFor(() => expect(target).toHaveFocus());
      expect(scrolled()).toHaveLength(2);
    });

    it('lands on the question when it is already open', async () => {
      await renderShell('/settings');
      await userEvent.click(await button());
      await within(question()).findByText('The new speed of 1 loop');
      scrolledIntoView.mockClear();
      await userEvent.click(await link());
      await waitFor(() => expect(question()).toHaveFocus());
      expect(scrolled()).toHaveLength(1);
    });

    // 20 batch 6, QA after fix round 1, new issue 1: with Settings not read yet the button
    // is focused on a short page ("Loading settings…"), and the form then appears above it
    // and pushes it off the window's foot. jsdom lays nothing out, so the page's growth is
    // a ResizeObserver the test fires.
    describe('while the page above it is still being drawn', () => {
      const observers: { fire: () => void; observed: Element[]; disconnected: boolean }[] = [];
      const pageGrows = () => act(() => observers.forEach((observer) => observer.fire()));

      beforeEach(() => {
        observers.length = 0;
        vi.stubGlobal(
          'ResizeObserver',
          class {
            private readonly entry;
            constructor(callback: () => void) {
              this.entry = {
                fire: () => {
                  if (!this.entry.disconnected) callback();
                },
                observed: [] as Element[],
                disconnected: false,
              };
              observers.push(this.entry);
            }
            observe(element: Element) {
              this.entry.observed.push(element);
            }
            disconnect() {
              this.entry.disconnected = true;
            }
          },
        );
      });
      afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
      });

      async function landOnButton() {
        await renderShell('/');
        await userEvent.click(await link());
        const target = await button();
        await waitFor(() => expect(target).toHaveFocus());
        expect(scrolled()).toHaveLength(1);
        // The page is being watched: what follows that says nothing moved could have moved.
        expect(observers.map((observer) => observer.disconnected)).toEqual([false]);
        return target;
      }

      it('comes on screen again each time the page grows, for as long as focus is still on it', async () => {
        const target = await landOnButton();
        expect(observers.flatMap((observer) => observer.observed)).toEqual([document.body]);

        pageGrows();
        expect(scrolled()).toHaveLength(2);
        expect(scrolled()[1]).toContainElement(target);
        pageGrows();
        expect(scrolled()).toHaveLength(3);
      });

      it('is left alone once the user has moved focus on, and nothing is watched after that', async () => {
        const target = await landOnButton();
        target.blur();
        pageGrows();
        expect(scrolled()).toHaveLength(1);
        expect(observers.every((observer) => observer.disconnected)).toBe(true);
      });

      it('stops once the wait for the page is over: a page that grows later moves nothing', async () => {
        await landOnButton();
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(Date.now() + FOCUS_WAIT_MS + 1);
        pageGrows();
        expect(scrolled()).toHaveLength(1);
        expect(observers.every((observer) => observer.disconnected)).toBe(true);
      });

      it('watches nothing once the button has left the page', async () => {
        const target = await landOnButton();
        // The writes arrive: the button, and the question it would ask, go.
        await act(() => offlineDb.outbox.delete('speed-1'));
        await waitFor(() => expect(target).not.toBeInTheDocument());
        pageGrows();
        expect(scrolled()).toHaveLength(1);
        expect(observers.every((observer) => observer.disconnected)).toBe(true);
      });

      it('a second press watches afresh and lets the first watch go', async () => {
        await landOnButton();
        await userEvent.click(await link());
        await waitFor(() => expect(scrolled()).toHaveLength(2));
        expect(observers).toHaveLength(2);
        expect(observers[0]!.disconnected).toBe(true);
        pageGrows();
        expect(scrolled()).toHaveLength(3);
      });
    });

    it('takes no focus from a user who has moved on before the button shows', async () => {
      await offlineDb.outbox.put(speed);
      renderRoutes(
        <>
          <Route path="/" element={sidebar} />
          <Route
            path="/settings"
            element={
              <>
                {sidebar}
                <input aria-label="Elsewhere" />
                <SignOutButton />
              </>
            }
          />
        </>,
        { path: '/' },
      );
      // The writes arrive as the link is pressed: nothing to sign out anyway of, nothing to land on.
      const pressed = await link();
      await act(async () => {
        fireEvent.click(pressed);
        await offlineDb.outbox.delete('speed-1');
      });
      await waitFor(() =>
        expect(
          screen.queryByRole('link', { name: 'Sign out anyway, in Settings' }),
        ).not.toBeInTheDocument(),
      );
      const elsewhere = await screen.findByLabelText('Elsewhere');
      elsewhere.focus();
      await act(() => offlineDb.outbox.put(speed));
      await button();
      await settle();
      expect(elsewhere).toHaveFocus();
    });
  });
});

// Units 21, 22 and 23 each added a kind of practice, and were merged after one another.
// Signing out must lose none of them: a whole song's and free practice's sessions wait in
// the outbox like a loop's, and practice added by hand (Unit 22) is a save with no entry.
describe('Sign out with every kind of practice waiting (Units 21, 22 and 23 together)', () => {
  const startedAt = '2026-12-06T18:00:00.000Z';
  const loopRecord = (id: string): TrackedRecord => ({
    id,
    loopId: 'loop-1',
    startedAt,
    durationSeconds: 45,
    speedRatio: 0.8,
    repeats: 3,
  });
  const songRecord = (id: string): TrackedRecord => ({
    kind: 'song',
    id,
    songId: 'song-1',
    source: 'original',
    startedAt,
    durationSeconds: 240,
    speedRatio: 1,
  });
  const freeRecord = (id: string): TrackedRecord => ({
    kind: 'free',
    id,
    startedAt,
    durationSeconds: 600,
    bpm: 96,
    beatsPerBar: 6,
    beatUnit: 8,
  });
  const waiting = (record: TrackedRecord, userId = 'user-1'): OutboxEntry => ({
    kind: 'session',
    id: record.id,
    userId,
    queuedAt: 2,
    record,
  });
  /** A write of `mutationKey` the server hasn't answered yet; `answer()` lets it land. */
  function pendingWrite(queryClient: QueryClient, mutationKey: readonly unknown[]) {
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    void queryClient
      .getMutationCache()
      .build(queryClient, { mutationKey, mutationFn: () => answered })
      .execute(undefined);
    return () => act(() => answer());
  }
  const question = () => screen.getByRole('group', { name: 'Sign out anyway' });
  const lines = () =>
    within(question())
      .getAllByRole('listitem')
      .map((line) => line.textContent);
  const queuedIds = async () => (await offlineDb.outbox.toArray()).map((entry) => entry.id).sort();

  it.each([
    ['practice added by hand is still being added', outsideKeys.adds('user-1')],
    ['practice added by hand is still being added or deleted', outsideKeys.writes('user-1')],
    ['a song list is still being saved', listKeys.writes('user-1')],
  ])('Sign out is off while %s, and on once it has landed', async (_case, key) => {
    const queryClient = testQueryClient();
    const answer = pendingWrite(queryClient, key);
    renderRoutes(<Route path="/" element={<SignOutButton />} />, { queryClient });
    const button = screen.getByRole('button', { name: 'Sign out' });
    await waitFor(() => expect(button).toBeDisabled());
    expect(screen.getByTestId('offline-note')).toHaveTextContent('still on their way');
    fireEvent.click(button);
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();

    answer();
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
  });

  it('a free session alone holds Sign out up, and is the one thing the question names', async () => {
    await offlineDb.outbox.put(waiting(freeRecord('free-1')));
    renderRoutes(<Route path="/" element={<SignOutButton />} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Sign out anyway' }));

    expect(screen.getByRole('button', { name: 'Sign out' })).toBeDisabled();
    await waitFor(() => expect(lines()).toEqual(['1 practice session']));
  });

  it('names a loop’s, a whole song’s and a free session as three practice sessions, and an entry still being added as a save in progress', async () => {
    const queryClient = testQueryClient();
    pendingWrite(queryClient, outsideKeys.adds('user-1'));
    await offlineDb.outbox.bulkPut([
      waiting(loopRecord('loop-session')),
      waiting(songRecord('song-session')),
      waiting(freeRecord('free-session')),
      // Another user's free practice, kept on the same device: never counted here.
      waiting(freeRecord('theirs'), 'u2'),
    ]);
    renderRoutes(<Route path="/" element={<SignOutButton />} />, { queryClient });

    await userEvent.click(await screen.findByRole('button', { name: 'Sign out anyway' }));

    await waitFor(() =>
      expect(lines()).toEqual(['3 practice sessions', 'A save that is still in progress']),
    );
  });

  it('with only practice being added by hand, the question names the save and no session', async () => {
    const queryClient = testQueryClient();
    pendingWrite(queryClient, outsideKeys.adds('user-1'));
    renderRoutes(<Route path="/" element={<SignOutButton />} />, { queryClient });

    await userEvent.click(await screen.findByRole('button', { name: 'Sign out anyway' }));

    await waitFor(() => expect(lines()).toEqual(['A save that is still in progress']));
  });

  it('confirmed, it deletes the free session with the others it named, and leaves another user’s free session on the device', async () => {
    await offlineDb.outbox.bulkPut([
      waiting(loopRecord('loop-session')),
      waiting(songRecord('song-session')),
      waiting(freeRecord('free-session')),
      waiting(freeRecord('theirs'), 'u2'),
    ]);
    renderRoutes(<Route path="/" element={<SignOutButton />} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out anyway' }));
    await waitFor(() => expect(lines()).toEqual(['3 practice sessions']));
    expect(await queuedIds()).toEqual(['free-session', 'loop-session', 'song-session', 'theirs']);

    await userEvent.click(
      within(question()).getByRole('button', { name: 'Sign out and lose them' }),
    );

    await waitFor(() =>
      expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' }),
    );
    await waitFor(async () => expect(await queuedIds()).toEqual(['theirs']));
  });

  it('"Keep waiting" loses none of them: every kind is still on the device', async () => {
    await offlineDb.outbox.bulkPut([
      waiting(loopRecord('loop-session')),
      waiting(songRecord('song-session')),
      waiting(freeRecord('free-session')),
    ]);
    renderRoutes(<Route path="/" element={<SignOutButton />} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out anyway' }));
    await waitFor(() => expect(lines()).toEqual(['3 practice sessions']));

    await userEvent.click(within(question()).getByRole('button', { name: 'Keep waiting' }));
    await settle();

    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(await queuedIds()).toEqual(['free-session', 'loop-session', 'song-session']);
  });
});
