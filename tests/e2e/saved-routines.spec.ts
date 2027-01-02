/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { createE2eUser, deleteE2eUser, expect, signIn, test } from './auth';
import { persistedCacheHolds } from './deviceCache';
import { FREE_PRACTICE_PATH, openFreePractice } from './freePracticePage';
import { playButton, uploadFixture } from './playerPage';
import {
  addLoops,
  freeSessionCount,
  freeSessionsOf,
  loopsOf,
  navLink,
  sessionsOf,
  shortSessions,
  songSessionsOf,
} from './practicePage';

const admin = createAdminClient();
const draft = (page: Page) => page.getByRole('region', { name: 'Routine draft' });
const saved = (page: Page) => page.getByRole('region', { name: 'Saved routines' });
const current = (page: Page) => page.getByRole('region', { name: 'Current step' });
const nameField = (page: Page) => page.getByRole('textbox', { name: 'Routine name' });
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const savedButton = (page: Page, name: string) =>
  saved(page).getByRole('button', { name, exact: true });
async function chooseAction(page: Page, action: 'Edit' | 'Duplicate' | 'Delete') {
  await saved(page)
    .getByRole('button', { name: /^More actions for / })
    .last()
    .click();
  await saved(page).getByRole('menuitem', { name: action, exact: true }).click();
}

const cues = (page: Page) => draft(page).getByLabel('Instruction (optional)');

async function saveAs(page: Page, name: string) {
  await expect(nameField(page)).toHaveValue(/\S/);
  await nameField(page).fill(name);
  await press(page, 'Save routine');
  await expect(savedButton(page, name)).toBeVisible();
  await expect(
    saved(page)
      .locator('[data-plan]')
      .filter({ has: page.getByRole('button', { name, exact: true }) }),
  ).toBeFocused();
}

async function savePair(page: Page, name: string) {
  await press(page, 'Routines');
  await press(page, 'Add current');
  await draft(page).getByText('5 min', { exact: true }).click();
  await cues(page).fill('Play even doubles');
  await draft(page).getByRole('button', { name: 'Duplicate', exact: true }).click();
  await cues(page).last().fill('Accent every fourth stroke');
  await press(page, 'Save');
  await saveAs(page, name);
}

async function pausedAt(page: Page, cue: string) {
  await expect(current(page).getByText(cue, { exact: true })).toBeVisible();
  await expect(current(page).getByRole('timer')).toHaveText('5:00');
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await expect(playButton(page)).toHaveText('Play');
}

test('same-name routines show the differing step in the list and delete confirmation', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await savePair(page, 'Daily warm-up');
  await expect(saved(page)).not.toContainText('Accent every fourth stroke');
  await chooseAction(page, 'Duplicate');
  await nameField(page).fill('Daily warm-up');
  await cues(page).last().fill('Keep the left hand quiet');
  await press(page, 'Save routine');
  const names = savedButton(page, 'Daily warm-up');
  await expect(names).toHaveCount(2);
  await expect(names.first()).toHaveAccessibleDescription(/Step 2.*Accent every fourth stroke/);
  await expect(names.last()).toHaveAccessibleDescription(/Step 2.*Keep the left hand quiet/);
  await expect(saved(page).getByText(/Keep the left hand quiet/)).toBeVisible();
  await chooseAction(page, 'Delete');
  await expect(saved(page).getByRole('group', { name: 'Confirm deletion' })).toContainText(
    'Keep the left hand quiet',
  );
  await press(page, 'Delete routine');
  await expect(names).toHaveCount(1);
  await expect(saved(page)).not.toContainText('Accent every fourth stroke');
  await names.click();
  await press(page, 'Next');
  await pausedAt(page, 'Accent every fourth stroke');
});

