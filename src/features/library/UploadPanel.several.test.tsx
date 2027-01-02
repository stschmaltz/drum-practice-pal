import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { Route } from 'react-router';
import { SignOutButton } from '@/features/auth/SignOutButton';
import { clearOfflineData } from '@/features/offline/offlineData';
import { FAILURE_COPY } from '@/lib/errorCopy';
import {
  opArgs,
  queryResult,
  resetFakeSupabase,
  storageResult,
  type FakeResult,
  type QueryCall,
} from '@/test/fakeSupabase';
import { expectLocked } from '@/test/locked';
import { renderRoutes, settle, signedInAs, testQueryClient, wrapperFor } from '@/test/render';
import type { ParseResult } from './parseScore';
import { SONG_FILE_MESSAGES } from './songFile';
import { UploadPanel } from './UploadPanel';
import { songKeys } from './useSongs';

// Several files at once. One file's own behaviour is UploadPanel.test.tsx's, and the rules of a
// run on their own are uploadRun.test.ts's; here they meet the real upload over a fake server.

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);
vi.mock('./parseScore', () => ({
  parseScore: (_bytes: Uint8Array, fileName: string): ParseResult => ({
    ok: true,
    metadata: {
      title: fileName.replace('.gp', ''),
      artist: 'Band',
      originalTempo: 120,
      barCount: 16,
      drumTrackIndex: fileName.startsWith('no-drums') ? null : 0,
    },
  }),
}));

const ok = (data: unknown): FakeResult => ({ data, error: null });
const fail = (message: string, code?: string): FakeResult => ({
  data: null,
  error: { message, code },
});
const dropped = () => fail('TypeError: Failed to fetch', '');

/** A Guitar Pro file whose bytes are its own, unless `like` names the file it is a copy of. */
const gp = (name: string, like = name) =>
  new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04]), like], name);
const junk = (name: string) => new File(['not a tab'], name);

/** Every request in the order it was made: "look up", "store", "remove", "save", "list". */
let requests: string[];
/** The songs table, by the hash of the file. */
let saved: Map<string, Record<string, unknown>>;
/** Answers in place of the server for one kind of request, in turn; null lets it through. */
let instead: Record<string, (FakeResult | Promise<FakeResult> | null)[]>;

function answer(kind: string, otherwise: () => FakeResult): Promise<FakeResult> {
  requests.push(kind);
  return Promise.resolve(instead[kind]?.shift() ?? otherwise());
}

function table(call: QueryCall): Promise<FakeResult> {
  const row = opArgs(call, 'insert')?.[0] as Record<string, unknown> | undefined;
  if (row) {
    return answer('save', () => {
      const song = { ...row, created_at: `2026-12-31T00:00:${10 + saved.size}Z` };
      saved.set(row['file_hash'] as string, song);
      return ok(song);
    });
  }
  if (opArgs(call, 'range')) return answer('list', () => ok([]));
  const hash = call.ops.find((op) => op.args[0] === 'file_hash')?.args[1] as string;
  return answer('look up', () => ok(saved.get(hash) ?? null));
}

function deferred() {
  let resolve!: (value: FakeResult) => void;
  const promise = new Promise<FakeResult>((r) => (resolve = r));
  return { promise, resolve };
}

const titles = () => [...saved.values()].map((song) => song['title']);
const picker = () => screen.getByLabelText('Upload a Guitar Pro file');
const progress = () => screen.findByTestId('upload-progress');
const report = () => screen.findByTestId('upload-report');
const said = () => screen.getByTestId('upload-announcement').textContent;
const cancel = () => screen.getByRole('button', { name: /^(Cancel|Stopping…)$/ });
/** Each file listed as not added, as "name: why". */
const listed = async () =>
  within(await report())
    .getAllByRole('listitem')
    .map((item) => [...item.querySelectorAll('span')].map((span) => span.textContent).join(': '));

function renderPanel({ queryClient = testQueryClient() } = {}) {
  const view = renderRoutes(
    <Route
      path="/"
      element={
        <>
          <UploadPanel />
          <SignOutButton />
        </>
      }
    />,
    { queryClient },
  );
  return { ...view, user: userEvent.setup() };
}

/** The page again, on the app's one client: coming back to Songs. */
const comeBack = (queryClient: QueryClient) => renderPanel({ queryClient });

