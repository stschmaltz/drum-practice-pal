// Song lists on the Songs page: choosing, making, changing and deleting them.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { Route } from 'react-router';
import { listKeys } from '@/features/lists/listKeys';
import { opArgs, queryResult, resetFakeSupabase } from '@/test/fakeSupabase';
import { listTable } from '@/test/listTable';
import { renderRoutes, settle } from '@/test/render';
import { chooseSongAction, moreButton } from '@/test/songActions';
import { LibraryPage } from './LibraryPage';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const row = (id: string, title: string, artist: string) => ({
  id,
  title,
  artist,
  original_tempo: 120,
  bar_count: 16,
  drum_track_index: 0,
  created_at: '2026-11-01T00:00:00Z',
  loops: [],
});
const library = [
  row('day', 'Day Tripper', 'The Beatles'),
  row('twist', 'Twist And Shout', 'The Beatles'),
  row('breed', 'Breed', 'Nirvana'),
  row('roxanne', 'Roxanne', 'The Police'),
];
const band = { id: 'band', name: 'Band set', songIds: ['day', 'roxanne'] };
const funk = { id: 'funk', name: 'Funk', songIds: [] };
const DROPPED = { message: 'TypeError: Failed to fetch', code: '' };

async function open(lists: Parameters<typeof listTable>[0] = [], path = '/library') {
  const table = listTable(lists);
  const served = { songs: library };
  queryResult.mockImplementation(async (call) => {
    if (table.handles(call)) return table.answer(call);
    return { data: call.table === 'songs' ? served.songs : [], error: null };
  });
  const view = renderRoutes(<Route path="/library" element={<LibraryPage />} />, { path });
  await screen.findByRole('button', { name: 'New list' });
  return { ...view, table, served, user: userEvent.setup() };
}

const listButton = (name: string) => screen.getByRole('button', { name });
const findListButton = (name: string) => screen.findByRole('button', { name });
const shown = () =>
  within(screen.getByRole('list'))
    .getAllByRole('link')
    .map((link) => link.textContent);
const tickBox = (name: string | RegExp) => screen.getByRole('checkbox', { name });
const location = () => screen.getByTestId('location').textContent;
const listMenu = () => screen.findByRole('button', { name: 'More actions for the list Band set' });
/** From the menu of the list on show. */
async function chooseListAction(user: UserEvent, action: 'Edit list' | 'Delete list') {
  await user.click(await listMenu());
  await user.click(screen.getByRole('menuitem', { name: action }));
}
const save = () => screen.getByRole('button', { name: 'Save list' });
const nameField = () => screen.getByLabelText('Name');

beforeEach(resetFakeSupabase);