test('before the migration the draft still plays and saves practice, then refresh enables plans @one-size', async ({
  page,
  user,
}) => {
  const endpoint = '**/rest/v1/routines?*';
  await page.route(endpoint, (route) =>
    route.fulfill({ status: 404, json: { code: 'PGRST205', message: 'Missing table' } }),
  );
  await shortSessions(page, 2);
  await openFreePractice(page, user);
  await press(page, 'Routines');
  await press(page, 'Add current');
  await expect(draft(page)).toContainText('Routine saving is unavailable');
  await expect(draft(page).getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await draft(page).getByText('5 min', { exact: true }).click();
  await press(page, 'Start');
  await press(page, 'Play');
  await expect(current(page).getByRole('timer')).toHaveText(/4:5[0-6]/, { timeout: 10000 });
  await press(page, 'End');
  await freeSessionCount(user).toBe(1);
  await page.unroute(endpoint);
  await page.reload();
  await savePair(page, 'Available now');
  expect(await freeSessionsOf(user)).toHaveLength(1);
});

test('the saved order follows the account, but the playing position stays on this device @one-size', async ({
  page,
  browser,
  user,
}) => {
  test.setTimeout(90_000);
  await openFreePractice(page, user);
  await savePair(page, 'Morning pairs');
  await expect(saved(page)).toContainText('2 steps');
  await expect(saved(page)).toContainText('10 min');
  await savedButton(page, 'Morning pairs').click();
  await pausedAt(page, 'Play even doubles');
  await press(page, 'Next');
  await pausedAt(page, 'Accent every fourth stroke');
  await press(page, 'Play');
  await expect(current(page).getByRole('timer')).toHaveText(/4:5[0-8]/, { timeout: 10_000 });
  await press(page, 'Pause');
  await page.reload();
  await press(page, 'Resume');
  await pausedAt(page, 'Accent every fourth stroke');

  const second = await browser.newContext();
  try {
    const other = await second.newPage();
    await openFreePractice(other, user);
    await press(other, 'Routines');
    await expect(savedButton(other, 'Morning pairs')).toBeVisible();
    await press(other, 'Close');
    await expect(other.getByRole('button', { name: 'Resume' })).toHaveCount(0);
    await press(other, 'Routines');
    await savedButton(other, 'Morning pairs').click();
    await pausedAt(other, 'Play even doubles');
    await press(other, 'Next');
    await pausedAt(other, 'Accent every fourth stroke');
    await press(other, 'End');
    await press(other, 'Routines');
    await chooseAction(other, 'Edit');
    await draft(other).getByRole('button', { name: 'Move up' }).last().click();
    await saveAs(other, 'Accents first');
  } finally {
    await second.close();
  }

  await page.reload();
  await expect(page.getByText(/This routine changed/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0);
  await press(page, 'Routines');
  await savedButton(page, 'Accents first').click();
  await pausedAt(page, 'Accent every fourth stroke');
  await expect(current(page).getByRole('heading')).toHaveText(/^1\/2/);
  await press(page, 'Next');
  await pausedAt(page, 'Play even doubles');
  await page.reload();
  await press(page, 'Start over');
  await pausedAt(page, 'Accent every fourth stroke');
  await press(page, 'End');
  await page.reload();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0);
  expect(await freeSessionsOf(user)).toEqual([]);
});

test('a stale edit keeps the draft and can be saved as a separate routine @one-size', async ({
  page,
  browser,
  user,
}) => {
  test.setTimeout(90_000);
  await openFreePractice(page, user);
  await savePair(page, 'Common starting point');
  await chooseAction(page, 'Edit');
  await cues(page).first().fill('Local cue');

  const second = await browser.newContext();
  try {
    const other = await second.newPage();
    await openFreePractice(other, user);
    await press(other, 'Routines');
    await chooseAction(other, 'Edit');
    await cues(other).first().fill('Remote cue');
    await saveAs(other, 'Remote version');
  } finally {
    await second.close();
  }
  await press(page, 'Save routine');
  await expect(page.getByRole('button', { name: 'Reload routine' })).toBeVisible();
  await expect(cues(page).first()).toHaveValue('Local cue');
  await press(page, 'Save a copy');
  await saveAs(page, 'Local version');
  await page.reload();
  await press(page, 'Routines');
  await savedButton(page, 'Remote version').click();
  await pausedAt(page, 'Remote cue');
  await press(page, 'End');
  await press(page, 'Routines');
  await savedButton(page, 'Local version').click();
  await pausedAt(page, 'Local cue');
  await press(page, 'End');
  expect(await freeSessionsOf(user)).toEqual([]);
});

test('a deleted loop remains an unplayable slot, and deleting the plan keeps music and practice', async ({
  page,
  user,
}) => {
  test.setTimeout(90_000);
  await shortSessions(page, 2);
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  await addLoops(user, [
    { name: 'Intro', firstBar: 1, lastBar: 2 },
    { name: 'Bridge', firstBar: 5, lastBar: 6 },
  ]);
  await navLink(page, 'Free practice').click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await press(page, 'Routines');
  await press(page, 'Add song');
  await page
    .getByRole('region', { name: 'Choose a song' })
    .getByRole('button', { name: /^Multi Track/ })
    .click();
  await page
    .getByRole('region', { name: 'Choose a source' })
    .getByRole('button', { name: /^Intro / })
    .click();
  await cues(page).fill('Keep the pickup');
  await press(page, 'Add current');
  await draft(page).getByText('5 min', { exact: true }).last().click();
  await cues(page).last().fill('Finish on the click');
  await press(page, 'Save');
  await saveAs(page, 'Transitions');
  await expect(saved(page)).toContainText(/untimed/i);
  await savedButton(page, 'Transitions').click();
  await expect(current(page)).toContainText('Keep the pickup');
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await navLink(page, 'Songs').click();
  const { error } = await admin
    .from('loops')
    .delete()
    .eq('user_id', user.id)
    .eq('name', 'Intro')
    .select('id')
    .single();
  if (error) throw error;
  await page.goto(FREE_PRACTICE_PATH);
  await press(page, 'Resume');
  await expect(current(page)).toContainText('Intro');
  await expect(current(page)).toContainText('Keep the pickup');
  await expect(current(page).getByRole('button', { name: 'Replace' })).toBeEnabled();
  await expect(
    page.getByRole('button', { name: 'Play', exact: true, disabled: false }),
  ).toHaveCount(0);
  await press(page, 'Skip');
  await pausedAt(page, 'Finish on the click');
  expect(await sessionsOf(user)).toEqual([]);
  expect(await freeSessionsOf(user)).toEqual([]);
  expect(await songSessionsOf(user)).toEqual([]);

  await press(page, 'Play');
  await expect(current(page).getByRole('timer')).toHaveText(/4:5[0-6]/, { timeout: 10_000 });
  await press(page, 'End');
  await freeSessionCount(user).toBe(1);
  const played = await freeSessionsOf(user);
  const loops = await loopsOf(user);
  expect(loops.map((row) => row.name)).toEqual(['Bridge']);
  await press(page, 'Routines');
  await chooseAction(page, 'Delete');
  await expect(saved(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(saved(page)).toContainText('Transitions');
  await press(page, 'Delete routine');
  await expect(savedButton(page, 'Transitions')).toHaveCount(0);
  await page.reload();
  await press(page, 'Routines');
  await expect(savedButton(page, 'Transitions')).toHaveCount(0);
  const result = await admin.from('routines').select('id').eq('user_id', user.id);
  if (result.error) throw result.error;
  expect(result.data).toEqual([]);
  expect(await freeSessionsOf(user)).toEqual(played);
  expect(await loopsOf(user)).toEqual(loops);
});

test('the same browser never offers another account’s plans or restores a signed-out position @one-size', async ({
  page,
  user,
}) => {
  test.setTimeout(90_000);
  const signOut = async () => {
    await navLink(page, 'Settings').click();
    await page.getByRole('main').getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.waitForURL(/\/login/);
  };

  await openFreePractice(page, user);
  await savePair(page, 'First account');
  await savedButton(page, 'First account').click();
  await press(page, 'Next');
  await pausedAt(page, 'Accent every fourth stroke');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  await signOut();

  const second = await createE2eUser('routine-switch');
  try {
    await openFreePractice(page, second);
    await savePair(page, 'Second account');
    await expect(saved(page)).not.toContainText('First account');
    await press(page, 'Close');
    await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0);
    await signOut();

    await openFreePractice(page, user);
    await press(page, 'Routines');
    await expect(savedButton(page, 'First account')).toBeVisible();
    await expect(saved(page)).not.toContainText('Second account');
    await press(page, 'Close');
    await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0);
  } finally {
    await deleteE2eUser(second);
  }
});

test.describe('cached routine', () => {
  test.use({ serviceWorkers: 'allow' });
  test('offline restart restores a paused step and permits playback without permitting remote edits @one-size', async ({
    page,
    context,
    user,
  }) => {
    test.setTimeout(90_000);
    await openFreePractice(page, user);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
      .toBe(true);
    await savePair(page, 'Cached warm-up');
    await persistedCacheHolds(page, 'Cached warm-up');
    await savedButton(page, 'Cached warm-up').click();
    await press(page, 'Next');
    await pausedAt(page, 'Accent every fourth stroke');
    await context.setOffline(true);
    try {
      await page.reload();
      await expect(page.getByTestId('app-banner')).toContainText("You're offline");
      await press(page, 'Resume');
      await pausedAt(page, 'Accent every fourth stroke');
      await press(page, 'Play');
      await expect(current(page).getByRole('timer')).toHaveText(/4:5[0-9]/, { timeout: 10_000 });
      await press(page, 'End');
      await press(page, 'Routines');
      await expect(savedButton(page, 'Cached warm-up')).toBeEnabled();
      await savedButton(page, 'More actions for Cached warm-up').click();
      await expect(saved(page).getByRole('menuitem', { name: 'Edit' })).toBeDisabled();
      await expect(saved(page).getByRole('menuitem', { name: 'Delete' })).toBeDisabled();
    } finally {
      await context.setOffline(false);
    }
    await expect(saved(page).getByRole('menuitem', { name: 'Edit' })).toBeEnabled();
    expect(await freeSessionsOf(user)).toEqual([]);
  });
});

test('a lost save response reuses the same identities, while Duplicate creates a separate plan @one-size', async ({
  page,
  user,
}) => {
  test.setTimeout(90_000);
  await openFreePractice(page, user);
  await press(page, 'Routines');
  await press(page, 'Add current');
  await draft(page).getByText('5 min', { exact: true }).click();
  await cues(page).fill('Keep my original');
  await press(page, 'Save');
  await nameField(page).fill('Only once');

  const writes: unknown[] = [];
  await page.route('**/rest/v1/rpc/save_routine*', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    writes.push(route.request().postDataJSON());
    if (writes.length > 1) return route.continue();
    // Let the database commit the write, then drop its acknowledgement.
    const committed = await route.fetch();
    expect(committed.ok()).toBe(true);
    await route.abort('failed');
  });
  await press(page, 'Save routine');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(cues(page)).toHaveValue('Keep my original');
  // Close leaves this draft alive. A retry after reopening still belongs to the same write.
  await press(page, 'Close');
  await press(page, 'Routines');
  await expect(nameField(page)).toHaveValue('Only once');
  await press(page, 'Save routine');
  await expect(nameField(page)).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
  await expect(savedButton(page, 'Only once')).toHaveCount(1);

  await chooseAction(page, 'Duplicate');
  await expect(cues(page)).toHaveValue('Keep my original');
  await cues(page).fill('A separate copy');
  await saveAs(page, 'A second plan');
  await page.reload();
  await press(page, 'Routines');
  await savedButton(page, 'Only once').click();
  await pausedAt(page, 'Keep my original');
  await press(page, 'End');
  await press(page, 'Routines');
  await savedButton(page, 'A second plan').click();
  await pausedAt(page, 'A separate copy');
  const { data, error } = await admin
    .from('routines')
    .select('name,revision')
    .eq('user_id', user.id)
    .order('name');
  if (error) throw error;
  expect(data).toEqual([
    { name: 'A second plan', revision: 1 },
    { name: 'Only once', revision: 1 },
  ]);
});