beforeEach(() => {
  resetFakeSupabase();
  requests = [];
  saved = new Map();
  instead = {};
  queryResult.mockImplementation(table);
  storageResult.mockImplementation((call) =>
    answer(call.method === 'upload' ? 'store' : call.method, () => ok({})),
  );
});

describe('several files at once', () => {
  it('go up one after another in the order picked, with one report', async () => {
    const { user } = renderPanel();
    expect(picker()).toHaveAttribute('multiple');
    await user.upload(picker(), [gp('b.gp'), gp('a.gp'), gp('c.gp')]);

    expect(await report()).toHaveTextContent('3 added');
    expect(titles()).toEqual(['b', 'a', 'c']);
    const one = ['look up', 'store', 'save'];
    expect(requests.filter((kind) => kind !== 'list')).toEqual([...one, ...one, ...one]);
    expect(within(await report()).queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Try again/ })).not.toBeInTheDocument();
    expect(picker()).toBeEnabled();
  });

  it('dropped together do the same, a folder among them refused by name', async () => {
    renderPanel();
    const folder = { kind: 'file', webkitGetAsEntry: () => ({ isDirectory: true, name: 'Tabs' }) };
    const file = { kind: 'file', webkitGetAsEntry: () => ({ isDirectory: false, name: 'a.gp' }) };
    fireEvent.drop(screen.getByTestId('drop-zone'), {
      dataTransfer: {
        files: [new File([], 'Tabs'), gp('a.gp'), gp('b.gp')],
        items: [folder, file, file],
      },
    });
    expect(await report()).toHaveTextContent("2 added, 1 couldn't be added");
    expect(await listed()).toEqual([`Tabs: ${SONG_FILE_MESSAGES.folder}`]);
  });

  it('say which of how many, its step and its name', async () => {
    const store = deferred();
    instead['store'] = [null, store.promise];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('b.gp'), gp('c.gp')]);

    await screen.findByText('Uploading b.gp…');
    expect(await progress()).toHaveTextContent('Uploading 2 of 3');
    store.resolve(ok({}));
    expect(await report()).toHaveTextContent('3 added');
  });

  it('a file that fails in the middle stops none of the others, and each says why', async () => {
    instead['store'] = [null, dropped()];
    const { user } = renderPanel();
    await user.upload(picker(), [
      gp('a.gp'),
      junk('notes.gp'),
      gp('lost.gp'),
      gp('copy of a.gp', 'a.gp'),
      gp('z.gp'),
    ]);

    expect(await report()).toHaveTextContent(
      "2 added, 1 already in your library, 2 couldn't be added",
    );
    expect(titles()).toEqual(['a', 'z']);
    expect(await listed()).toEqual([
      `notes.gp: ${SONG_FILE_MESSAGES['not-guitar-pro']}`,
      `lost.gp: ${FAILURE_COPY.network}`,
      // The same file twice in one pick: one upload, and a duplicate.
      'copy of a.gp: Already in your library as “a”.',
    ]);
    expect(await report()).not.toHaveTextContent('Failed to fetch');
    expect(screen.getByRole('link', { name: 'Open “a”' })).toBeInTheDocument();
  });

  it('tries again only what can succeed, on the same files, and keeps the rest of the report', async () => {
    instead['store'] = [dropped()];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('lost.gp'), junk('notes.gp'), gp('z.gp')]);
    expect(await report()).toHaveTextContent("1 added, 2 couldn't be added");

    await user.click(screen.getByRole('button', { name: 'Try again (1 file)' }));
    await waitFor(async () => expect(await report()).toHaveTextContent('2 added'));
    expect(titles()).toEqual(['z', 'lost']);
    expect(await listed()).toEqual([`notes.gp: ${SONG_FILE_MESSAGES['not-guitar-pro']}`]);
    expect(screen.queryByRole('button', { name: /Try again/ })).not.toBeInTheDocument();
  });

  it('says files with no drum track once, together', async () => {
    const { user } = renderPanel();
    await user.upload(picker(), [gp('no-drums 1.gp'), gp('a.gp'), gp('no-drums 2.gp')]);
    expect(await report()).toHaveTextContent(
      'No drum track found in “no-drums 1” and “no-drums 2”.',
    );
  });

  it('lists five files, then all of them, then five', async () => {
    const { user } = renderPanel();
    await user.upload(
      picker(),
      Array.from({ length: 7 }, (_, i) => junk(`${i}.gp`)),
    );
    expect(await listed()).toHaveLength(5);
    await user.click(screen.getByRole('button', { name: 'Show all 7 files' }));
    expect(await listed()).toHaveLength(7);
    await user.click(screen.getByRole('button', { name: 'Show fewer files' }));
    expect(await listed()).toHaveLength(5);
  });

  it('says aloud the start and the ending, in a region that was there before', async () => {
    const store = deferred();
    instead['store'] = [store.promise];
    const { user } = renderPanel();
    const region = screen.getByTestId('upload-announcement');
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toBeEmptyDOMElement();
    await user.upload(picker(), [gp('a.gp'), junk('b.gp')]);
    await screen.findByText('Uploading a.gp…');
    expect(said()).toBe('Uploading 2 files.');
    // The steps and names on screen are in no live region.
    expect((await progress()).closest('[aria-live], [role="status"]')).toBeNull();
    store.resolve(ok({}));
    await report();
    expect(said()).toBe("1 added, 1 couldn't be added.");
    expect(screen.getByTestId('upload-announcement')).toBe(region);
  });
});