describe('choosing a list', () => {
  it('with no lists there is only New list, and nothing about lists in a song’s menu', async () => {
    const { user } = await open();
    await screen.findByRole('list');
    await settle();
    expect(within(screen.getByRole('group', { name: 'Lists' })).getAllByRole('button')).toEqual([
      listButton('New list'),
    ]);
    await user.click(moreButton('Breed'));
    expect(screen.queryByRole('menuitem', { name: 'Lists' })).not.toBeInTheDocument();
  });

  it('shows only its songs, says which it is, and keeps it in the URL', async () => {
    const { user } = await open([band, funk]);
    await user.click(await findListButton('Band set'));
    expect(shown()).toEqual(['Day Tripper', 'Roxanne']);
    expect(screen.getByRole('heading', { name: 'Band set (2)' })).toBeInTheDocument();
    expect(listButton('Band set')).toHaveAttribute('aria-pressed', 'true');
    expect(listButton('All')).toHaveAttribute('aria-pressed', 'false');
    expect(location()).toBe('/library?list=band');

    await user.type(screen.getByLabelText('Search title or artist'), 'breed');
    expect(screen.getByText('No songs in this list match your search.')).toBeInTheDocument();
    await user.click(listButton('All'));
    expect(shown()).toEqual(['Breed']);
    expect(location()).toBe('/library?q=breed');
  });

  it('opens on the list in the URL, and on every song for one that isn’t there', async () => {
    const { unmount } = await open([band], '/library?list=band');
    expect(await screen.findByRole('heading', { name: 'Band set (2)' })).toBeInTheDocument();
    unmount();
    await open([band], '/library?list=gone');
    await findListButton('Band set');
    expect(shown()).toHaveLength(4);
    expect(listButton('All')).toHaveAttribute('aria-pressed', 'true');
  });

  it('says an empty list is empty', async () => {
    await open([funk], '/library?list=funk');
    expect(await screen.findByText(/^No songs in this list yet/)).toBeInTheDocument();
  });

  it('a read of the lists that fails leaves the songs on show, and can be tried again', async () => {
    const table = listTable([band]);
    let refuse = true;
    queryResult.mockImplementation(async (call) => {
      if (table.handles(call)) {
        return refuse ? { data: null, error: { message: 'x', code: '42P01' } } : table.answer(call);
      }
      return { data: call.table === 'songs' ? library : [], error: null };
    });
    renderRoutes(<Route path="/library" element={<LibraryPage />} />, {
      path: '/library?list=band',
    });
    expect(await screen.findByText(/Couldn't load your lists\./)).toBeInTheDocument();
    expect(shown()).toHaveLength(4);
    refuse = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(shown()).toEqual(['Day Tripper', 'Roxanne']));
  });
});

describe('a library with no songs (Copilot on #91)', () => {
  it('still shows its lists, to rename and delete, beside the way to a first song', async () => {
    const { user, table, served, queryClient } = await open([band]);
    await findListButton('Band set');
    served.songs = [];
    await act(() => queryClient.invalidateQueries());
    expect(await screen.findByText(/^No songs yet/)).toBeInTheDocument();
    await user.click(listButton('Band set'));
    await chooseListAction(user, 'Edit list');
    await user.clear(nameField());
    await user.type(nameField(), 'Jam');
    await user.click(save());
    await findListButton('Jam');
    await user.click(screen.getByRole('button', { name: 'More actions for the list Jam' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete list' }));
    await user.click(screen.getByRole('button', { name: 'Delete list' }));
    await waitFor(() => expect(table.lists()).toEqual([]));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Lists' })).toBeNull());
    expect(screen.getByText(/^No songs yet/)).toBeInTheDocument();
  });

  it('the last song deleted, focus goes to the upload, not to a search no longer there', async () => {
    const table = listTable([band]);
    let songs = [library[0]!];
    queryResult.mockImplementation(async (call) => {
      if (table.handles(call)) return table.answer(call);
      if (call.table !== 'songs') return { data: [], error: null };
      if (!opArgs(call, 'delete')) return { data: songs, error: null };
      songs = [];
      return { data: null, error: null };
    });
    renderRoutes(<Route path="/library" element={<LibraryPage />} />, { path: '/library' });
    const user = userEvent.setup();
    await findListButton('Band set');
    await chooseSongAction(user, 'Day Tripper', 'Delete');
    await user.click(screen.getByRole('button', { name: 'Delete song' }));
    expect(await screen.findByText(/^No songs yet/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Search title or artist')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Upload a Guitar Pro file')).toHaveFocus());
  });
});

describe('making a list', () => {
  it('takes a suggested name, a song and a whole artist, and opens on the new list', async () => {
    const { user, table } = await open();
    await user.click(listButton('New list'));
    await user.click(screen.getByRole('button', { name: 'Want to learn' }));
    expect(nameField()).toHaveValue('Want to learn');
    await user.click(tickBox('Breed'));
    await user.click(tickBox(/^The Beatles/));
    expect(screen.getByTestId('ticked-count')).toHaveTextContent('3 songs');
    await user.click(save());

    expect(await screen.findByRole('heading', { name: 'Want to learn (3)' })).toBeInTheDocument();
    expect(shown()).toEqual(['Day Tripper', 'Twist And Shout', 'Breed']);
    expect(table.lists()).toMatchObject([
      { name: 'Want to learn', songIds: ['breed', 'day', 'twist'] },
    ]);
    await waitFor(() => expect(listButton('Want to learn')).toHaveFocus());
  });

  it('shows all of a list just made, whatever was searched for before', async () => {
    const { user } = await open([], '/library?q=rox&sort=title');
    await user.click(listButton('New list'));
    await user.type(nameField(), 'Jam');
    await user.click(tickBox('Breed'));
    await user.click(save());
    await screen.findByRole('heading', { name: 'Jam (1)' });
    expect(shown()).toEqual(['Breed']);
    expect(location()).toMatch(/^\/library\?sort=title&list=[0-9a-f-]{36}$/);
  });

  it('the artist’s box says some, all or none, and with a search takes only the songs on show', async () => {
    const { user } = await open();
    await user.click(listButton('New list'));
    const beatles = tickBox(/^The Beatles/) as HTMLInputElement;
    await user.click(tickBox('Day Tripper'));
    expect(beatles).not.toBeChecked();
    expect(beatles.indeterminate).toBe(true);
    await user.click(beatles);
    expect(beatles).toBeChecked();
    expect(beatles.indeterminate).toBe(false);
    await user.click(beatles);
    expect(tickBox('Twist And Shout')).not.toBeChecked();

    await user.type(screen.getByLabelText('Find songs to tick'), 't');
    await user.click(tickBox(/^The Beatles/));
    await user.clear(screen.getByLabelText('Find songs to tick'));
    expect(screen.getByTestId('ticked-count')).toHaveTextContent('2 songs');
    expect(tickBox('Breed')).not.toBeChecked();
  });

  it('refuses no name and a taken one, sending nothing, and Enter in a field saves nothing', async () => {
    const { user, table } = await open([band]);
    await findListButton('Band set');
    await user.click(listButton('New list'));
    await user.click(save());
    expect(screen.getByRole('alert')).toHaveTextContent('Give the list a name.');
    expect(nameField()).toHaveFocus();
    await user.type(nameField(), 'band set');
    await user.click(save());
    expect(screen.getByRole('alert')).toHaveTextContent('You already have a list with that name.');
    await user.clear(nameField());
    await user.type(nameField(), 'Jam{Enter}');
    await settle();
    expect(table.sent).toEqual([]);
  });

  it('a save that got half way is finished by the next press, as one list', async () => {
    const { user, table } = await open();
    await user.click(listButton('New list'));
    await user.type(nameField(), 'Jam');
    await user.click(tickBox('Breed'));
    table.failNext('upsert', DROPPED);
    await user.click(save());
    expect(await screen.findByText(/^Couldn't save the list\./)).toBeInTheDocument();
    expect(tickBox('Breed')).toBeChecked();
    // Renamed between the presses: the list saved by the first takes the name too.
    await user.type(nameField(), ' night');
    await user.click(save());
    expect(await screen.findByRole('heading', { name: 'Jam night (1)' })).toBeInTheDocument();
    expect(table.lists()).toMatchObject([{ name: 'Jam night', songIds: ['breed'] }]);
  });

  // The page that reads the lists again after the failure finds the new one there; a page whose
  // read fails too sends the same insert, and the taken id must not read as a taken name.
  it.each([
    ['read again since', false],
    ['not read again', true],
  ])(
    'a save whose answer was lost makes one list, not two: the lists %s',
    async (_case, noRead) => {
      const { user, table } = await open();
      await user.click(listButton('New list'));
      await user.type(nameField(), 'Jam');
      table.loseNext('insert');
      if (noRead) table.failReads(true);
      await user.click(save());
      await screen.findByText(/^Couldn't save the list\./);
      await settle();
      await user.click(save());
      await waitFor(() => expect(screen.queryByLabelText('Name')).not.toBeInTheDocument());
      expect(table.lists()).toMatchObject([{ name: 'Jam' }]);
      expect(table.sent.filter(({ method }) => method === 'insert')).toHaveLength(noRead ? 2 : 1);
    },
  );

  it('locks every input while its save is out, so nothing changed meanwhile is lost', async () => {
    const { user, table } = await open();
    await user.click(listButton('New list'));
    await user.type(nameField(), 'Jam');
    await user.click(tickBox('Breed'));
    const release = table.holdNext('insert');
    await user.click(save());
    expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled();
    await user.click(tickBox('Roxanne'));
    await user.click(tickBox(/^The Beatles/));
    fireEvent.change(nameField(), { target: { value: 'Other' } });
    fireEvent.submit(nameField().closest('form')!);
    expect(screen.getByTestId('ticked-count')).toHaveTextContent('1 song');
    release();
    await screen.findByRole('heading', { name: 'Jam (1)' });
    expect(table.sent.filter(({ method }) => method === 'insert')).toHaveLength(1);
  });

  it('Cancel makes nothing and gives focus back', async () => {
    const { user, table } = await open();
    await user.click(listButton('New list'));
    await user.type(nameField(), 'Jam');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(listButton('New list')).toHaveFocus());
    expect(table.sent).toEqual([]);
  });
});

describe('changing a list', () => {
  const edit = async (lists = [band, funk]) => {
    const view = await open(lists, '/library?list=band');
    await chooseListAction(view.user, 'Edit list');
    return view;
  };

  it('sends only what changed', async () => {
    const { user, table } = await edit();
    expect(nameField()).toHaveValue('Band set');
    await user.click(tickBox('Day Tripper'));
    await user.click(tickBox('Breed'));
    await user.click(save());
    await waitFor(() => expect(shown()).toEqual(['Breed', 'Roxanne']));
    expect(table.sent.map(({ table: name, method }) => `${method} ${name}`)).toEqual([
      'delete song_list_items',
      'upsert song_list_items',
    ]);
    expect(listButton('Band set')).toHaveFocus();
  });

  it('closes with nothing sent when nothing changed', async () => {
    const { user, table } = await edit();
    await user.click(tickBox('Breed'));
    await user.click(tickBox('Breed'));
    await user.click(save());
    expect(await screen.findByRole('heading', { name: 'Band set (2)' })).toBeInTheDocument();
    expect(table.sent).toEqual([]);
  });

  it('keeps what another device added while the form was open', async () => {
    const { user, table, queryClient } = await edit();
    await user.click(tickBox('Breed'));
    table.setLists([{ ...band, songIds: ['day', 'roxanne', 'twist'] }, funk]);
    await act(() => queryClient.invalidateQueries({ queryKey: listKeys.forUser('user-1') }));
    await waitFor(() => expect(tickBox('Twist And Shout')).toBeChecked());
    await user.click(save());
    await screen.findByRole('heading', { name: 'Band set (4)' });
    expect(table.lists()[0]!.songIds).toEqual(['day', 'roxanne', 'twist', 'breed']);
  });

  it('a list deleted on another device meanwhile: back to the whole library', async () => {
    const { table, queryClient } = await edit();
    table.setLists([funk]);
    await act(() => queryClient.invalidateQueries({ queryKey: listKeys.forUser('user-1') }));
    expect(await screen.findByRole('heading', { name: 'Your songs (4)' })).toBeInTheDocument();
  });

  it('asks before deleting one, keeps its songs, and goes back to All', async () => {
    const { user, table } = await open([band, funk], '/library?list=band');
    await chooseListAction(user, 'Delete list');
    const question = screen.getByRole('group', { name: 'Delete the list Band set' });
    expect(question).toHaveFocus();
    expect(question).toHaveTextContent('Its 2 songs stay in your library.');
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(await listMenu()).toHaveFocus();

    await chooseListAction(user, 'Delete list');
    table.failNext('delete', { message: 'no', code: '42501' });
    await user.click(screen.getByRole('button', { name: 'Delete list' }));
    expect(await screen.findByText(/^Couldn't delete the list\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete list' }));
    expect(await screen.findByRole('heading', { name: 'Your songs (4)' })).toBeInTheDocument();
    expect(table.lists().map(({ name }) => name)).toEqual(['Funk']);
    expect(location()).toBe('/library');
    await waitFor(() => expect(listButton('All')).toHaveFocus());
  });
});

// Copilot on #91: the server did it, the answer was lost, and the cache still shows it undone.
describe('put back after a save whose answer was lost, with no read since', () => {
  it('a song taken out of a list, and its old name', async () => {
    const { user, table } = await open([band, funk], '/library?list=band');
    await chooseListAction(user, 'Edit list');
    await user.type(nameField(), ' 2');
    await user.click(tickBox('Day Tripper'));
    table.failReads(true);
    table.loseNext('delete');
    await user.click(save());
    await screen.findByText(/^Couldn't save the list\./);
    expect(table.lists()[0]).toMatchObject({ name: 'Band set 2', songIds: ['roxanne'] });

    await user.click(tickBox('Day Tripper'));
    await user.clear(nameField());
    await user.type(nameField(), 'Band set');
    await user.click(save());
    await waitFor(() => expect(screen.queryByLabelText('Name')).not.toBeInTheDocument());
    expect(table.lists()[0]).toMatchObject({ name: 'Band set', songIds: ['roxanne', 'day'] });
  });

  it('a list ticked off from the song’s own row', async () => {
    const { user, table } = await open([band, funk]);
    await findListButton('Funk');
    await user.click(moreButton('Day Tripper'));
    await user.click(screen.getByRole('menuitem', { name: 'Lists' }));
    await user.click(tickBox('Band set'));
    table.failReads(true);
    table.loseNext('delete');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(/^Couldn't save the song's lists\./);
    await user.click(tickBox('Band set'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('checkbox')).not.toBeInTheDocument());
    expect(table.lists()[0]!.songIds).toEqual(['roxanne', 'day']);
  });
});

it('a list made while the lists can’t be read isn’t shown as the only one: the page says so, and Try again has it', async () => {
  const table = listTable([band]);
  table.failReads(true);
  queryResult.mockImplementation(async (call) =>
    table.handles(call)
      ? table.answer(call)
      : { data: call.table === 'songs' ? library : [], error: null },
  );
  renderRoutes(<Route path="/library" element={<LibraryPage />} />, { path: '/library' });
  const user = userEvent.setup();
  await screen.findByText(/Couldn't load your lists\./);
  await user.click(listButton('New list'));
  await user.type(nameField(), 'Jam');
  await user.click(tickBox('Breed'));
  await user.click(save());
  expect(await screen.findByText(/Couldn't load your lists\./)).toBeInTheDocument();
  table.failReads(false);
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Jam (1)' })).toBeInTheDocument();
  expect(listButton('Band set')).toBeInTheDocument();
});

describe('one song’s lists', () => {
  const openLists = async (path: string) => {
    const view = await open([band, funk], path);
    await findListButton('Funk');
    await view.user.click(moreButton('Day Tripper'));
    await view.user.click(screen.getByRole('menuitem', { name: 'Lists' }));
    return view;
  };

  it('ticks it in and out, and gives focus back to its row', async () => {
    const { user, table } = await openLists('/library');
    expect(tickBox('Band set')).toBeChecked();
    await user.click(tickBox('Band set'));
    await user.click(tickBox('Funk'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(moreButton('Day Tripper')).toHaveFocus());
    expect(table.lists().map(({ songIds }) => songIds)).toEqual([['roxanne'], ['day']]);
  });

  it('taken out of the list on show, it stays until saved, then focus goes to the next song', async () => {
    const { user, table } = await openLists('/library?list=band');
    await user.click(tickBox('Band set'));
    const release = table.holdNext('delete');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await settle();
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeInTheDocument();
    release();
    await waitFor(() => expect(shown()).toEqual(['Roxanne']));
    await waitFor(() => expect(moreButton('Roxanne')).toHaveFocus());
  });

  it('taken out of the list on show by another device, its open form stays until it is closed', async () => {
    const { user, table, queryClient } = await openLists('/library?list=band');
    await user.click(tickBox('Funk'));
    table.setLists([{ ...band, songIds: ['roxanne'] }, funk]);
    await act(() => queryClient.invalidateQueries({ queryKey: listKeys.forUser('user-1') }));
    await waitFor(() => expect(tickBox('Band set')).not.toBeChecked());
    expect(tickBox('Funk')).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(shown()).toEqual(['Roxanne']));
    expect(table.lists().map(({ songIds }) => songIds)).toEqual([['roxanne'], ['day']]);
  });

  it('a refusal is said in the row, with the ticks kept', async () => {
    const { user, table } = await openLists('/library');
    await user.click(tickBox('Funk'));
    table.failNext('upsert', DROPPED);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/^Couldn't save the song's lists\./)).toBeInTheDocument();
    expect(tickBox('Funk')).toBeChecked();
  });
});

describe('offline', () => {
  it('still chooses lists, and turns off everything that changes one, saying why', async () => {
    const { user, table } = await open([band], '/library?list=band');
    const menu = await listMenu();
    act(() => onlineManager.setOnline(false));
    expect(listButton('New list')).toBeDisabled();
    for (const name of ['Edit list', 'Delete list']) {
      await user.click(menu);
      const item = screen.getByRole('menuitem', { name });
      expect(item).toHaveAttribute('aria-disabled', 'true');
      await user.click(item);
      await user.keyboard('{Escape}');
    }
    expect(screen.queryByRole('button', { name: 'Keep it' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
    expect(screen.getByText(/Lists can be changed once you're back online/)).toBeInTheDocument();
    await user.click(listButton('All'));
    expect(shown()).toHaveLength(4);
    expect(table.sent).toEqual([]);
  });

  it('a form open as the connection goes refuses, keeps its ticks, and saves once it is back', async () => {
    const { user, table } = await open();
    await user.click(listButton('New list'));
    await user.type(nameField(), 'Jam');
    await user.click(tickBox('Breed'));
    act(() => onlineManager.setOnline(false));
    expect(save()).toBeDisabled();
    fireEvent.submit(nameField().closest('form')!);
    await settle();
    expect(table.sent).toEqual([]);
    act(() => onlineManager.setOnline(true));
    await user.click(save());
    await screen.findByRole('heading', { name: 'Jam (1)' });
  });
});