test('trying a mixed draft keeps the edited plan and write identity through End @one-size', async ({
  page,
  user,
}) => {
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  await navLink(page, 'Free practice').click();
  await press(page, 'Routines');
  await press(page, 'Add song');
  await page
    .getByRole('region', { name: 'Choose a song' })
    .getByRole('button', { name: /^Multi Track/ })
    .click();
  await press(page, 'Whole tab');
  await press(page, 'Save');
  await saveAs(page, 'Whole band');
  await chooseAction(page, 'Edit');
  await nameField(page).fill('Edited band');
  await cues(page).fill('Listen for the pickup');
  const writes: unknown[] = [];
  await page.route('**/rest/v1/rpc/save_routine*', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    writes.push(route.request().postDataJSON());
    if (writes.length > 1) return route.continue();
    expect((await route.fetch()).ok()).toBe(true);
    await route.abort('failed');
  });
  await press(page, 'Save routine');
  await expect(page.getByRole('alert')).toBeVisible();
  await press(page, 'Start');
  await expect(current(page)).toContainText('Listen for the pickup');
  await press(page, 'End');
  await press(page, 'Routines');
  await expect(cues(page)).toHaveValue('Listen for the pickup');
  await expect(nameField(page)).toHaveValue('Edited band');
  // Even a committed write with a lost acknowledgement must not replace the local draft.
  await savedButton(page, 'Edited band').click();
  await expect(current(page)).toContainText('Listen for the pickup');
  await press(page, 'End');
  await press(page, 'Routines');
  await expect(cues(page)).toHaveValue('Listen for the pickup');
  await expect(nameField(page)).toHaveValue('Edited band');
  await press(page, 'Save routine');
  await expect(nameField(page)).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
  await expect(savedButton(page, 'Edited band')).toHaveCount(1);
});