describe('files picked or dropped while others go up', () => {
  const zone = () => screen.getByTestId('drop-zone');
  const drop = (...files: File[]) => fireEvent.drop(zone(), { dataTransfer: { files } });

  it('join the end of the run: the total grows, it is said once, and the drop is outlined', async () => {
    const store = deferred();
    instead['store'] = [null, store.promise];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('b.gp'), gp('c.gp')]);
    await screen.findByText('Uploading b.gp…');
    const heard: string[] = [];
    const region = screen.getByTestId('upload-announcement');
    const listening = new MutationObserver(() => heard.push(region.textContent ?? ''));
    listening.observe(region, { childList: true, characterData: true, subtree: true });

    fireEvent.dragOver(zone(), { dataTransfer: { types: ['Files'] } });
    expect(zone()).toHaveClass('border-brand');
    drop(gp('d.gp'), junk('notes.gp'));
    expect(zone()).not.toHaveClass('border-brand');
    expect(await progress()).toHaveTextContent('Uploading 2 of 5');
    // The picker is the other way in.
    await user.upload(picker(), gp('e.gp'));
    expect(await progress()).toHaveTextContent('Uploading 2 of 6');
    await settle();
    expect(heard).toEqual(['Uploading 5 files.', 'Uploading 6 files.']);
    listening.disconnect();
    store.resolve(ok({}));

    expect(await report()).toHaveTextContent("5 added, 1 couldn't be added");
    expect(titles()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(await listed()).toEqual([`notes.gp: ${SONG_FILE_MESSAGES['not-guitar-pro']}`]);
  });

  it('while one file goes up by itself, make it a run of several', async () => {
    const store = deferred();
    instead['store'] = [store.promise];
    const { user } = renderPanel();
    await user.upload(picker(), gp('a.gp'));
    await screen.findByText('Uploading a.gp…');
    drop(gp('b.gp'), gp('c.gp'));
    expect(await progress()).toHaveTextContent('Uploading 1 of 3');
    expect(said()).toBe('Uploading 3 files.');
    store.resolve(ok({}));
    expect(await report()).toHaveTextContent('3 added');
    expect(requests.filter((kind) => kind === 'store')).toHaveLength(3);
  });

  it('while one file goes up by itself, leave the focus its Cancel had on the run’s', async () => {
    const lookUp = deferred();
    instead['look up'] = [lookUp.promise];
    renderPanel();
    drop(gp('a.gp'));
    const alone = await screen.findByRole('button', { name: 'Cancel' });
    act(() => alone.focus());

    drop(gp('b.gp'));
    await progress();
    expect(alone).not.toBeInTheDocument();
    expect(cancel()).toHaveFocus();
    lookUp.resolve(ok(null));
    await report();
  });

  it('or not: one file cancelled by itself hands its Cancel’s focus to the picker', async () => {
    const lookUp = deferred();
    instead['look up'] = [lookUp.promise];
    const { user } = renderPanel();
    drop(gp('a.gp'));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    lookUp.resolve(ok(null));
    expect(await screen.findByText('Upload cancelled. Nothing was saved.')).toBeInTheDocument();
    expect(picker()).toHaveFocus();
  });

  it('while one file goes up by itself, take no focus that was put elsewhere', async () => {
    const lookUp = deferred();
    instead['look up'] = [lookUp.promise];
    renderPanel();
    drop(gp('a.gp'));
    const alone = await screen.findByRole('button', { name: 'Cancel' });
    act(() => alone.focus());
    act(() => alone.blur());

    drop(gp('b.gp'));
    await progress();
    expect(document.body).toHaveFocus();
    lookUp.resolve(ok(null));
    await report();
  });

  it('while a Cancel is stopping it, are said at once and listed as not uploaded, and can go again', async () => {
    const store = deferred();
    instead['store'] = [store.promise];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('b.gp')]);
    await screen.findByText('Uploading a.gp…');
    await user.click(cancel());
    drop(gp('late.gp'));
    expect(await progress()).toHaveTextContent("2 files won't be uploaded.");
    expectLocked(cancel());
    store.resolve(ok({}));

    expect(await report()).toHaveTextContent('None added, 3 not uploaded');
    expect((await listed()).at(-1)).toBe('late.gp: Not uploaded: you cancelled first.');
    expect(titles()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Try again (3 files)' }));
    await waitFor(async () => expect(await report()).toHaveTextContent('3 added'));
    expect(titles()).toEqual(['a', 'b', 'late']);
  });

  it('while the connection is gone, are listed as not uploaded, during a run and after it', async () => {
    const store = deferred();
    instead['store'] = [store.promise];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('b.gp')]);
    await screen.findByText('Uploading a.gp…');
    act(() => onlineManager.setOnline(false));
    drop(gp('during.gp'));
    store.resolve(dropped());
    await report();
    drop(gp('after.gp'));

    expect(await report()).toHaveTextContent("None added, 1 couldn't be added, 3 not uploaded");
    expect((await listed()).slice(1)).toEqual(
      ['b', 'during', 'after'].map((name) => `${name}.gp: Not uploaded: there was no connection.`),
    );
    act(() => onlineManager.setOnline(true));
    await user.click(screen.getByRole('button', { name: 'Try again (4 files)' }));
    await waitFor(async () => expect(await report()).toHaveTextContent('4 added'));
  });

  it('after a dead sign-in has stopped it, are tried themselves, under what is still listed', async () => {
    instead['look up'] = [fail('JWT expired', 'PGRST303'), fail('JWT expired', 'PGRST303')];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('b.gp')]);
    await report();
    drop(gp('c.gp'), gp('d.gp'));
    await waitFor(async () =>
      expect(await listed()).toEqual([
        `a.gp: ${FAILURE_COPY.signIn}`,
        `c.gp: ${FAILURE_COPY.signIn}`,
        'b.gp: Not uploaded: your sign-in ran out first.',
        'd.gp: Not uploaded: your sign-in ran out first.',
      ]),
    );
  });

  it('joined as the last file ends, or just after, none are lost', async () => {
    const save = deferred();
    instead['save'] = [save.promise];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp')]);
    await screen.findByText('Saving a.gp…');
    // Both in one task: the answer is in, and the page has not heard.
    await act(async () => {
      save.resolve(ok({ id: 'a', title: 'a', drum_track_index: 0 }));
      drop(gp('b.gp'));
      await Promise.resolve();
      drop(gp('c.gp'));
    });
    await waitFor(() => expect(titles()).toEqual(['b', 'c']));
    await settle();
    expect(requests.filter((kind) => kind === 'store')).toHaveLength(3);
  });
});

