import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { notifyManager, onlineManager } from '@tanstack/react-query';
import { restoredCacheIsStale } from '@/features/offline/queryPersister';
import { offlineGeneration } from '@/features/offline/offlineData';
import { Route } from 'react-router';
import {
  opArgs,
  queryResult,
  resetFakeSupabase,
  storageResult,
  type FakeResult,
} from '@/test/fakeSupabase';
import { routineKeys } from '@/features/routines/savedRoutine';
import { loopRow } from '@/test/loopTable';
import { renderRoutes, settle, testQueryClient } from '@/test/render';
import { chooseSongAction, moreButton } from '@/test/songActions';
import { LibraryPage } from './LibraryPage';
import type { LibrarySong } from './songForm';
import { markSongPlayedUnobserved } from './songPlayed';
import { songKeys } from './useSongs';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

// Real parsing is covered by parseScore.test.ts; an upload here only needs to get under way.
vi.mock('./parseScore', () => ({
  parseScore: () => ({
    ok: true,
    metadata: { title: 'New', artist: '', originalTempo: 120, barCount: 16, drumTrackIndex: 0 },
  }),
}));

const song = (id: string, overrides: Partial<LibrarySong>): LibrarySong => ({
  id,
  title: id,
  artist: '',
  original_tempo: 120,
  bar_count: 16,
  drum_track_index: 0,
  created_at: '2026-11-01T00:00:00Z',
  last_practiced_at: null,
  ...overrides,
});

// Added oldest to newest: Halo, Waltz, Fill. Practiced most recently: Halo, then Waltz.
const library = [
  song('halo', {
    title: 'Halo',
    artist: 'Beyoncé',
    created_at: '2026-11-01T00:00:00Z',
    last_practiced_at: '2026-11-21T00:00:00Z',
  }),
  song('waltz', {
    title: 'Waltz 3-4',
    artist: 'Fixture',
    created_at: '2026-11-02T00:00:00Z',
    last_practiced_at: '2026-11-10T00:00:00Z',
  }),
  song('fill', { title: 'Chorus Fill', artist: 'Fixture', created_at: '2026-11-03T00:00:00Z' }),
];

const listRows = (songs: LibrarySong[]) =>
  songs.map(({ last_practiced_at, ...rest }) => ({
    ...rest,
    loops: last_practiced_at ? [{ last_practiced_at }] : [],
  }));

/** Serves the list for every read; updates and deletes change what later reads see. */
function serveLibrary(songs: LibrarySong[]) {
  let current = songs;
  queryResult.mockImplementation(async (call): Promise<FakeResult> => {
    // The mastery rings' loops, the streak's sessions, the routines and the song lists: none.
    const none = ['loops', 'practice_sessions', 'routines', 'song_lists', 'song_list_items'];
    if (none.includes(call.table)) {
      return { data: [], error: null };
    }
    const id = call.ops.find((op) => op.method === 'eq' && op.args[0] === 'id')?.args[1];
    if (opArgs(call, 'delete')) {
      current = current.filter((s) => s.id !== id);
      return { data: null, error: null };
    }
    const changes = opArgs(call, 'update')?.[0] as Partial<LibrarySong> | undefined;
    if (changes) {
      current = current.map((s) => (s.id === id ? { ...s, ...changes } : s));
      return { data: current.find((s) => s.id === id), error: null };
    }
    return { data: listRows(current), error: null };
  });
}

function renderLibrary(path = '/library') {
  const view = renderRoutes(<Route path="/library" element={<LibraryPage />} />, { path });
  return { ...view, user: userEvent.setup() };
}

const shownTitles = () =>
  within(screen.getByRole('list'))
    .getAllByRole('link')
    .map((link) => link.textContent);
const location = () => screen.getByTestId('location').textContent;

beforeEach(resetFakeSupabase);