test('skipping a missing step closes its replacement picker before the next missing step @one-size', async ({
  page,
  user,
}) => {
  const plan = crypto.randomUUID();
  const { error } = await admin.from('routines').insert({
    id: plan,
    user_id: user.id,
    name: 'Lost targets',
    write_id: crypto.randomUUID(),
  });
  if (error) throw error;
  const steps = await admin.from('routine_steps').insert(
    ['Intro', 'Solo'].map((label, position) => ({
      id: crypto.randomUUID(),
      user_id: user.id,
      routine_id: plan,
      position,
      kind: 'loop',
      label,
    })),
  );
  if (steps.error) throw steps.error;
  await openFreePractice(page, user);
  await press(page, 'Routines');
  await savedButton(page, 'Lost targets').click();
  await expect(current(page)).toContainText('Intro');
  await press(page, 'Replace');
  await expect(current(page).getByRole('region', { name: 'Choose a song' })).toBeVisible();
  await press(page, 'Skip');
  await expect(current(page)).toContainText('Solo');
  await expect(current(page).getByRole('button', { name: 'Replace' })).toBeVisible();
  await expect(current(page).getByRole('region', { name: 'Choose a song' })).toHaveCount(0);
});

test('a failed first resume check offers Try again without cached plans @one-size', async ({
  page,
  user,
}) => {
  await signIn(page, user);
  await page.evaluate(
    (owner) =>
      localStorage.setItem(
        'practicepal.routine.position',
        JSON.stringify({ owner, routineId: 'saved', revision: 1, stepId: 'first' }),
      ),
    user.id,
  );
  let failed = true;
  await page.route('**/rest/v1/routines?*', (route) =>
    failed
      ? route.fulfill({ status: 403, json: { code: '42501', message: 'Denied' } })
      : route.fulfill({
          json: [
            {
              id: 'saved',
              revision: 1,
              name: 'Daily',
              routine_steps: [
                {
                  id: 'first',
                  label: 'Doubles',
                  kind: 'click',
                  position: 0,
                  minutes: 5,
                  cue: 'Even hands',
                  practice_id: null,
                  groove_key: null,
                  beats_per_bar: 4,
                  beat_unit: 4,
                  suggested_bpm: null,
                  captured_bpm: null,
                },
              ],
            },
          ],
        }),
  );
  await navLink(page, 'Free practice').click();
  await expect(page.getByRole('alert')).toContainText('check the saved routine', {
    timeout: 10000,
  });
  failed = false;
  await press(page, 'Try again');
  await press(page, 'Resume');
  await pausedAt(page, 'Even hands');
});