describe('a batch picked after one has ended', () => {
  it('leaves what the last one didn’t add listed until Dismiss, and Try again covers it', async () => {
    instead['store'] = [null, dropped()];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('lost.gp'), junk('notes.gp')]);
    expect(await report()).toHaveTextContent("1 added, 2 couldn't be added");

    const store = deferred();
    instead['store'] = [store.promise];
    await user.upload(picker(), [gp('d.gp'), gp('e.gp')]);
    // Its own count while it goes; the old ones aren't sent again by themselves.
    expect(await progress()).toHaveTextContent('Uploading 1 of 2');
    store.resolve(ok({}));
    expect(await report()).toHaveTextContent("3 added, 2 couldn't be added");
    expect(await listed()).toEqual([
      `lost.gp: ${FAILURE_COPY.network}`,
      `notes.gp: ${SONG_FILE_MESSAGES['not-guitar-pro']}`,
    ]);
    await user.click(screen.getByRole('button', { name: 'Try again (1 file)' }));
    await waitFor(() => expect(titles()).toEqual(['a', 'd', 'e', 'lost']));

    // Put away, it is over: the next batch counts from nothing.
    await user.click(await screen.findByRole('button', { name: /^Dismiss/ }));
    await user.upload(picker(), [gp('f.gp'), gp('g.gp')]);
    expect(await report()).toHaveTextContent('2 added');
    expect(within(await report()).queryByRole('list')).not.toBeInTheDocument();
  });

  it('is told apart by name: a file picked again is listed once, as it ended last', async () => {
    instead['store'] = [dropped()];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('b.gp')]);
    expect(await listed()).toHaveLength(1);
    await user.upload(picker(), [gp('a.gp'), gp('b.gp')]);
    await waitFor(async () =>
      expect(await report()).toHaveTextContent('2 added, 1 already in your library'),
    );
    expect(await listed()).toEqual(['b.gp: Already in your library as “b”.']);
  });

  it('dropped with no connection, joins the report, which keeps the focus its Dismiss had', async () => {
    instead['store'] = [dropped()];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('b.gp')]);
    (await screen.findByRole('button', { name: /^Dismiss/ })).focus();
    act(() => onlineManager.setOnline(false));
    fireEvent.drop(screen.getByTestId('drop-zone'), { dataTransfer: { files: [gp('c.gp')] } });
    expect(await report()).toHaveTextContent("1 added, 1 couldn't be added, 1 not uploaded");
    // The report was drawn anew under the focus.
    expect(await report()).toHaveFocus();
  });
});

