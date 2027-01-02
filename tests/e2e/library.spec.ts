/// <reference lib="dom" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { fixtures } from '../fixtures/sources.ts';
import { expect, signIn, test, type E2eUser } from './auth';
import {
  auditScreen,
  controlsWithoutFocusRing,
  faults,
  NO_FAULTS,
  textSpillingOutOf,
} from './designPage';
import { chooseSongAction, songRows, userFiles } from './libraryPage';

// Unit 04: upload, dedupe, refuse bad files, edit, delete, search and sort.

const admin = createAdminClient();
const fixture = (name: string) => join(process.cwd(), 'tests', 'fixtures', 'gp', `${name}.gp`);

const uploadInput = (page: Page) => page.getByLabel('Upload a Guitar Pro file');

/** Songs put in by the service role, each a day older than the one before: a list long enough to scroll. */
async function addSongs(user: E2eUser, count: number) {
  const { error } = await admin.from('songs').insert(
    Array.from({ length: count }, (_, i) => {
      const id = crypto.randomUUID();
      return {
        id,
        user_id: user.id,
        title: `Song ${i + 1}`,
        artist: 'Band',
        file_path: `${user.id}/${id}.gp`,
        file_hash: id.replaceAll('-', '').repeat(2),
        original_tempo: 120,
        bar_count: 16,
        drum_track_index: 0,
        created_at: new Date(Date.now() - (i + 1) * 86_400_000).toISOString(),
      };
    }),
  );
  if (error) throw error;
}

async function upload(page: Page, file: string | { name: string; buffer: Buffer }) {
  await uploadInput(page).setInputFiles(
    typeof file === 'string'
      ? file
      : { name: file.name, mimeType: 'application/octet-stream', buffer: file.buffer },
  );
}

test('uploads a Guitar Pro file with its metadata, and warns on a duplicate', async ({
  user,
  page,
}) => {
  await signIn(page, user, '/library');
  await expect(page.getByText('No songs yet.')).toBeVisible();

  await upload(page, fixture('tempo-change'));
  await expect(page.getByRole('status').filter({ hasText: 'Added “Tempo Change”.' })).toBeVisible();
  const list = page.getByRole('list');
  await expect(list.getByRole('link', { name: 'Tempo Change' })).toBeVisible();
  // One line under the name on the list (Unit 16); the file's facts are on the song's overview.
  await expect(list.getByTestId('song-line')).toHaveText('Fixture');

  const [row] = await songRows(user);
  expect(row).toMatchObject({
    title: 'Tempo Change',
    artist: 'Fixture',
    original_tempo: 120,
    bar_count: 16,
    drum_track_index: 0,
    file_path: `${user.id}/${row!.id}.gp`,
  });
  expect(await userFiles(user)).toEqual([`${row!.id}.gp`]);

  // The same bytes under another name are still a duplicate.
  await upload(page, { name: 'renamed.gp', buffer: readFileSync(fixture('tempo-change')) });
  const warning = page.getByRole('status').filter({ hasText: 'already uploaded' });
  await expect(warning).toBeVisible();
  expect(await songRows(user)).toHaveLength(1);
  await warning.getByRole('link', { name: 'Open “Tempo Change”' }).click();
  await expect(page).toHaveURL(`/songs/${row!.id}`);
  await expect(page.getByTestId('song-facts')).toHaveText('16 bars · 120 BPM');
});

test('a file with no drum track uploads with a null index and a note @one-size', async ({
  user,
  page,
}) => {
  await signIn(page, user, '/library');
  await upload(page, fixture('no-drums'));
  await expect(page.getByRole('status').getByText('No drum track found')).toBeVisible();
  await expect(page.getByRole('listitem').getByText('No drum track found')).toBeVisible();
  const [row] = await songRows(user);
  expect(row?.drum_track_index).toBeNull();
});