for (const kind of ['save', 'delete'] as const) {
  test(`a late routine ${kind} failure survives navigation until dismissed @one-size`, async ({
    page,
    user,
  }) => {
    await openFreePractice(page, user);
    await savePair(page, 'Morning');
    await chooseAction(page, kind === 'save' ? 'Edit' : 'Delete');
    if (kind === 'save') await nameField(page).fill('Afternoon');
    const method = kind === 'save' ? 'POST' : 'DELETE';
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      kind === 'save' ? '**/rest/v1/rpc/save_routine*' : '**/rest/v1/routines?*',
      async (route) => {
        if (route.request().method() !== method) return route.continue();
        await pending;
        await route.fulfill({ status: 403, json: { code: '42501', message: 'Denied' } });
      },
    );
    const sent = page.waitForRequest(
      (req) => req.method() === method && req.url().includes('routine'),
    );
    try {
      await press(page, kind === 'save' ? 'Save routine' : 'Delete routine');
      await sent;
      await navLink(page, 'Songs').click();
      await expect(draft(page)).toHaveCount(0);
    } finally {
      release();
    }
    await navLink(page, 'Free practice').click();
    await press(page, 'Routines');
    await expect(page.getByRole('alert')).toContainText(kind === 'save' ? 'Afternoon' : 'Morning');
    await press(page, 'Dismiss');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await navLink(page, 'Songs').click();
    await navLink(page, 'Free practice').click();
    await press(page, 'Routines');
    await expect(savedButton(page, 'Morning')).toBeEnabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}

test('a saved click session leaves the draft intact until explicitly discarded', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await savePair(page, 'Daily practice');
  await expect(draft(page)).toHaveCount(0);
  await savedButton(page, 'Steps in Daily practice').click();
  const outline = saved(page).getByRole('list', { name: 'Steps in Daily practice' });
  await expect(outline.getByRole('listitem')).toHaveCount(2);
  await expect(outline).toContainText('Accent every fourth stroke');
  await press(page, 'New routine');
  await expect(draft(page)).toBeFocused();
  await press(page, 'Add current');
  await cues(page).fill('Keep this idea');
  await outline
    .getByRole('button', {
      name: 'Start at step 2 · Just practising · Daily practice',
      exact: true,
    })
    .click();
  await pausedAt(page, 'Accent every fourth stroke');
  await press(page, 'Previous');
  await pausedAt(page, 'Play even doubles');
  await press(page, 'End');
  await press(page, 'Routines');
  await expect(cues(page)).toHaveValue('Keep this idea');
  await press(page, 'Discard draft');
  await expect(draft(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
  await press(page, 'Cancel');
  await expect(cues(page)).toHaveValue('Keep this idea');
  await press(page, 'Discard draft');
  await press(page, 'Discard changes');
  await expect(draft(page)).toHaveCount(0);
  await expect(savedButton(page, 'Daily practice')).toBeEnabled();
  expect(await freeSessionsOf(user)).toEqual([]);
});

test('a stalled online refresh still lets the drummer resume a cached step @one-size', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  const name = 'Cached accents';
  await savePair(page, name);
  await savedButton(page, name).click();
  await press(page, 'Next');
  await pausedAt(page, 'Accent every fourth stroke');
  await navLink(page, 'Songs').click();

  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/rest/v1/routines?*', async (route) => {
    await pending;
    await route.continue();
  });
  try {
    await page.getByRole('link', { name: /Start a session/ }).click();
    await expect(page.getByText(/Using routines saved on this device/).first()).toBeVisible({
      timeout: 10000,
    });
    await expect(savedButton(page, name)).toBeEnabled();
    await press(page, 'Resume');
    await pausedAt(page, 'Accent every fourth stroke');
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
  }
  await pausedAt(page, 'Accent every fourth stroke');
  expect(await freeSessionsOf(user)).toEqual([]);
});