describe('the picker', () => {
  it('is one input as the first song changes the layout: a file dialog open over it still answers', () => {
    const { rerender } = render(<UploadPanel />, { wrapper: wrapperFor(testQueryClient()) });
    const input = picker();
    rerender(<UploadPanel compact />);
    expect(picker()).toBe(input);
  });
});

describe('a file the device can’t read', () => {
  /** Moved since it was picked, or in a phone's cloud and not coming down. */
  const gone = (name: string) => {
    const file = gp(name);
    vi.spyOn(file, 'arrayBuffer').mockRejectedValue(new DOMException('gone', 'NotFoundError'));
    return file;
  };

  it('is that file’s own failure: three in a row stop nothing after them', async () => {
    const { user } = renderPanel();
    await user.upload(picker(), [
      gone('1.gp'),
      gone('2.gp'),
      gone('3.gp'),
      gone('4.gp'),
      gp('z.gp'),
    ]);
    expect(await report()).toHaveTextContent("1 added, 4 couldn't be added");
    expect((await listed())[0]).toBe(`1.gp: ${SONG_FILE_MESSAGES.notReadHere}`);
    expect(titles()).toEqual(['z']);
    // The same handle would fail the same way: it has to be picked again.
    expect(screen.queryByRole('button', { name: /Try again/ })).not.toBeInTheDocument();
  });
});

describe('Cancel in the middle of several', () => {
  it('during an upload removes that file, starts none of the rest and keeps what is in', async () => {
    const store = deferred();
    instead['store'] = [null, store.promise];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('b.gp'), gp('c.gp'), gp('d.gp')]);
    await screen.findByText('Uploading b.gp…');
    await user.click(cancel());
    expect(cancel()).toHaveTextContent('Stopping…');
    expectLocked(cancel());
    store.resolve(ok({}));

    expect(await report()).toHaveTextContent('1 added, 3 not uploaded');
    expect(titles()).toEqual(['a']);
    expect(requests.filter((kind) => kind === 'store' || kind === 'remove')).toEqual([
      'store',
      'store',
      'remove',
    ]);
    expect(await listed()).toEqual(
      ['b', 'c', 'd'].map((name) => `${name}.gp: Not uploaded: you cancelled first.`),
    );
    // Cancel left the page with focus on it: the report has it, not <body>.
    expect(await report()).toHaveFocus();
    // And the rest can still go, without picking them again.
    await user.click(screen.getByRole('button', { name: 'Try again (3 files)' }));
    await waitFor(async () => expect(await report()).toHaveTextContent('4 added'));
  });

  it('once the row is being saved, that song still lands and the rest are not started', async () => {
    const save = deferred();
    const { user } = renderPanel();
    instead['save'] = [save.promise];
    await user.upload(picker(), [gp('a.gp'), gp('b.gp')]);
    await screen.findByText('Saving a.gp…');
    await user.click(cancel());
    save.resolve(ok({ id: 'a', title: 'a', drum_track_index: 0 }));

    expect(await report()).toHaveTextContent('1 added, 1 not uploaded');
    expect(requests).not.toContain('remove');
  });

  it('given up for the rest of the page while it was there, it takes no focus as the run ends', async () => {
    const store = deferred();
    instead['store'] = [store.promise];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('b.gp')]);
    await screen.findByText('Uploading a.gp…');
    cancel().focus();
    cancel().blur();
    store.resolve(ok({}));
    expect(await report()).toHaveTextContent('2 added');
    expect(document.body).toHaveFocus();
  });

  it('is locked while the last file is being saved: there is nothing left to cancel', async () => {
    const save = deferred();
    instead['save'] = [null, save.promise];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('b.gp')]);
    await screen.findByText('Saving b.gp…');
    expectLocked(cancel());
    await user.click(cancel());
    save.resolve(ok({ id: 'b', title: 'b', drum_track_index: 0 }));
    expect(await report()).toHaveTextContent('2 added');
  });
});