test('refuses MIDI, non-Guitar Pro and corrupt files, creating nothing @one-size', async ({
  user,
  page,
}) => {
  await signIn(page, user, '/library');
  const alert = page.getByRole('alert');

  await upload(page, { name: 'song.mid', buffer: Buffer.from('MThd\0\0\0\u0006\0\u0001') });
  await expect(alert).toContainText("MIDI files aren't supported");
  await expect(alert).toContainText('Songsterr');

  await upload(page, { name: 'notes.gp', buffer: Buffer.from('not a tab at all') });
  await expect(alert).toContainText("That isn't a Guitar Pro file");

  const truncated = readFileSync(fixture('groove-120')).subarray(0, 300);
  await upload(page, { name: 'broken.gp', buffer: truncated });
  await expect(alert).toContainText("couldn't be read");

  expect(await songRows(user)).toEqual([]);
  expect(await userFiles(user)).toEqual([]);
});

test('accepts a dropped file @one-size', async ({ user, page }) => {
  await signIn(page, user, '/library');
  const bytes = Array.from(readFileSync(fixture('waltz-34')));
  const dataTransfer = await page.evaluateHandle((data) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(data)], 'waltz.gp'));
    return transfer;
  }, bytes);
  await page.getByTestId('drop-zone').dispatchEvent('drop', { dataTransfer });
  await expect(page.getByRole('status').filter({ hasText: 'Added “Waltz 3-4”.' })).toBeVisible();
});

test('edits title and artist, searches, sorts and deletes', async ({ user, page }) => {
  await signIn(page, user, '/library');
  await upload(page, fixture('groove-120'));
  await expect(page.getByRole('status').filter({ hasText: 'Added' })).toBeVisible();
  await upload(page, fixture('waltz-34'));
  await expect(page.getByRole('status').filter({ hasText: 'Added “Waltz 3-4”' })).toBeVisible();

  const titles = page.getByRole('list').getByRole('link');
  await page.getByLabel('Sort by').selectOption('added');
  await expect(titles).toHaveText(['Waltz 3-4', 'Groove 120']);

  await chooseSongAction(page, 'Groove 120', 'Edit');
  await page.getByLabel('Title', { exact: true }).fill('  Back Beat ');
  await page.getByLabel('Artist', { exact: true }).fill('The Band');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(titles).toHaveText(['Waltz 3-4', 'Back Beat']);
  await expect(page.getByText('The Band')).toBeVisible();

  await page.getByLabel('Search title or artist').fill('band');
  await expect(titles).toHaveText(['Back Beat']);
  await page.reload();
  await expect(titles).toHaveText(['Back Beat']);
  await page.getByLabel('Search title or artist').fill('');

  const songs = await songRows(user);
  expect(songs.find((song) => song.title === 'Back Beat')?.artist).toBe('The Band');

  await chooseSongAction(page, 'Waltz 3-4', 'Delete');
  await page.getByRole('button', { name: 'Keep it' }).click();
  await chooseSongAction(page, 'Waltz 3-4', 'Delete');
  await page.getByRole('button', { name: 'Delete song' }).click();
  await expect(titles).toHaveText(['Back Beat']);
  expect((await songRows(user)).map((song) => song.title)).toEqual(['Back Beat']);
  expect(await userFiles(user)).toHaveLength(1);
});

// Test stage -----------------------------------------------------------------

/** Rows of a child table for the user, read past RLS. */
async function childRows(table: 'loops' | 'practice_sessions', user: E2eUser) {
  const { data, error } = await admin.from(table).select('id').eq('user_id', user.id);
  if (error) throw error;
  return data;
}

/** A loop on the song, practiced at `lastPracticedAt`, with one logged session. */
async function addPractice(user: E2eUser, songId: string, lastPracticedAt: string) {
  const loopId = crypto.randomUUID();
  const loop = await admin.from('loops').insert({
    id: loopId,
    user_id: user.id,
    song_id: songId,
    name: 'Fill',
    start_bar: 1,
    end_bar: 2,
    last_practiced_at: lastPracticedAt,
  });
  if (loop.error) throw loop.error;
  const session = await admin.from('practice_sessions').insert({
    id: crypto.randomUUID(),
    user_id: user.id,
    loop_id: loopId,
    started_at: lastPracticedAt,
    duration_seconds: 60,
    speed_ratio: 0.8,
  });
  if (session.error) throw session.error;
}