test('a cached plan still resumes and starts when its refresh fails @one-size', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await savePair(page, 'Morning');
  await savedButton(page, 'Morning').click();
  await press(page, 'Next');
  await pausedAt(page, 'Accent every fourth stroke');
  await persistedCacheHolds(page, 'Accent every fourth stroke');
  let failed = 0;
  await page.route('**/rest/v1/routines?*', async (route) => {
    failed += 1;
    await route.abort('connectionfailed');
  });
  await page.reload();
  await press(page, 'Resume');
  await pausedAt(page, 'Accent every fourth stroke');
  expect(failed).toBeGreaterThan(0);
  await press(page, 'End');
  await press(page, 'Routines');
  await savedButton(page, 'Morning').click();
  await pausedAt(page, 'Play even doubles');
  expect(await freeSessionsOf(user)).toEqual([]);
});

test('saving a draft whose practice was deleted elsewhere says to remove that step @one-size', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  const made = await admin
    .from('free_practices')
    .insert({ id: crypto.randomUUID(), user_id: user.id, name: 'Doubles' });
  if (made.error) throw made.error;
  await page.reload();
  await page.getByRole('button', { name: 'Doubles', exact: true }).click();
  await savePair(page, 'Hands');
  await chooseAction(page, 'Edit');
  await cues(page).first().fill('Softer');
  const gone = await admin.from('free_practices').delete().eq('user_id', user.id).select('id');
  if (gone.error) throw gone.error;
  expect(gone.data).toHaveLength(1);
  await press(page, 'Save routine');
  await expect(page.getByRole('alert')).toContainText('was deleted or changed');
  await expect(cues(page).first()).toHaveValue('Softer');
});

