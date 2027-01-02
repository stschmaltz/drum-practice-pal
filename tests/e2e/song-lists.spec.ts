/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { expect, signIn, test, type E2eUser } from './auth';
import { auditScreen, controlsWithoutFocusRing, faults, NO_FAULTS } from './designPage';
import { chooseSongAction } from './libraryPage';

// Lists the drummer names (docs/plan.md, After 23): made, used, changed and deleted
// through the screen, at each size, and there on a second device.

const admin = createAdminClient();

/** Rows alone: the Songs page reads no file. */
async function addSongs(user: E2eUser, songs: readonly (readonly [string, string])[]) {
  const rows = songs.map(([title, artist], i) => {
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
  const { error } = await admin.from('songs').insert(rows);
  if (error) throw error;
}

const SONGS = [
  ['Day Tripper', 'The Beatles'],
  ['Twist And Shout', 'The Beatles'],
  ['Breed', 'Nirvana'],
  ['Lithium', 'Nirvana'],
  ['Roxanne', 'The Police'],
  ...Array.from({ length: 30 }, (_, i) => [`Song ${i + 1}`, `Band ${i + 1}`] as const),
] as const;

const titles = (page: Page) => page.getByRole('main').getByRole('list').getByRole('link');
const lists = (page: Page) => page.getByRole('group', { name: 'Lists' });
const listButton = (page: Page, name: string) =>
  lists(page).getByRole('button', { name, exact: true });
/** From the menu of the list on show. */
async function chooseListAction(page: Page, action: 'Edit list' | 'Delete list') {
  await page.getByRole('button', { name: /^More actions for the list/ }).click();
  await page.getByRole('menuitem', { name: action }).click();
}
const save = (page: Page) => page.getByRole('button', { name: 'Save list' });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 2, name });

test('a list is made from a suggestion and ticks, used, changed from a song’s row, and deleted', async ({
  user,
  page,
  browser,
}) => {
  await addSongs(user, SONGS);
  await signIn(page, user, '/');
  await listButton(page, 'New list').click();
  expect(faults(await auditScreen(page))).toEqual(NO_FAULTS);

  await page.getByRole('button', { name: 'Band set' }).click();
  // Save is in the window wherever the long list is scrolled to.
  await page.getByRole('checkbox', { name: 'Roxanne' }).check();
  await expect(save(page)).toBeInViewport({ ratio: 1 });
  await page.getByRole('checkbox', { name: 'The Beatles (all 2)' }).check();
  await expect(page.getByTestId('ticked-count')).toHaveText('3 songs');
  await save(page).click();

  await expect(heading(page, 'Band set (3)')).toBeVisible();
  await expect(titles(page)).toHaveText(['Day Tripper', 'Twist And Shout', 'Roxanne']);
  await expect(listButton(page, 'Band set')).toBeFocused();
  await expect(listButton(page, 'Band set')).toBeInViewport();
  expect(faults(await auditScreen(page))).toEqual(NO_FAULTS);
  expect((await controlsWithoutFocusRing(page)).missing).toEqual([]);

  // A second device has it, and the address opens on it.
  const other = await browser.newContext();
  try {
    const tab = await other.newPage();
    await signIn(tab, user, '/');
    await listButton(tab, 'Band set').click();
    await expect(titles(tab)).toHaveText(['Day Tripper', 'Twist And Shout', 'Roxanne']);
    await tab.reload();
    await expect(heading(tab, 'Band set (3)')).toBeVisible();
  } finally {
    await other.close();
  }

  // Out of it again, from the song's own row.
  await chooseSongAction(page, 'Twist And Shout', 'Lists');
  await page.getByRole('checkbox', { name: 'Band set' }).uncheck();
  // All of it on screen and clear of a phone's tab bar, though its row may be at the window's foot.
  const saveRow = page.getByRole('button', { name: 'Save', exact: true });
  await expect(saveRow).toBeInViewport({ ratio: 1 });
  expect(
    await saveRow.evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x + width / 2, y + height - 2));
    }),
  ).toBe(true);
  await saveRow.click();
  await expect(titles(page)).toHaveText(['Day Tripper', 'Roxanne']);

  // Renamed, and a song added far down the library.
  await chooseListAction(page, 'Edit list');
  await page.getByLabel('Name').fill('Wedding set');
  await page.getByLabel('Find songs to tick').fill('song 30');
  await page.getByRole('checkbox', { name: 'Song 30' }).check();
  await save(page).click();
  await expect(heading(page, 'Wedding set (3)')).toBeVisible();

  await chooseListAction(page, 'Delete list');
  await expect(page.getByText('Its 3 songs stay in your library.')).toBeVisible();
  await page
    .getByRole('group', { name: 'Delete the list Wedding set' })
    .getByRole('button', { name: 'Delete list' })
    .click();
  await expect(heading(page, `Your songs (${SONGS.length})`)).toBeVisible();
  await expect(lists(page).getByRole('button')).toHaveText(['New list']);
  const { data, error } = await admin.from('song_lists').select('id').eq('user_id', user.id);
  if (error) throw error;
  expect(data).toEqual([]);
});

test('fifteen lists and the longest name fit the page, down to a 320 px phone', async ({
  user,
  page,
}, info) => {
  await addSongs(user, SONGS.slice(0, 5));
  const long = 'W'.repeat(60);
  const made = await admin.from('song_lists').insert(
    [long, ...Array.from({ length: 14 }, (_, i) => `List ${i + 1}`)].map((name) => ({
      name,
      user_id: user.id,
    })),
  );
  if (made.error) throw made.error;
  await signIn(page, user, '/');
  if (info.project.name === 'phone') await page.setViewportSize({ width: 320, height: 640 });
  await listButton(page, long).click();
  await expect(heading(page, long)).toBeVisible();
  expect(faults(await auditScreen(page))).toEqual(NO_FAULTS);
  await chooseListAction(page, 'Edit list');
  expect(faults(await auditScreen(page))).toEqual(NO_FAULTS);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(listButton(page, long)).toBeFocused();
});

test('the songs still show when the lists can’t be read, as on a server without their tables @one-size', async ({
  user,
  page,
}) => {
  await addSongs(user, SONGS.slice(0, 5));
  await page.route('**/rest/v1/song_list*', (route) =>
    route.fulfill({ status: 404, json: { code: 'PGRST205', message: 'no such table' } }),
  );
  await signIn(page, user, '/');
  await expect(titles(page)).toHaveCount(5);
  await expect(page.getByText(/Couldn't load your lists/)).toBeVisible();
});

test('with Lists in it, the last song’s whole menu is clear of a phone’s tab bar', async ({
  user,
  page,
}) => {
  await addSongs(user, SONGS);
  const made = await admin.from('song_lists').insert({ name: 'Funk', user_id: user.id });
  if (made.error) throw made.error;
  await signIn(page, user, '/');
  await expect(listButton(page, 'Funk')).toBeVisible();
  const last = page.getByRole('main').getByRole('listitem').last();
  await last.getByRole('button', { name: /^More/ }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Edit', 'Lists', 'Delete']);
  // What a finger would land on, over each item's whole height.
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
    .toEqual([true, true, true]);
});