test('every fixture uploads with the metadata its source declares @one-size', async ({
  user,
  page,
}) => {
  await signIn(page, user, '/library');
  for (const { name, expected } of fixtures) {
    await upload(page, fixture(name));
    await expect(
      page.getByRole('status').filter({ hasText: `Added “${expected.title}”.` }),
    ).toBeVisible();
    const item = page.getByRole('listitem').filter({
      has: page.getByRole('link', { name: expected.title, exact: true }),
    });
    await expect(item.getByTestId('song-line')).toHaveText('Fixture');
    await expect(item.getByText('No drum track found')).toHaveCount(
      expected.drumTrackIndex === null ? 1 : 0,
    );
  }

  const rows = await songRows(user);
  expect(rows).toHaveLength(fixtures.length);
  for (const { expected } of fixtures) {
    expect(rows.find((row) => row.title === expected.title)).toMatchObject({
      artist: 'Fixture',
      original_tempo: expected.tempoAtBar1,
      bar_count: expected.barCount,
      drum_track_index: expected.drumTrackIndex,
    });
  }
  expect((await userFiles(user)).sort()).toEqual(rows.map((row) => `${row.id}.gp`).sort());
});

test('a failed insert removes the uploaded file and lists nothing @one-size', async ({
  user,
  page,
}) => {
  await signIn(page, user, '/library');
  const fileUploads: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/storage/v1/object/gp-files/')) {
      fileUploads.push(request.url());
    }
  });
  await page.route('**/rest/v1/songs**', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'insert broke', code: 'XX000' }),
        })
      : route.continue(),
  );

  await upload(page, fixture('groove-120'));
  await expect(page.getByRole('alert')).toContainText("Couldn't upload groove-120.gp");
  await expect(page.getByText('No songs yet.')).toBeVisible();
  expect(await songRows(user)).toEqual([]);
  // The file went up before the insert failed, so an empty folder means it was removed.
  expect(fileUploads).toHaveLength(1);
  expect(await userFiles(user)).toEqual([]);
});