test('a save whose answer was lost is retried unchanged after its practice is renamed @one-size', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  const made = await admin
    .from('free_practices')
    .insert({ id: crypto.randomUUID(), user_id: user.id, name: 'Doubles' });
  if (made.error) throw made.error;
  await page.reload();
  await page.getByRole('button', { name: 'Doubles', exact: true }).click();
  await savePair(page, 'Hands');
  await chooseAction(page, 'Edit');
  await cues(page).first().fill('Softer');
  const writes: unknown[] = [];
  await page.route('**/rest/v1/rpc/save_routine*', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    writes.push(route.request().postDataJSON());
    if (writes.length > 1) return route.continue();
    expect((await route.fetch()).ok()).toBe(true);
    await route.abort('failed');
  });
  await press(page, 'Save routine');
  await expect(page.getByRole('alert')).toContainText('Couldn’t confirm the save');
  await press(page, 'Close');
  const working = page.getByRole('group', { name: 'Working on' });
  await working.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const field = working.getByRole('textbox');
  await field.fill('Double strokes');
  await field.press('Enter');
  await expect(working.getByRole('button', { name: 'Double strokes', exact: true })).toBeVisible();
  await press(page, 'Routines');
  await press(page, 'Save routine');
  await expect(nameField(page)).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
});