describe('the way into a session', () => {
  const entry = () => screen.queryByRole('link', { name: /^Routines/ });
  const routine = {
    id: 'morning',
    name: 'Morning',
    revision: 1,
    routine_steps: [],
  };
  const routinesAnswer = (answer: FakeResult | Promise<FakeResult>) => {
    const others = queryResult.getMockImplementation()!;
    queryResult.mockImplementation((call) =>
      call.table === 'routines' ? Promise.resolve(answer) : others(call),
    );
  };

  it('is not offered to someone with no routine: the upload comes first', async () => {
    serveLibrary([]);
    renderLibrary();
    await screen.findByText(/^No songs yet/);
    await settle();
    expect(entry()).toBeNull();
    expect(screen.getByRole('link', { name: 'Or start with free practice' })).toBeVisible();
  });

  it('is offered once there is a saved routine, and opens the routines', async () => {
    serveLibrary(library);
    routinesAnswer({ data: [routine], error: null });
    const user = userEvent.setup();
    renderRoutes(
      <>
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/practice" element={<p>Practice</p>} />
      </>,
      { path: '/library' },
    );
    await user.click(await screen.findByRole('link', { name: /Start a session or resume one/ }));
    expect(screen.getByText('Practice')).toBeVisible();
  });

  it('is there at once from the copy on the device, also while the check is refused', async () => {
    serveLibrary(library);
    routinesAnswer({ data: null, error: { code: '42501', message: 'Denied' } });
    const queryClient = testQueryClient();
    queryClient.setQueryData(routineKeys.list('user-1'), [{ ...routine, steps: [] }], {
      updatedAt: 0,
    });
    renderRoutes(<Route path="/library" element={<LibraryPage />} />, {
      path: '/library',
      queryClient,
    });
    expect(entry()).toBeVisible();
    await waitFor(() =>
      expect(queryClient.getQueryState(routineKeys.list('user-1'))?.status).toBe('error'),
    );
    expect(entry()).toBeVisible();
  });

  it('leaves the songs as they are when the routines can’t be read', async () => {
    serveLibrary(library);
    routinesAnswer({ data: null, error: { code: '42501', message: 'Denied' } });
    renderLibrary();
    await screen.findByRole('heading', { name: 'Your songs (3)' });
    await settle();
    expect(entry()).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('LibraryPage', () => {
  it('shows a loading message, then the songs, most recently practiced first', async () => {
    serveLibrary(library);
    renderLibrary();
    expect(screen.getByText('Loading your songs…')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Your songs (3)' })).toBeInTheDocument();
    expect(shownTitles()).toEqual(['Halo', 'Waltz 3-4', 'Chorus Fill']);
    expect(screen.getByLabelText('Sort by')).toHaveValue('practiced');
  });

  // Unit 14 (Test): a recording opened counts as practising the song, for this order only.
  it('puts a song played along to where its recording was last opened, beside the loops’ practice', async () => {
    serveLibrary([
      ...library.slice(0, 2),
      // Never practised, played along to between the other two.
      { ...library[2]!, last_played_at: '2026-11-15T00:00:00Z' },
    ]);
    renderLibrary();
    await screen.findByRole('heading', { name: 'Your songs (3)' });
    expect(shownTitles()).toEqual(['Halo', 'Chorus Fill', 'Waltz 3-4']);
  });

  it('moves a song to the top the moment its recording is opened, and not at all by date added', async () => {
    serveLibrary(library);
    const { queryClient, user } = renderLibrary();
    await screen.findByRole('heading', { name: 'Your songs (3)' });
    expect(shownTitles()).toEqual(['Halo', 'Waltz 3-4', 'Chorus Fill']);

    act(() =>
      markSongPlayedUnobserved(
        queryClient,
        'user-1',
        {
          songId: 'fill',
          playedAt: '2026-11-27T18:30:00.000Z',
        },
        offlineGeneration(),
      ),
    );
    await waitFor(() => expect(shownTitles()).toEqual(['Chorus Fill', 'Halo', 'Waltz 3-4']));
    // Still so once the write has been answered and the list read again.
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    await act(() => queryClient.invalidateQueries({ queryKey: songKeys.forUser('user-1') }));
    expect(shownTitles()).toEqual(['Chorus Fill', 'Halo', 'Waltz 3-4']);

    await user.selectOptions(screen.getByLabelText('Sort by'), 'added');
    expect(shownTitles()).toEqual(['Chorus Fill', 'Waltz 3-4', 'Halo']);
    act(() =>
      markSongPlayedUnobserved(
        queryClient,
        'user-1',
        {
          songId: 'halo',
          playedAt: '2026-11-27T18:31:00.000Z',
        },
        offlineGeneration(),
      ),
    );
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    expect(shownTitles()).toEqual(['Chorus Fill', 'Waltz 3-4', 'Halo']);
  });

  it('invites an upload when the library is empty', async () => {
    serveLibrary([]);
    renderLibrary();
    expect(
      await screen.findByText('No songs yet. Upload a Guitar Pro file to start your library.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Upload a Guitar Pro file')).toBeInTheDocument();
    // A way to sound before any upload (Unit 23): a quiet link, beside the upload, never instead of it.
    expect(screen.getByRole('link', { name: 'Or start with free practice' })).toHaveAttribute(
      'href',
      '/practice',
    );
  });

  it('offers free practice only while the library is known to be empty', async () => {
    serveLibrary(library);
    renderLibrary();
    await screen.findByRole('list');
    expect(screen.queryByRole('link', { name: /free practice/i })).not.toBeInTheDocument();
  });

  it('shows a load error with a retry that recovers', async () => {
    serveLibrary(library);
    const serve = queryResult.getMockImplementation();
    let songsFailed = false;
    queryResult.mockImplementation(async (call) => {
      if (call.table !== 'songs' || songsFailed) return serve!(call);
      songsFailed = true;
      return { data: null, error: { message: 'network down' } };
    });
    const { user } = renderLibrary();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't load your songs. Something went wrong. Try again.",
    );
    serveLibrary(library);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Your songs (3)' })).toBeInTheDocument();
  });

  it('sorts by recently added, keeping the choice in the URL', async () => {
    serveLibrary(library);
    const { user } = renderLibrary();
    await screen.findByRole('list');
    await user.selectOptions(screen.getByLabelText('Sort by'), 'added');
    expect(shownTitles()).toEqual(['Chorus Fill', 'Waltz 3-4', 'Halo']);
    expect(location()).toBe('/library?sort=added');

    await user.selectOptions(screen.getByLabelText('Sort by'), 'practiced');
    expect(shownTitles()).toEqual(['Halo', 'Waltz 3-4', 'Chorus Fill']);
    expect(location()).toBe('/library');
  });

  it('searches title or artist, ignoring case and accents, and keeps the query in the URL', async () => {
    serveLibrary(library);
    const { user } = renderLibrary();
    await screen.findByRole('list');
    const search = screen.getByLabelText('Search title or artist');

    await user.type(search, 'BEYONCE');
    expect(shownTitles()).toEqual(['Halo']);
    expect(location()).toBe('/library?q=BEYONCE');

    await user.clear(search);
    await user.type(search, 'fixture fill');
    expect(shownTitles()).toEqual(['Chorus Fill']);

    await user.clear(search);
    expect(shownTitles()).toHaveLength(3);
    expect(location()).toBe('/library');
  });

  it('restores search and sort from the URL', async () => {
    serveLibrary(library);
    renderLibrary('/library?q=fixture&sort=added');
    await screen.findByRole('list');
    expect(screen.getByLabelText('Search title or artist')).toHaveValue('fixture');
    expect(screen.getByLabelText('Sort by')).toHaveValue('added');
    expect(shownTitles()).toEqual(['Chorus Fill', 'Waltz 3-4']);
  });

  it('falls back to recently practiced for an unknown sort', async () => {
    serveLibrary(library);
    renderLibrary('/library?sort=bogus');
    await screen.findByRole('list');
    expect(screen.getByLabelText('Sort by')).toHaveValue('practiced');
    expect(shownTitles()).toEqual(['Halo', 'Waltz 3-4', 'Chorus Fill']);
  });

  it("says nothing matched without echoing the URL's query", async () => {
    serveLibrary(library);
    renderLibrary('/library?q=%3Cscript%3Exyz');
    expect(await screen.findByText('No songs match your search.')).toBeInTheDocument();
    // The test router's hidden location readout holds the URL, so skip it.
    expect(screen.queryByText(/xyz/, { ignore: 'output' })).not.toBeInTheDocument();
  });

  it('shows an edit in the list straight away', async () => {
    serveLibrary(library);
    const { user } = renderLibrary();
    await screen.findByRole('list');
    await chooseSongAction(user, 'Chorus Fill', 'Edit');
    await user.clear(screen.getByLabelText('Title'));
    await user.type(screen.getByLabelText('Title'), 'Intro Fill');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(shownTitles()).toEqual(['Halo', 'Waltz 3-4', 'Intro Fill']));
  });

  it('keeps a song renamed out of the search open in its editor until the save succeeds', async () => {
    serveLibrary(library);
    const serve = queryResult.getMockImplementation()!;
    let failSave!: () => void;
    const firstSave = new Promise<FakeResult>(
      (resolve) => (failSave = () => resolve({ data: null, error: { message: 'offline' } })),
    );
    let saves = 0;
    queryResult.mockImplementation((call) =>
      opArgs(call, 'update') && saves++ === 0 ? firstSave : serve(call),
    );
    const { user, queryClient } = renderLibrary('/library?q=fill');
    await screen.findByRole('list');
    await chooseSongAction(user, 'Chorus Fill', 'Edit');
    await user.clear(screen.getByLabelText('Title'));
    await user.type(screen.getByLabelText('Title'), 'Intro Groove');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // The optimistic rename no longer matches "fill", but the editor stays.
    await waitFor(() =>
      expect(
        queryClient.getQueryData<LibrarySong[]>(songKeys.forUser('user-1'))?.map((s) => s.title),
      ).toContain('Intro Groove'),
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 0))); // let observers render it
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeInTheDocument();
    expect(screen.queryByText('No songs match your search.')).not.toBeInTheDocument();

    failSave();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't save the song. Something went wrong. Try again.",
    );
    expect(screen.getByLabelText('Title')).toHaveValue('Intro Groove');

    await user.click(screen.getByRole('button', { name: 'Save' }));
    // Saved: the form closes and the song drops out of the "fill" results.
    expect(await screen.findByText('No songs match your search.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Search title or artist'));
    expect(shownTitles()).toContain('Intro Groove');
  });

  it('drops a deleted song from the list', async () => {
    serveLibrary(library);
    const { user } = renderLibrary();
    await screen.findByRole('list');
    await chooseSongAction(user, 'Halo', 'Delete');
    await user.click(screen.getByRole('button', { name: 'Delete song' }));
    await waitFor(() => expect(shownTitles()).toEqual(['Waltz 3-4', 'Chorus Fill']));
  });

  it('hands focus to the next song’s Delete once a song is deleted (bug hunt S4)', async () => {
    serveLibrary(library);
    const { user } = renderLibrary();
    await screen.findByRole('list');
    const before = shownTitles();
    const index = before.indexOf('Halo');
    const next = before[index + 1] ?? before[index - 1];
    await chooseSongAction(user, 'Halo', 'Delete');
    await user.click(screen.getByRole('button', { name: 'Delete song' }));
    await waitFor(() => expect(shownTitles()).not.toContain('Halo'));
    await waitFor(() => expect(moreButton(`${next}`)).toHaveFocus());
  });

  it('hands focus to the upload once the last song is deleted', async () => {
    serveLibrary([library[0]!]);
    const { user } = renderLibrary();
    await screen.findByRole('list');
    await chooseSongAction(user, 'Halo', 'Delete');
    await user.click(screen.getByRole('button', { name: 'Delete song' }));
    expect(await screen.findByText(/No songs yet/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Upload a Guitar Pro file')).toHaveFocus());
  });

  // Unit 13 Test: the hand-over waits for the song to leave; a refused delete keeps it, and focus.
  it('a failed delete of the last song leaves focus on Delete song, and its retry hands it to the upload', async () => {
    serveLibrary([library[0]!]);
    storageResult.mockResolvedValueOnce({ data: null, error: { message: 'storage down' } });
    const { user } = renderLibrary();
    await screen.findByRole('list');
    await chooseSongAction(user, 'Halo', 'Delete');
    const confirm = screen.getByRole('button', { name: 'Delete song' });
    await user.click(confirm);

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't delete the song.");
    await settle();
    expect(shownTitles()).toEqual(['Halo']);
    expect(confirm).toHaveFocus();

    await user.click(confirm);
    expect(await screen.findByText(/No songs yet/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Upload a Guitar Pro file')).toHaveFocus());
  });

  // Copilot review: with the upload off, its file input can't take focus, and
  // the hand-over was used up on it, leaving focus on <body>.
  describe('the last song deleted while the upload is off or busy', () => {
    const uploadSection = () => screen.getByRole('region', { name: 'Add a song' });

    it('hands focus to the upload section when the connection went meanwhile', async () => {
      serveLibrary([library[0]!]);
      let removeFile!: () => void;
      storageResult.mockImplementationOnce(
        () => new Promise((resolve) => (removeFile = () => resolve({ data: {}, error: null }))),
      );
      const { user } = renderLibrary();
      await screen.findByRole('list');
      await chooseSongAction(user, 'Halo', 'Delete');
      await user.click(screen.getByRole('button', { name: 'Delete song' }));
      await waitFor(() => expect(removeFile).toBeDefined());

      act(() => onlineManager.setOnline(false));
      await act(async () => removeFile());

      expect(await screen.findByText(/No songs yet/)).toBeInTheDocument();
      expect(screen.getByLabelText('Upload a Guitar Pro file')).toBeDisabled();
      await waitFor(() => expect(uploadSection()).toHaveFocus());
    });

    // The picker takes more files during an upload, so it takes focus too.
    it('hands focus to the picker while an upload is under way', async () => {
      serveLibrary([library[0]!]);
      const answerLibrary = queryResult.getMockImplementation()!;
      queryResult.mockImplementation(async (call) =>
        call.ops.some((op) => op.method === 'eq' && op.args[0] === 'file_hash')
          ? { data: null, error: null }
          : answerLibrary(call),
      );
      // The file's upload never answers, so the upload stays pending.
      storageResult.mockImplementation(async (call) =>
        call.method === 'upload' ? new Promise<FakeResult>(() => {}) : { data: {}, error: null },
      );
      const { user } = renderLibrary();
      await screen.findByRole('list');
      await user.upload(
        screen.getByLabelText('Upload a Guitar Pro file'),
        new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2])], 'new.gp'),
      );
      expect(await screen.findByText('Uploading new.gp…')).toBeInTheDocument();

      await chooseSongAction(user, 'Halo', 'Delete');
      await user.click(screen.getByRole('button', { name: 'Delete song' }));

      expect(await screen.findByText(/No songs yet/)).toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText('Upload a Guitar Pro file')).toHaveFocus());
    });
  });

  it('hands focus to the search when the deleted song was the only one it showed', async () => {
    serveLibrary(library);
    const { user } = renderLibrary('/library?q=halo');
    await screen.findByRole('list');
    await chooseSongAction(user, 'Halo', 'Delete');
    await user.click(screen.getByRole('button', { name: 'Delete song' }));
    expect(await screen.findByText('No songs match your search.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Search title or artist')).toHaveFocus());
  });

  describe('focus after a rename that leaves the search (Copilot review)', () => {
    const rename = async (path: string, from: string, to: string) => {
      serveLibrary(library);
      const { user } = renderLibrary(path);
      await screen.findByRole('list');
      await chooseSongAction(user, `${from}`, 'Edit');
      const title = screen.getByLabelText('Title');
      await user.clear(title);
      await user.type(title, to);
      await user.click(screen.getByRole('button', { name: 'Save' }));
      return user;
    };

    // 13 Review: the hand-over lives in LibraryPage, which a Cancel alone doesn't re-render.
    it('Cancel hands focus back to the song’s Edit, with nothing saved', async () => {
      serveLibrary(library);
      const { user } = renderLibrary();
      await screen.findByRole('list');
      await chooseSongAction(user, 'Halo', 'Edit');
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(moreButton('Halo')).toHaveFocus());
    });

    it('goes to the search field when no song is left on show', async () => {
      await rename('/library?q=fill', 'Chorus Fill', 'Intro Groove');
      expect(await screen.findByText('No songs match your search.')).toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText('Search title or artist')).toHaveFocus());
    });

    it('goes to the next song’s Edit when others are still on show', async () => {
      // "fixture" matches Waltz and Chorus Fill; renaming Waltz's artist drops it.
      serveLibrary(library);
      const { user } = renderLibrary('/library?q=fixture');
      await screen.findByRole('list');
      const before = shownTitles();
      const index = before.indexOf('Waltz 3-4');
      const next = before[index + 1] ?? before[index - 1];
      await chooseSongAction(user, 'Waltz 3-4', 'Edit');
      const artist = screen.getByLabelText('Artist');
      await user.clear(artist);
      await user.type(artist, 'Someone');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(shownTitles()).not.toContain('Waltz 3-4'));
      await waitFor(() => expect(moreButton(`${next}`)).toHaveFocus());
    });

    it('stays on the song’s own Edit when it still matches', async () => {
      await rename('/library?q=fill', 'Chorus Fill', 'Chorus Fill 2');
      await waitFor(() => expect(moreButton('Chorus Fill 2')).toHaveFocus());
    });
  });
});