test('cancelling during the upload removes the file @one-size', async ({ user, page }) => {
  await signIn(page, user, '/library');
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/storage/v1/object/gp-files/**', async (route) => {
    if (route.request().method() === 'POST') await held;
    await route.continue();
  });

  await upload(page, fixture('waltz-34'));
  await expect(page.getByRole('status').filter({ hasText: 'Uploading waltz-34.gp' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  release();

  await expect(page.getByText('Upload cancelled. Nothing was saved.')).toBeVisible();
  expect(await songRows(user)).toEqual([]);
  await expect.poll(() => userFiles(user)).toEqual([]);
});

test('sorts by recent practice, and deleting a song removes its file, loops and sessions @one-size', async ({
  user,
  page,
}) => {
  await signIn(page, user, '/library');
  await upload(page, fixture('groove-120'));
  await expect(page.getByRole('status').filter({ hasText: 'Added “Groove 120”' })).toBeVisible();
  await upload(page, fixture('waltz-34'));
  await expect(page.getByRole('status').filter({ hasText: 'Added “Waltz 3-4”' })).toBeVisible();

  const songs = await songRows(user);
  const groove = songs.find((song) => song.title === 'Groove 120')!;
  const waltz = songs.find((song) => song.title === 'Waltz 3-4')!;
  // Groove was added first but practiced last, so it leads "Recently practised".
  await addPractice(user, waltz.id, '2026-11-20T10:00:00Z');
  await addPractice(user, groove.id, '2026-11-21T10:00:00Z');
  await page.reload();

  const titles = page.getByRole('list').getByRole('link');
  await expect(titles).toHaveText(['Groove 120', 'Waltz 3-4']);
  await page.getByLabel('Sort by').selectOption('added');
  await expect(titles).toHaveText(['Waltz 3-4', 'Groove 120']);
  expect(await childRows('loops', user)).toHaveLength(2);
  expect(await childRows('practice_sessions', user)).toHaveLength(2);

  await chooseSongAction(page, 'Groove 120', 'Delete');
  await page.getByRole('button', { name: 'Delete song' }).click();
  await expect(titles).toHaveText(['Waltz 3-4']);

  expect((await songRows(user)).map((song) => song.id)).toEqual([waltz.id]);
  expect(await userFiles(user)).toEqual([`${waltz.id}.gp`]);
  // The other song's loop and session stay; the deleted song's are gone.
  const { data: loops, error } = await admin.from('loops').select('song_id').eq('user_id', user.id);
  if (error) throw error;
  expect(loops).toEqual([{ song_id: waltz.id }]);
  expect(await childRows('practice_sessions', user)).toHaveLength(1);
});

// 12 UX pass, item 11.
test('once there are songs, a song opens from anywhere on its card, and a file dropped on the list uploads', async ({
  user,
  page,
}) => {
  await signIn(page, user, '/library');
  await upload(page, fixture('groove-120'));
  await expect(page.getByRole('status').filter({ hasText: 'Added' })).toBeVisible();

  // The big drop box has become an Upload button with the same name.
  await expect(page.getByText(/or drop one here/)).toHaveCount(0);
  await expect(uploadInput(page)).toBeAttached();

  const bytes = Array.from(readFileSync(fixture('waltz-34')));
  const dataTransfer = await page.evaluateHandle((data) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(data)], 'waltz.gp'));
    return transfer;
  }, bytes);
  await page.getByRole('list').dispatchEvent('drop', { dataTransfer });
  await expect(page.getByRole('status').filter({ hasText: 'Added “Waltz 3-4”.' })).toBeVisible();

  // A press on the card away from its title (near its lower right corner, below its More
  // menu's button at the top right) opens the song.
  const card = page.getByRole('listitem').filter({ hasText: 'Groove 120' });
  await card.scrollIntoViewIfNeeded();
  const box = await card.boundingBox();
  if (!box) throw new Error('No card');
  await page.mouse.click(box.x + box.width - 12, box.y + box.height - 6);
  await expect(page.getByRole('heading', { level: 1, name: 'Groove 120' })).toBeVisible();
});

// Unit 20, 13.14 and 13.16a: postgrest-js sent every failed read again three times under each
// of TanStack Query's three tries, so a list with no server to reach said "Loading…" for about
// 24 seconds before it said why.
test('a library that can’t reach the server says so within about 5 seconds, and "Try again" reads it @one-size', async ({
  user,
  page,
}) => {
  const dropped: number[] = [];
  const songsRead = /\/rest\/v1\/songs\?/;
  await page.route(songsRead, (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    dropped.push(Date.now());
    return route.abort('connectionfailed');
  });
  await signIn(page, user, '/library');

  const alert = page.getByRole('alert').filter({ hasText: "Couldn't load your songs." });
  await expect(alert).toBeVisible({ timeout: 10_000 });
  const first = dropped[0];
  if (first === undefined) throw new Error('No read of the songs was sent');
  expect(Date.now() - first).toBeLessThan(5000);
  await expect(alert).toContainText("The server couldn't be reached.");
  // One layer retries: the query's three tries, each one request.
  expect(dropped).toHaveLength(3);
  // And nothing is still on its way to be sent again later.
  await page.waitForTimeout(5000);
  expect(dropped).toHaveLength(3);

  await page.unroute(songsRead);
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No songs yet.')).toBeVisible();
});

// 20 batch 8 (13.37b): on a cold start (a device that hasn't read the library yet) the
// upload is the compact button while the songs load, as it is once they are in, so nothing
// moves under a pointer on its way to it. The second context is that device.
test('on a cold start the upload is where it stays: no big drop box while the songs load', async ({
  user,
  page,
  browser,
}) => {
  await signIn(page, user, '/library');
  await upload(page, fixture('groove-120'));
  await expect(page.getByRole('list').getByRole('link', { name: 'Groove 120' })).toBeVisible();

  const context = await browser.newContext();
  try {
    const cold = await context.newPage();
    const songsRead = /\/rest\/v1\/songs\?/;
    const held: (() => void)[] = [];
    await cold.route(songsRead, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      await new Promise<void>((resolve) => held.push(resolve));
      await route.fallback();
    });
    await signIn(cold, user, '/library');

    await expect(cold.getByText('Loading your songs…')).toBeVisible();
    // The read really is held, or this is a list that simply loaded.
    await expect.poll(() => held.length).toBeGreaterThan(0);
    const picker = cold.locator('label').filter({ has: uploadInput(cold) });
    await expect(picker).toBeVisible();
    await expect(cold.getByText(/or drop one here/)).toHaveCount(0);
    const whileLoading = await picker.boundingBox();

    await cold.unroute(songsRead);
    for (const release of held) release();
    await expect(cold.getByRole('list').getByRole('link', { name: 'Groove 120' })).toBeVisible();
    await expect(cold.getByText(/or drop one here/)).toHaveCount(0);
    expect(await picker.boundingBox()).toEqual(whileLoading);
  } finally {
    await context.close();
  }
});

// 20 batch 8, Test (13.37b), the side effect pinned: a brand-new library, not yet known to
// be empty, loads with the compact Upload and opens the big drop box once the read says
// there are no songs. One change of layout, once, for the empty library only.
test('a new, empty library loads with the compact Upload, then opens the big drop box once', async ({
  user,
  page,
}) => {
  const songsRead = /\/rest\/v1\/songs\?/;
  const held: (() => void)[] = [];
  await page.route(songsRead, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    await new Promise<void>((resolve) => held.push(resolve));
    await route.fallback();
  });
  await signIn(page, user, '/library');

  await expect(page.getByText('Loading your songs…')).toBeVisible();
  await expect.poll(() => held.length).toBeGreaterThan(0);
  const picker = page.locator('label').filter({ has: uploadInput(page) });
  await expect(picker).toBeVisible();
  await expect(page.getByText(/or drop Guitar Pro files anywhere here/)).toBeVisible();
  await expect(page.getByText(/or drop one here/)).toHaveCount(0);

  await page.unroute(songsRead);
  for (const release of held) release();
  await expect(page.getByText('No songs yet.')).toBeVisible();
  await expect(page.getByText(/or drop one here/)).toBeVisible();
  await expect(page.getByText(/or drop Guitar Pro files anywhere here/)).toHaveCount(0);
  // The upload it opened is the working one: a file picked there is uploaded.
  await upload(page, fixture('groove-120'));
  await expect(page.getByRole('list').getByRole('link', { name: 'Groove 120' })).toBeVisible();
  await expect(page.getByText(/or drop one here/)).toHaveCount(0);
});

// The songs list's sections (after Unit 23): a library too long to read from the top.
test('a long library: what is started comes first, the rest by artist, and a section an artist', async ({
  user,
  page,
}) => {
  // Rows alone, by the service role: this page reads no file.
  const names = [
    ['Zero', 'Smashing Pumpkins'],
    ["A Hard Day's Night", 'The Beatles'],
    ['Day Tripper', 'The Beatles'],
    ["What's My Age Again?", 'blink\u2010182'],
    ['You Think I Aint Worth A Dollar But I Feel Like A Millionaire', 'Queens of the Stone Age'],
    ['Little Sister', 'Queens of the Stone Age'],
    ...Array.from({ length: 50 }, (_, i) => [`Song ${i + 1}`, `Band ${(i % 25) + 1}`]),
  ] as const;
  const rows = names.map(([title, artist], i) => {
    const id = crypto.randomUUID();
    return {
      id,
      user_id: user.id,
      title,
      artist,
      file_path: `${user.id}/${id}.gp`,
      file_hash: i.toString(16).padStart(64, '0'),
      original_tempo: 120,
      bar_count: 16,
      drum_track_index: 0,
    };
  });
  const inserted = await admin.from('songs').insert(rows);
  if (inserted.error) throw inserted.error;
  await addPractice(user, rows[5]!.id, '2026-11-20T10:00:00Z');

  await signIn(page, user, '/');
  const titles = page.getByRole('list').getByRole('link');
  const headings = page.getByRole('main').getByRole('heading', { level: 3 });
  await expect(headings).toHaveText(['Started', 'Not started yet (55)']);
  await expect(titles).toHaveCount(56);
  expect((await titles.allTextContents()).slice(0, 4)).toEqual([
    'Little Sister',
    'Song 1',
    'Song 26',
    'Song 2',
  ]);

  await page.getByLabel('Sort by').selectOption('Artist');
  await expect(headings).toHaveCount(29);
  const artists = await headings.allTextContents();
  // Band 2 before Band 10, The Beatles under B, blink-182 after them.
  expect(artists.slice(0, 2)).toEqual(['Band 1 (2)', 'Band 2 (2)']);
  expect(artists.slice(25)).toEqual([
    'The Beatles (2)',
    'blink\u2010182',
    'Queens of the Stone Age (2)',
    'Smashing Pumpkins',
  ]);
  expect(faults(await auditScreen(page))).toEqual(NO_FAULTS);

  // A keyboard's hyphen finds the file's typographic one.
  await page.getByLabel('Search title or artist').fill('blink-182');
  await expect(titles).toHaveText(["What's My Age Again?"]);
  await page.getByLabel('Search title or artist').fill('');

  // Moved to another artist, the song is on screen in its new place, with focus.
  await chooseSongAction(page, 'Zero', 'Edit');
  await page.getByLabel('Artist', { exact: true }).fill('Band 1');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(headings.first()).toHaveText('Band 1 (3)');
  const more = page.getByRole('button', { name: 'More actions for Zero' });
  await expect(more).toBeFocused();
  await expect(more).toBeInViewport();
});

// Several files at once, QA issue 7: on a phone the menu opened behind the tab bar at the page's
// end, and the page scrolled no further.
test('the last song of a long list can be edited and deleted: its whole menu is clear of the tab bar', async ({
  user,
  page,
}) => {
  await addSongs(user, 20);
  await signIn(page, user, '/library');
  const last = page.getByRole('listitem').last();
  await expect(last).toContainText('Song 20');
  await last.getByRole('button', { name: /^More/ }).click();
  const remove = page.getByRole('menuitem', { name: 'Delete' });
  await expect(remove).toBeVisible();
  // What a finger would land on, over each item's whole height, without the page being moved for it.
  await expect
    .poll(() =>
      page.getByRole('menuitem').evaluateAll((items) =>
        items.map((item) => {
          const { left, top, width, height } = item.getBoundingClientRect();
          return [2, height / 2, height - 2].every((y) =>
            item.contains(document.elementFromPoint(left + width / 2, top + y)),
          );
        }),
      ),
    )
    .toEqual([true, true]);
  const box = await remove.boundingBox();
  if (!box) throw new Error('No Delete');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('group', { name: /Song 20/ })).toBeFocused();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(last.getByRole('button', { name: /^More/ })).toBeFocused();
});

// Several files at once (after Unit 23) --------------------------------------

const LONG_NAME = `${'Untitled_final_FINAL_'.repeat(8)}.gp`;

/** Every fixture under its own name, a copy of the first, and `junk` files that are no tab. */
const manyFiles = (junk: string[]) => [
  ...fixtures.map(({ name }) => ({ name: `${name}.gp`, buffer: readFileSync(fixture(name)) })),
  { name: 'copy.gp', buffer: readFileSync(fixture(fixtures[0]!.name)) },
  ...junk.map((name) => ({ name, buffer: Buffer.from('not a tab at all') })),
];

const pick = (page: Page, files: { name: string; buffer: Buffer }[]) =>
  uploadInput(page).setInputFiles(
    files.map((file) => ({ ...file, mimeType: 'application/octet-stream' })),
  );

test('several files picked at once all go up, and the ones that can’t are said with why', async ({
  user,
  page,
}) => {
  await signIn(page, user, '/library');
  // The page's own first read is over: what is counted from here is the run's.
  await expect(page.getByText('No songs yet.')).toBeVisible();
  const listReads: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'GET' && /\/rest\/v1\/songs\?.*offset=/.test(request.url())) {
      listReads.push(request.url());
    }
  });
  const junk = [LONG_NAME, ...Array.from({ length: 7 }, (_, i) => `notes ${i + 1}.gp`)];
  await pick(page, manyFiles(junk));

  const report = page.getByTestId('upload-report');
  await expect(report).toBeVisible({ timeout: 20_000 });
  await expect(report).toContainText(
    `${fixtures.length} added, 1 already in your library, 8 couldn't be added`,
  );
  await expect(report).toContainText('No drum track found in “No Drums”.');
  expect((await songRows(user)).map((song) => song.title).sort()).toEqual(
    fixtures.map(({ expected }) => expected.title).sort(),
  );
  expect(await userFiles(user)).toHaveLength(fixtures.length);
  await expect(
    page.getByRole('heading', { name: `Your songs (${fixtures.length})` }),
  ).toBeVisible();
  // The list was read again once, at the end, not once a file.
  await expect.poll(() => listReads.length).toBe(1);

  // The same list at every size: five files, then all, none of it wider than the page.
  const files = report.getByRole('listitem');
  await expect(files).toHaveCount(5);
  await expect(files.first()).toContainText("That isn't a Guitar Pro file.");
  await report.getByRole('button', { name: 'Show all 9 files' }).click();
  await expect(files).toHaveCount(9);
  await expect(files.last()).toContainText(
    `Already in your library as “${fixtures[0]!.expected.title}”.`,
  );
  expect(await textSpillingOutOf(report)).toEqual([]);
  expect(faults(await auditScreen(page))).toEqual(NO_FAULTS);
  expect((await controlsWithoutFocusRing(page)).missing).toEqual([]);

  await report.getByRole('button', { name: 'Dismiss' }).click();
  await expect(report).toHaveCount(0);
  await expect(uploadInput(page)).toBeFocused();
});