describe('what stops several files', () => {
  it('going offline: the rest are said as not uploaded, not tried, and go once back online', async () => {
    const store = deferred();
    instead['store'] = [null, store.promise];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('b.gp'), gp('c.gp'), gp('d.gp')]);
    await screen.findByText('Uploading b.gp…');
    act(() => onlineManager.setOnline(false));
    store.resolve(dropped());

    expect(await report()).toHaveTextContent("1 added, 1 couldn't be added, 2 not uploaded");
    expect(await listed()).toEqual([
      `b.gp: ${FAILURE_COPY.network}`,
      'c.gp: Not uploaded: there was no connection.',
      'd.gp: Not uploaded: there was no connection.',
    ]);
    expect(requests.filter((kind) => kind === 'look up')).toHaveLength(2);

    const again = screen.getByRole('button', { name: 'Try again (3 files)' });
    expect(again).toBeDisabled();
    expect(screen.getByText(/Songs can be uploaded once you're back online/)).toBeInTheDocument();
    act(() => onlineManager.setOnline(true));
    // Pressed as the connection goes, before the page has drawn it off.
    act(() => {
      onlineManager.setOnline(false);
      fireEvent.click(again);
    });
    await settle();
    expect(requests.filter((kind) => kind === 'look up')).toHaveLength(2);
    act(() => onlineManager.setOnline(true));
    await user.click(again);
    await waitFor(async () => expect(await report()).toHaveTextContent('4 added'));
    expect(titles()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('a sign-in that has run out: the rest are not sent to be refused', async () => {
    instead['look up'] = [null, fail('JWT expired', 'PGRST303')];
    const { user } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('b.gp'), gp('c.gp')]);
    expect(await report()).toHaveTextContent("1 added, 1 couldn't be added, 1 not uploaded");
    expect(await listed()).toEqual([
      `b.gp: ${FAILURE_COPY.signIn}`,
      'c.gp: Not uploaded: your sign-in ran out first.',
    ]);
    expect(requests.filter((kind) => kind === 'look up')).toHaveLength(2);
  });

  it('a server that answers nothing while the device says it is online: three tries, not sixty', async () => {
    instead['look up'] = Array.from({ length: 60 }, dropped);
    const { user } = renderPanel();
    await user.upload(
      picker(),
      Array.from({ length: 60 }, (_, i) => gp(`${i}.gp`)),
    );
    expect(await report()).toHaveTextContent("None added, 3 couldn't be added, 57 not uploaded");
    expect(requests.filter((kind) => kind === 'look up')).toHaveLength(3);
  });

  it('a sign-out: nothing more is sent as nobody, or as whoever signs in next', async () => {
    const store = deferred();
    instead['store'] = [store.promise];
    const { user, queryClient, unmount } = renderPanel();
    await user.upload(picker(), [gp('a.gp'), gp('b.gp')]);
    await screen.findByText('Uploading a.gp…');
    // What AuthProvider does on SIGNED_OUT; the guard takes the page away.
    unmount();
    queryClient.clear();
    await act(() => clearOfflineData());

    const other = renderRoutes(<Route path="/" element={<UploadPanel />} />, {
      queryClient,
      auth: signedInAs('user-2'),
    });
    store.resolve(ok({}));
    await settle();
    expect(requests.filter((kind) => kind === 'look up')).toHaveLength(1);
    // The first user's file names are nothing to the second.
    expect(screen.queryByTestId('upload-report')).not.toBeInTheDocument();
    expect(picker()).toBeEnabled();
    other.unmount();

    comeBack(queryClient);
    expect(await listed()).toEqual(['b.gp: Not uploaded: you were signed out first.']);
  });
});

describe('Sign out while several files go up', () => {
  it('waits between two files as well as during one', async () => {
    const list = deferred();
    const second = deferred();
    instead['look up'] = [null, second.promise];
    instead['list'] = [list.promise];
    const { user, queryClient } = renderPanel();
    const writes = () => queryClient.isMutating({ mutationKey: songKeys.writes('user-1') });
    // Every change of the count from the press on: one write, from the first file to the last.
    const counts: number[] = [];
    queryClient.getMutationCache().subscribe(() => {
      if (counts.at(-1) !== writes()) counts.push(writes());
    });
    await user.upload(picker(), [gp('a.gp'), gp('b.gp')]);
    await screen.findByText('Checking b.gp…');
    // One that joins is under the same write.
    await user.upload(picker(), gp('c.gp'));
    const signOut = screen.getByRole('button', { name: 'Sign out' });
    await waitFor(() => expect(signOut).toBeDisabled());
    second.resolve(ok(null));
    expect(await report()).toHaveTextContent('3 added');
    list.resolve(ok([]));
    await waitFor(() => expect(signOut).toBeEnabled());
    expect(counts.filter((count) => count > 0)).toEqual([1]);
    expect(counts.at(-1)).toBe(0);
  });
});

describe('leaving Songs while several files go up', () => {
  it('stops nothing: the rest go up, and how it went is there on the way back until dismissed', async () => {
    const store = deferred();
    instead['store'] = [store.promise];
    const first = renderPanel();
    await first.user.upload(picker(), [gp('a.gp'), junk('notes.gp'), gp('c.gp')]);
    await screen.findByText('Uploading a.gp…');
    first.unmount();
    first.queryClient.mount();

    // Back in the middle: where it has got to, with a Cancel.
    const second = comeBack(first.queryClient);
    expect(await progress()).toHaveTextContent('Uploading 1 of 3');
    // What is picked now joins it: there is never a second run beside it.
    await second.user.upload(picker(), gp('d.gp'));
    expect(await progress()).toHaveTextContent('Uploading 1 of 4');
    second.unmount();

    store.resolve(ok({}));
    await waitFor(() => expect(titles()).toEqual(['a', 'c', 'd']));
    await settle();
    // A file that wasn't added is still said, on every way back until it is put away.
    comeBack(first.queryClient).unmount();
    await settle();
    const last = comeBack(first.queryClient);
    expect(await listed()).toEqual([`notes.gp: ${SONG_FILE_MESSAGES['not-guitar-pro']}`]);
    await last.user.click(screen.getByRole('button', { name: /^Dismiss/ }));
    expect(screen.queryByTestId('upload-report')).not.toBeInTheDocument();
    expect(picker()).toHaveFocus();
    last.unmount();
    comeBack(first.queryClient);
    expect(screen.queryByTestId('upload-report')).not.toBeInTheDocument();
    first.queryClient.unmount();
  });

  it('a report with nothing left to act on goes with the page, once it has been seen', async () => {
    const first = renderPanel();
    await first.user.upload(picker(), [gp('a.gp'), gp('b.gp')]);
    expect(await report()).toHaveTextContent('2 added');
    first.unmount();
    await settle();
    comeBack(first.queryClient);
    expect(screen.queryByTestId('upload-report')).not.toBeInTheDocument();
  });
});

describe('under StrictMode', () => {
  // At the root: a <StrictMode> further down doesn't run a mount's effects twice.
  beforeEach(() => configure({ reactStrictMode: true }));
  afterEach(() => configure({ reactStrictMode: false }));

  it('each file goes up once, and a report from while the page was away survives the rehearsed unmount', async () => {
    const store = deferred();
    instead['store'] = [store.promise];
    const first = renderPanel();
    await first.user.upload(picker(), [gp('a.gp'), gp('b.gp')]);
    await screen.findByText('Uploading a.gp…');
    first.unmount();
    store.resolve(ok({}));
    await waitFor(() => expect(titles()).toEqual(['a', 'b']));
    await settle();

    comeBack(first.queryClient);
    await settle();
    expect(await report()).toHaveTextContent('2 added');
    expect(requests.filter((kind) => kind === 'store')).toHaveLength(2);
  });
});