describe('the list’s sections', () => {
  const headings = () =>
    screen.queryAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
  const many = [
    ...library,
    song('roxanne', { title: 'Roxanne', artist: 'The Police' }),
    song('beat', { title: 'Beat It', artist: 'Michael Jackson' }),
  ];

  it('puts the songs started above the rest, which go by artist', async () => {
    serveLibrary(many);
    renderLibrary();
    await screen.findByRole('list');
    expect(headings()).toEqual(['Started (2)', 'Not started yet (3)']);
    expect(shownTitles()).toEqual(['Halo', 'Waltz 3-4', 'Chorus Fill', 'Beat It', 'Roxanne']);
  });

  it('counts a song with a loop as started before any of it is practised', async () => {
    serveLibrary(many);
    const serve = queryResult.getMockImplementation()!;
    queryResult.mockImplementation(async (call) =>
      call.table === 'loops'
        ? {
            data: [{ ...loopRow('verse'), song_id: 'beat', songs: { title: 'Beat It' } }],
            error: null,
          }
        : serve(call),
    );
    renderLibrary();
    await waitFor(() => expect(headings()).toEqual(['Started (3)', 'Not started yet (2)']));
    expect(shownTitles()).toEqual(['Halo', 'Waltz 3-4', 'Beat It', 'Chorus Fill', 'Roxanne']);
  });

  it('by artist: the heading says the artist, so the rows don’t', async () => {
    serveLibrary(many);
    const { user } = renderLibrary();
    await screen.findByRole('list');
    await user.selectOptions(screen.getByLabelText('Sort by'), 'Artist');
    expect(location()).toBe('/library?sort=artist');
    expect(headings()).toEqual(['Beyoncé', 'Fixture (2)', 'Michael Jackson', 'The Police']);
    expect(screen.queryByTestId('song-line')).not.toBeInTheDocument();
  });

  it('by title: one list, each row with its artist', async () => {
    serveLibrary(many);
    renderLibrary('/library?sort=title');
    await screen.findByRole('list');
    expect(headings()).toEqual([]);
    expect(shownTitles()).toEqual(['Beat It', 'Chorus Fill', 'Halo', 'Roxanne', 'Waltz 3-4']);
    expect(screen.getByText(/The Police/)).toBeInTheDocument();
  });

  it('keeps an open edit, and what was typed in it, through another order and a search', async () => {
    serveLibrary(many);
    const { user } = renderLibrary();
    await screen.findByRole('list');
    await chooseSongAction(user, 'Halo', 'Edit');
    await user.type(screen.getByLabelText('Title'), ' (Live)');
    await user.selectOptions(screen.getByLabelText('Sort by'), 'Artist');
    expect(screen.getByLabelText('Title')).toHaveValue('Halo (Live)');
    await user.selectOptions(screen.getByLabelText('Sort by'), 'Recently practised');
    // No started song is left but this one, and then no other section at all.
    await user.type(screen.getByLabelText('Search title or artist'), 'halo');
    expect(screen.getByLabelText('Title')).toHaveValue('Halo (Live)');
  });

  it('a song given another artist stays put until its save is answered, then moves with focus on it', async () => {
    serveLibrary(many);
    const serve = queryResult.getMockImplementation()!;
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    queryResult.mockImplementation(async (call) => {
      if (opArgs(call, 'update')) await held;
      return serve(call);
    });
    const { user, queryClient } = renderLibrary('/library?sort=artist');
    await screen.findByRole('list');
    await chooseSongAction(user, 'Chorus Fill', 'Edit');
    await user.clear(screen.getByLabelText('Artist'));
    await user.type(screen.getByLabelText('Artist'), 'Zebrahead');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(
        queryClient.getQueryData<LibrarySong[]>(songKeys.forUser('user-1'))?.map((s) => s.artist),
      ).toContain('Zebrahead'),
    );
    await settle();
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeInTheDocument();
    expect(headings()).toEqual(['Beyoncé', 'Fixture (2)', 'Michael Jackson', 'The Police']);

    answer();
    await waitFor(() =>
      expect(headings()).toEqual([
        'Beyoncé',
        'Fixture',
        'Michael Jackson',
        'The Police',
        'Zebrahead',
      ]),
    );
    expect(shownTitles().at(-1)).toBe('Chorus Fill');
    await waitFor(() => expect(moreButton('Chorus Fill')).toHaveFocus());
  });

  it('a form closed as fresh data draws the list again hands focus on, not to the row about to go', async () => {
    serveLibrary(many);
    const { user, queryClient } = renderLibrary('/library?q=halo');
    await screen.findByRole('list');
    await settle();
    await chooseSongAction(user, 'Halo', 'Edit');
    const readAs = (title: string) =>
      queryClient.setQueryData<LibrarySong[]>(songKeys.forUser('user-1'), (songs) =>
        songs?.map((s) => (s.id === 'halo' ? { ...s, title } : s)),
      );
    // Renamed on another device: out of the search, and held there by its open form.
    act(() => void readAs('Crown'));
    await settle();
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    cancel.focus();
    // The data and the press in one render: the list is drawn with the form closed, its song still held.
    notifyManager.setScheduler((callback) => callback());
    try {
      act(() => {
        fireEvent.click(cancel);
        readAs('Crowns');
      });
    } finally {
      notifyManager.setScheduler((callback) => setTimeout(callback, 0));
    }
    expect(await screen.findByText('No songs match your search.')).toBeInTheDocument();
    expect(screen.getByLabelText('Search title or artist')).toHaveFocus();
  });

  it('a deleted song hands focus to the next row on show, across a heading', async () => {
    serveLibrary(many);
    const { user } = renderLibrary();
    await screen.findByRole('list');
    await chooseSongAction(user, 'Waltz 3-4', 'Delete');
    await user.click(screen.getByRole('button', { name: 'Delete song' }));
    await waitFor(() => expect(shownTitles()).not.toContain('Waltz 3-4'));
    await waitFor(() => expect(moreButton('Chorus Fill')).toHaveFocus());
  });
});