test('while several go up the songs under them stay put, and Cancel keeps what is in', async ({
  user,
  page,
}) => {
  const held: (() => void)[] = [];
  await page.route('**/storage/v1/object/gp-files/**', async (route) => {
    if (route.request().method() === 'POST') {
      await new Promise<void>((resolve) => held.push(resolve));
    }
    await route.fallback();
  });
  await signIn(page, user, '/library');
  const [first, second, ...rest] = manyFiles([]);
  await pick(page, [first!, { ...second!, name: LONG_NAME }, ...rest]);
  const progress = page.getByTestId('upload-progress');
  const total = fixtures.length + 1;
  const songsTop = async () => {
    const box = await page.getByRole('heading', { name: /^Your songs/ }).boundingBox();
    if (!box) throw new Error('No list of songs');
    return box.y;
  };

  await expect(progress).toContainText(`Uploading 1 of ${total}`);
  await expect.poll(() => held.length).toBe(1);
  held[0]!();
  // The first song opens the list; from then on only it grows.
  await expect(progress).toContainText(`Uploading 2 of ${total}`);
  await expect(progress).toContainText('Untitled_final');
  await expect(page.getByRole('heading', { name: 'Your songs (1)' })).toBeVisible();
  await expect.poll(() => held.length).toBe(2);
  const top = await songsTop();
  expect(await textSpillingOutOf(progress)).toEqual([]);
  expect(faults(await auditScreen(page))).toEqual(NO_FAULTS);
  held[1]!();
  await expect(progress).toContainText(`Uploading 3 of ${total}`);
  await expect(page.getByRole('heading', { name: 'Your songs (2)' })).toBeVisible();
  await expect.poll(() => held.length).toBe(3);
  expect(await songsTop()).toBe(top);

  // Leaving Songs stops nothing, and the way back shows where it is.
  await page.getByRole('link', { name: 'Stats', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Stats' })).toBeVisible();
  await page.getByRole('link', { name: 'Songs', exact: true }).click();
  await expect(progress).toContainText(`Uploading 3 of ${total}`);

  await progress.getByRole('button', { name: 'Cancel' }).click();
  await expect(progress.getByRole('button', { name: 'Stopping…' })).toBeVisible();
  held[2]!();
  const report = page.getByTestId('upload-report');
  await expect(report).toContainText(`2 added, ${total - 2} not uploaded`);
  await expect(report).toBeFocused();
  expect(await songRows(user)).toHaveLength(2);
  // The third had reached Storage: its file is taken back.
  await expect.poll(async () => (await userFiles(user)).length).toBe(2);
  expect(held).toHaveLength(3);
});

test('files picked or dropped while others go up join them, and what Cancel left out stays listed', async ({
  user,
  page,
}) => {
  const held: (() => void)[] = [];
  let holding = true;
  await page.route('**/storage/v1/object/gp-files/**', async (route) => {
    if (holding && route.request().method() === 'POST') {
      await new Promise<void>((resolve) => held.push(resolve));
    }
    await route.fallback();
  });
  await signIn(page, user, '/library');
  const [first, second, third, fourth, fifth] = manyFiles([]);
  const progress = page.getByTestId('upload-progress');
  const report = page.getByTestId('upload-report');
  const announcement = page.getByTestId('upload-announcement');
  /** Drops them where a mouse would, on the zone as it is drawn now. */
  const drop = async (files: { name: string; buffer: Buffer }[]) => {
    const transfer = await page.evaluateHandle(
      (dropped) => {
        const data = new DataTransfer();
        for (const { name, bytes } of dropped)
          data.items.add(new File([new Uint8Array(bytes)], name));
        return data;
      },
      files.map(({ name, buffer }) => ({ name, bytes: [...buffer] })),
    );
    const zone = page.getByTestId('drop-zone');
    await zone.dispatchEvent('drop', { dataTransfer: transfer });
  };

  await pick(page, [first!]);
  await expect.poll(() => held.length).toBe(1);
  await drop([second!]);
  await expect(progress).toContainText('Uploading 1 of 2');
  await expect(announcement).toHaveText('Uploading 2 files.');
  await pick(page, [third!]);
  await expect(progress).toContainText('Uploading 1 of 3');
  expect(faults(await auditScreen(page))).toEqual(NO_FAULTS);

  held[0]!();
  await expect.poll(() => held.length).toBe(2);
  await progress.getByRole('button', { name: 'Cancel' }).click();
  await drop([fourth!, fifth!]);
  await expect(progress).toContainText("3 files won't be uploaded.");
  expect(faults(await auditScreen(page))).toEqual(NO_FAULTS);
  held[1]!();
  await expect(report).toContainText('1 added, 4 not uploaded');
  await expect(report.getByRole('listitem').last()).toContainText('you cancelled first');
  expect(await songRows(user)).toHaveLength(1);

  // Picked after the run has ended, one of them again: the rest stay listed.
  holding = false;
  await pick(page, [second!]);
  await expect(report).toContainText('2 added, 3 not uploaded');
  await expect(report.getByRole('listitem')).toHaveCount(3);
  await report.getByRole('button', { name: 'Try again (3 files)' }).click();
  await expect(report).toContainText('5 added');
  expect(await songRows(user)).toHaveLength(5);
  expect(await userFiles(user)).toHaveLength(5);
});
