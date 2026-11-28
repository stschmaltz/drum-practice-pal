import { AuthRetryableFetchError } from '@supabase/supabase-js';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { Route } from 'react-router';
import {
  FAKE_AUTH_STORAGE_KEY,
  fakeSession,
  fakeSupabase,
  queryResult,
  resetFakeSupabase,
} from '@/test/fakeSupabase';
import { songKeys } from '@/features/library/useSongs';
import { loopKeys } from '@/features/loops/loopKeys';
import { songLinkKeys } from '@/features/recordings/songLinkKeys';
import { offlineDb, type OutboxEntry } from '@/features/offline/offlineDb';
import { settingsKeys } from '@/features/settings/useSettings';
import { sessionKeys } from '@/features/practice/sessionKeys';
import { useLogSession } from '@/features/practice/useSessions';
import { expectLocked, expectUnlocked } from '@/test/locked';
import { renderRoutes, settle, testQueryClient } from '@/test/render';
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
        'The speed of 1 loop',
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
    expect(within(question()).getByText('The speed of 1 loop')).toBeInTheDocument();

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
});