describe('LibraryPage offline (Unit 11)', () => {
  it('says why, rather than loading for ever, when the library was never read on this device', async () => {
    serveLibrary(library);
    act(() => onlineManager.setOnline(false));
    renderLibrary();
    expect(await screen.findByText(/library hasn't been opened on this device yet/)).toBeVisible();
    expect(screen.queryByText('Loading your songs…')).not.toBeInTheDocument();
    expect(queryResult).not.toHaveBeenCalled();

    act(() => onlineManager.setOnline(true));
    expect(await screen.findByRole('heading', { name: 'Your songs (3)' })).toBeInTheDocument();
  });

  it('keeps showing a library read before, offline', async () => {
    serveLibrary(library);
    const queryClient = testQueryClient();
    queryClient.setQueryData(songKeys.forUser('user-1'), library);
    restoredCacheIsStale(queryClient);
    act(() => onlineManager.setOnline(false));
    renderRoutes(<Route path="/library" element={<LibraryPage />} />, {
      path: '/library',
      queryClient,
    });
    expect(await screen.findByRole('heading', { name: 'Your songs (3)' })).toBeInTheDocument();
    await settle();
    expect(queryResult).not.toHaveBeenCalled();
  });
});

describe('LibraryPage layout (12 UX pass)', () => {
  it('has the big drop box while empty, and a compact Upload once there are songs', async () => {
    serveLibrary([]);
    const view = renderLibrary();
    await screen.findByText(/No songs yet/);
    expect(screen.getByText(/or drop one here/)).toBeInTheDocument();
    view.unmount();

    serveLibrary(library);
    renderLibrary();
    await screen.findByRole('heading', { name: 'Your songs (3)' });
    expect(screen.queryByText(/or drop one here/)).not.toBeInTheDocument();
    // The whole library takes a dropped file now, the list included.
    expect(screen.getByTestId('drop-zone')).toContainElement(screen.getByRole('list'));
    expect(screen.getByLabelText('Upload a Guitar Pro file')).toBeInTheDocument();
  });

  // 20 batch 8 (13.37b): the layout a returning user sees while the list loads is the one
  // it has once loaded, so nothing jumps under a pointer on its way to the upload.
  it('is compact while the songs load, and stays so once they are in', async () => {
    serveLibrary(library);
    const serve = queryResult.getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    queryResult.mockImplementation(async (call) => {
      if (call.table === 'songs') await held;
      return serve(call);
    });
    renderLibrary();
    expect(screen.getByText('Loading your songs…')).toBeInTheDocument();
    expect(screen.queryByText(/or drop one here/)).not.toBeInTheDocument();
    expect(screen.getByText(/or drop Guitar Pro files anywhere here/)).toBeInTheDocument();
    const picker = screen.getByLabelText('Upload a Guitar Pro file');

    release();
    await screen.findByRole('heading', { name: 'Your songs (3)' });
    expect(screen.queryByText(/or drop one here/)).not.toBeInTheDocument();
    // The same control, not one drawn anew in another place.
    expect(screen.getByLabelText('Upload a Guitar Pro file')).toBe(picker);
  });

  it('is compact while the songs load, and opens the big drop box only once the list is known to be empty', async () => {
    serveLibrary([]);
    const serve = queryResult.getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    queryResult.mockImplementation(async (call) => {
      if (call.table === 'songs') await held;
      return serve(call);
    });
    renderLibrary();
    expect(screen.getByText('Loading your songs…')).toBeInTheDocument();
    expect(screen.queryByText(/or drop one here/)).not.toBeInTheDocument();

    release();
    await screen.findByText(/No songs yet/);
    expect(screen.getByText(/or drop one here/)).toBeInTheDocument();
  });

  // 20 batch 8, Test: every state but "known to be empty" draws the compact Upload, so the
  // only change of layout left is the empty library's, once.
  const bigBox = () => screen.queryByText(/or drop one here/);
  const compactNote = () => screen.queryByText(/or drop Guitar Pro files anywhere here/);
  const picker = () => screen.getByLabelText('Upload a Guitar Pro file');
  /** Holds the songs read until the returned function is called; other reads answer. */
  function holdSongsRead() {
    const serve = queryResult.getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    queryResult.mockImplementation(async (call) => {
      if (call.table === 'songs') await held;
      return serve(call);
    });
    return () => release();
  }

  it('a new, empty library changes layout once: compact while loading, then the big drop box for good', async () => {
    serveLibrary([]);
    const release = holdSongsRead();
    const { queryClient } = renderLibrary();
    expect(screen.getByText('Loading your songs…')).toBeInTheDocument();
    expect(bigBox()).not.toBeInTheDocument();
    expect(compactNote()).toBeInTheDocument();

    release();
    await screen.findByText(/No songs yet/);
    expect(bigBox()).toBeInTheDocument();
    expect(compactNote()).not.toBeInTheDocument();

    // A background read of the still-empty library is no second change.
    await act(() => queryClient.invalidateQueries({ queryKey: songKeys.forUser('user-1') }));
    await settle();
    expect(bigBox()).toBeInTheDocument();
    expect(screen.queryByText('Loading your songs…')).not.toBeInTheDocument();
  });

  it('an empty library read before on this device opens on the big drop box at once, and keeps it through the fresh read', async () => {
    serveLibrary([]);
    const release = holdSongsRead();
    const queryClient = testQueryClient();
    queryClient.setQueryData(songKeys.forUser('user-1'), []);
    restoredCacheIsStale(queryClient);
    renderRoutes(<Route path="/library" element={<LibraryPage />} />, {
      path: '/library',
      queryClient,
    });
    expect(bigBox()).toBeInTheDocument();
    // The fresh read is on its way under it, not skipped.
    await waitFor(() => expect(queryClient.isFetching({ queryKey: songKeys.all })).toBe(1));
    expect(bigBox()).toBeInTheDocument();

    release();
    await waitFor(() => expect(queryClient.isFetching({ queryKey: songKeys.all })).toBe(0));
    expect(bigBox()).toBeInTheDocument();
  });

  it('a library with songs read before on this device opens compact at once, and stays so through the fresh read', async () => {
    serveLibrary(library);
    const release = holdSongsRead();
    const queryClient = testQueryClient();
    queryClient.setQueryData(songKeys.forUser('user-1'), library);
    restoredCacheIsStale(queryClient);
    renderRoutes(<Route path="/library" element={<LibraryPage />} />, {
      path: '/library',
      queryClient,
    });
    expect(screen.getByRole('heading', { name: 'Your songs (3)' })).toBeInTheDocument();
    expect(bigBox()).not.toBeInTheDocument();
    const before = picker();
    release();
    await settle();
    expect(bigBox()).not.toBeInTheDocument();
    expect(picker()).toBe(before);
  });

  it('offline with nothing read on this device, the Upload is compact, off, and says why', async () => {
    serveLibrary(library);
    act(() => onlineManager.setOnline(false));
    renderLibrary();
    expect(await screen.findByText(/library hasn't been opened on this device yet/)).toBeVisible();
    expect(bigBox()).not.toBeInTheDocument();
    expect(compactNote()).toBeInTheDocument();
    expect(picker()).toBeDisabled();
    // The message that stands for the list is inside the drop zone, as the list will be.
    expect(screen.getByTestId('drop-zone')).toContainElement(
      screen.getByText(/library hasn't been opened on this device yet/),
    );
    const before = picker();

    // Back online with songs: the same control, where it was.
    act(() => onlineManager.setOnline(true));
    expect(await screen.findByRole('heading', { name: 'Your songs (3)' })).toBeInTheDocument();
    expect(bigBox()).not.toBeInTheDocument();
    expect(picker()).toBe(before);
    expect(picker()).toBeEnabled();
  });

  it('on a load error the Upload is compact, and stays so when Try again brings the songs', async () => {
    serveLibrary(library);
    const serve = queryResult.getMockImplementation()!;
    let songsFailed = false;
    queryResult.mockImplementation(async (call) => {
      if (call.table !== 'songs' || songsFailed) return serve(call);
      songsFailed = true;
      return { data: null, error: { message: 'network down' } };
    });
    const { user } = renderLibrary();
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your songs.");
    expect(bigBox()).not.toBeInTheDocument();
    expect(compactNote()).toBeInTheDocument();
    const before = picker();
    expect(before).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Your songs (3)' })).toBeInTheDocument();
    expect(bigBox()).not.toBeInTheDocument();
    expect(picker()).toBe(before);
  });

  it('a load error on an empty library opens the big drop box only once Try again has read it', async () => {
    serveLibrary([]);
    const serve = queryResult.getMockImplementation()!;
    let songsFailed = false;
    queryResult.mockImplementation(async (call) => {
      if (call.table !== 'songs' || songsFailed) return serve(call);
      songsFailed = true;
      return { data: null, error: { message: 'network down' } };
    });
    const { user } = renderLibrary();
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your songs.");
    expect(bigBox()).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(/No songs yet/);
    expect(bigBox()).toBeInTheDocument();
  });

  it('the compact Upload takes a pick while the songs are still loading', async () => {
    serveLibrary(library);
    const answerLibrary = queryResult.getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    queryResult.mockImplementation(async (call) => {
      // The upload's own look-up for a duplicate answers; the list's read is held.
      if (call.ops.some((op) => op.method === 'eq' && op.args[0] === 'file_hash')) {
        return { data: null, error: null };
      }
      if (call.table === 'songs' && !opArgs(call, 'insert')) await held;
      return answerLibrary(call);
    });
    // The file's upload never answers, so the upload stays under way.
    storageResult.mockImplementation(async (call) =>
      call.method === 'upload' ? new Promise<FakeResult>(() => {}) : { data: {}, error: null },
    );
    const { user } = renderLibrary();
    expect(screen.getByText('Loading your songs…')).toBeInTheDocument();
    expect(picker()).toBeEnabled();

    await user.upload(
      picker(),
      new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2])], 'new.gp'),
    );

    expect(await screen.findByText('Uploading new.gp…')).toBeInTheDocument();
    // With the list still unread, and no big box drawn for it.
    expect(screen.getByText('Loading your songs…')).toBeInTheDocument();
    expect(bigBox()).not.toBeInTheDocument();
    release();
  });

  it('a file dragged over the page while the songs load outlines the drop zone, not a big box', async () => {
    serveLibrary(library);
    const release = holdSongsRead();
    renderLibrary();
    const zone = screen.getByTestId('drop-zone');
    expect(zone).toContainElement(screen.getByText('Loading your songs…'));
    fireEvent.dragOver(zone, { dataTransfer: { types: ['Files'] } });
    expect(await screen.findByText('Drop the file to upload it')).toBeInTheDocument();
    expect(bigBox()).not.toBeInTheDocument();
    release();
  });

  it('opens a song from anywhere on its card: one link stretched over it, with its More menu apart from it', async () => {
    serveLibrary(library);
    renderLibrary();
    await screen.findByRole('heading', { name: 'Your songs (3)' });
    const card = screen.getByRole('link', { name: 'Halo' }).closest('li')!;
    const links = within(card).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAccessibleName('Halo');
    // Stretched by its ::after over the card, which is the positioned box.
    expect(card).toHaveClass('relative');
    expect(links[0]?.className).toMatch(/after:absolute/);
    expect(links[0]?.className).toMatch(/after:inset-0/);
    // Not nested: the menu is beside the link, raised above its stretched area.
    const more = within(card).getByRole('button', { name: 'More actions for Halo' });
    expect(links[0]).not.toContainElement(more);
    expect(more.closest('.relative.z-10')).not.toBeNull();
    expect(more.closest('.relative.z-10')).not.toBe(card);
  });

  // 16 QA issue 3: one quiet "More" per row, as the song's loop rows have, not two text buttons.
  it('keeps each song’s Edit and Delete in its More menu', async () => {
    serveLibrary(library);
    const { user } = renderLibrary();
    await screen.findByRole('heading', { name: 'Your songs (3)' });
    const card = screen.getByRole('link', { name: 'Halo' }).closest('li')!;
    expect(
      within(card)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['More actions for Halo']);

    await user.click(moreButton('Halo'));
    expect(
      within(card)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Edit', 'Delete']);
  });

  it('lays the songs out as plain rows between dividers (Unit 16), not cards', async () => {
    serveLibrary(library);
    renderLibrary();
    await screen.findByRole('heading', { name: 'Your songs (3)' });
    expect(screen.getByRole('list')).toHaveClass('divide-y', 'divide-line');
    expect(screen.getByRole('list')).not.toHaveClass('grid');
  });
});
