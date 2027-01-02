/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { expect, signIn, test, type E2eUser } from './auth';
import {
  bpm,
  FREE_PRACTICE_PATH,
  longestSilenceMs,
  openFreePractice,
  pageClock,
  pageOverflow,
  recordSoundReports,
  startClick,
} from './freePracticePage';
import { playButton, settledScoreTop, uploadFixture } from './playerPage';
import { songSessionsOf } from './practicePage';

// A step changed while it is played (Unit 37a). What a save does over a bad connection is
// in stepChanges.test.ts, and the run's own rules are in FreePracticePage.test.tsx.

const admin = createAdminClient();
const current = (page: Page) => page.getByRole('region', { name: 'Current step' });
const heading = (page: Page) => current(page).getByRole('heading');
const timer = (page: Page) => current(page).getByRole('timer');
const nameField = (page: Page) => current(page).getByRole('textbox', { name: 'Name' });
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const choices = (page: Page) => current(page).getByRole('group', { name: 'Swap for' });

interface PlannedStep {
  label: string;
  kind?: string;
  song_id?: string;
  drill?: string;
}

/** A saved routine called Hands: one bar of singles and one of doubles, then accents. */
async function makeHands(user: E2eUser, extra: PlannedStep[] = [], before: PlannedStep[] = []) {
  const id = crypto.randomUUID();
  const made = await admin
    .from('routines')
    .insert({ id, user_id: user.id, name: 'Hands', write_id: crypto.randomUUID() });
  if (made.error) throw made.error;
  const click = { kind: 'click', beats_per_bar: 4, beat_unit: 4, suggested_bpm: 80 };
  const steps = await admin.from('routine_steps').insert(
    [
      ...before.map((step) => ({ cue: '', ...step, kind: step.kind ?? 'tab' })),
      { label: 'Singles and doubles', cue: 'One bar of singles, one of doubles.', ...click },
      { label: 'Accents', cue: 'Accent every fourth stroke.', ...click },
      ...extra.map((step) => ({ cue: 'Listen first.', kind: 'tab', ...step })),
    ].map((step, position) => ({
      ...step,
      id: crypto.randomUUID(),
      user_id: user.id,
      routine_id: id,
      position,
      minutes: 5,
    })),
  );
  if (steps.error) throw steps.error;
  return id;
}

async function startHands(page: Page) {
  await press(page, 'Routines');
  await page
    .getByRole('region', { name: 'Saved routines' })
    .getByRole('button', { name: 'Hands', exact: true })
    .click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
}

async function stepsOf(routine: string) {
  const { data, error } = await admin
    .from('routine_steps')
    .select('label, practice_id')
    .eq('routine_id', routine)
    .order('position');
  if (error) throw error;
  return data;
}

test('turns a step into doubles alone as it plays, and finds it so next time and on another device', async ({
  page,
  browser,
  user,
}) => {
  test.setTimeout(90_000);
  const routine = await makeHands(user);
  await openFreePractice(page, user);
  await startHands(page);
  await startClick(page);
  await expect(timer(page)).toHaveText(/4:5[0-8]/, { timeout: 10_000 });
  await recordSoundReports(page);
  const from = await pageClock(page);
  await press(page, 'Change');
  await nameField(page).fill('');
  // Keys typed in the field are letters there, never the page's Play, tempo or help.
  await nameField(page).pressSequentially('Just doubles');
  await nameField(page).press('ArrowUp');
  await press(page, 'Save to routine');
  await expect(heading(page)).toContainText('Just doubles');
  await expect(page.getByTestId('step-change')).toHaveText('Saved');
  await expect(page.getByRole('button', { name: 'Change', exact: true })).toBeFocused();
  await expect(playButton(page)).toHaveText('Pause');
  await expect(bpm(page)).toHaveText('80');
  await expect(timer(page)).toHaveText(/4:[0-5]\d/);
  await expect(timer(page)).not.toHaveText('5:00');
  await page.waitForTimeout(500);
  expect(await longestSilenceMs(page, from, await pageClock(page))).toBeLessThan(1000);
  expect((await stepsOf(routine)).map((step) => step.label)).toEqual(['Just doubles', 'Accents']);
  await press(page, 'End');

  await startHands(page);
  await expect(heading(page)).toContainText('Just doubles');
  // The place in the routine moved on with the save: a reload still offers it.
  await press(page, 'Next');
  await page.reload();
  await press(page, 'Resume');
  await expect(heading(page)).toContainText('Accents');

  const second = await browser.newContext();
  try {
    const other = await second.newPage();
    await openFreePractice(other, user);
    await startHands(other);
    await expect(heading(other)).toContainText('Just doubles');
  } finally {
    await second.close();
  }
});

// A song and a drill have a screen of their own, so the clicks after one are a page opened in
// the middle of the routine. Their editor once stayed on show, and went on to the next step.
test('a click step after a song or a drill has an editor that closes, saves and is its own @one-size', async ({
  page,
  user,
}) => {
  test.setTimeout(120_000);
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  const song = await admin.from('songs').select('id').eq('user_id', user.id).single();
  if (song.error) throw song.error;
  const editor = current(page).getByRole('group', { name: 'Change this step' });
  for (const first of [
    { label: 'First', kind: 'tab', song_id: song.data.id },
    { label: 'First', kind: 'drill', drill: 'double-stroke-open-roll' },
  ]) {
    const routine = await makeHands(user, [], [first]);
    await page.goto(FREE_PRACTICE_PATH);
    await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
    await startHands(page);
    await expect(heading(page), first.kind).toContainText('First');
    await press(page, 'Next');
    await expect(heading(page)).toContainText('Singles and doubles');
    await press(page, 'Change');
    await press(page, 'Cancel');
    await expect(editor, first.kind).toHaveCount(0);
    await press(page, 'Change');
    await page.goBack();
    await expect(editor, first.kind).toHaveCount(0);
    await expect(heading(page)).toContainText('Singles and doubles');
    await press(page, 'Change');
    await nameField(page).fill('Just doubles');
    await press(page, 'Save to routine');
    await expect(editor, first.kind).toHaveCount(0);
    await expect(page.getByTestId('step-change')).toHaveText('Saved');
    await press(page, 'Next');
    await expect(heading(page)).toContainText('Accents');
    await expect(editor).toHaveCount(0);
    await press(page, 'Change');
    await expect(nameField(page)).toHaveValue('Accents');
    await nameField(page).fill('Loud accents');
    await press(page, 'Save to routine');
    await expect(editor, first.kind).toHaveCount(0);
    await expect
      .poll(async () => (await stepsOf(routine)).map((step) => step.label), {
        message: first.kind,
      })
      .toEqual(['First', 'Just doubles', 'Loud accents']);
    await press(page, 'End');
    const gone = await admin.from('routines').delete().eq('id', routine);
    if (gone.error) throw gone.error;
  }
});

test('a change made offline holds for the run and is saved when asked for again @one-size', async ({
  page,
  context,
  user,
}) => {
  test.setTimeout(90_000);
  const routine = await makeHands(user);
  await openFreePractice(page, user);
  await startHands(page);
  const notice = page.getByTestId('step-change');
  await context.setOffline(true);
  try {
    await press(page, 'Change');
    await nameField(page).fill('Just doubles');
    await press(page, 'Save to routine');
    await expect(heading(page)).toContainText('Just doubles');
    await expect(notice).toContainText('not saved');
    await expect(page.getByRole('button', { name: 'Save again' })).toHaveCount(0);
    await press(page, 'Next');
    await expect(notice).toContainText('“Just doubles” is changed for this run');
  } finally {
    await context.setOffline(false);
  }
  expect((await stepsOf(routine))[0]?.label).toBe('Singles and doubles');
  await press(page, 'Save again');
  await expect.poll(async () => (await stepsOf(routine))[0]?.label).toBe('Just doubles');
  await expect(notice).toHaveText('');
  await press(page, 'Previous');
  await expect(heading(page)).toContainText('Just doubles');
});

test('a change asked for offline is saved by itself after End, once the connection is back @one-size', async ({
  page,
  context,
  user,
}) => {
  const routine = await makeHands(user);
  await openFreePractice(page, user);
  await startHands(page);
  await context.setOffline(true);
  try {
    await press(page, 'Change');
    await nameField(page).fill('Just doubles');
    await press(page, 'Save to routine');
    await expect(page.getByTestId('step-change')).toContainText('not saved');
    await press(page, 'End');
    await press(page, 'Routines');
    await expect(page.getByText(/“Just doubles” in “Hands” isn’t saved yet/)).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
  await expect
    .poll(async () => (await stepsOf(routine))[0]?.label, { timeout: 15_000 })
    .toBe('Just doubles');
  await expect(page.getByText(/isn’t saved yet/)).toHaveCount(0);
});

test('the editor and its choices fit the window, with the clock, Play and Next in reach', async ({
  page,
  user,
}, testInfo) => {
  await makeHands(user);
  await openFreePractice(page, user);
  await startHands(page);
  const change = page.getByRole('button', { name: 'Change', exact: true });
  const next = current(page).getByRole('button', { name: 'Next', exact: true });
  // One row of controls: Change has taken no height from a phone.
  const rowOf = (element: HTMLElement) => Math.round(element.getBoundingClientRect().top);
  const end = page.getByRole('button', { name: 'End', exact: true });
  const windows = [page.viewportSize()!];
  if (testInfo.project.name === 'phone')
    windows.push({ width: 320, height: 568 }, { width: 844, height: 390 });
  for (const [index, size] of windows.entries()) {
    await page.setViewportSize(size);
    expect(await change.evaluate(rowOf), `${size.width}`).toBe(await end.evaluate(rowOf));
    await change.click();
    for (const open of ['fields', 'choices']) {
      if (open === 'choices') await press(page, 'Swap for');
      expect((await pageOverflow(page)).across, `${size.width} ${open}`).toBeLessThanOrEqual(0);
      for (const part of [timer(page), playButton(page), next]) {
        // At each project's own size nothing has to be scrolled. In the smallest it may be.
        if (index > 0) await part.scrollIntoViewIfNeeded();
        await expect(part).toBeInViewport({ ratio: 1 });
        const covered = await part.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return !element.contains(top) && !top?.contains(element);
        });
        expect(covered, `${size.width} ${open}`).toBe(false);
      }
    }
    await choices(page).getByRole('button', { name: 'Cancel' }).click();
    await press(page, 'Cancel');
    await expect(change).toBeFocused();
  }
});

test('new words on a song’s step leave the tab playing, and the change is saved across screens', async ({
  page,
  user,
}) => {
  test.setTimeout(90_000);
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  const song = await admin.from('songs').select('id').eq('user_id', user.id).single();
  if (song.error) throw song.error;
  const routine = await makeHands(user, [{ label: 'Play it through', song_id: song.data.id }]);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/rest/v1/rpc/save_routine*', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(FREE_PRACTICE_PATH);
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await startHands(page);
  await press(page, 'Next');
  // Its save is still travelling when the song's screen opens.
  await press(page, 'Change');
  await nameField(page).fill('Loud accents');
  await press(page, 'Save to routine');
  await press(page, 'Next');
  await expect(heading(page)).toContainText('Play it through');
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await recordSoundReports(page);
  await expect(current(page)).toBeInViewport({ ratio: 1 });
  const readAt = await settledScoreTop(page);
  await press(page, 'Change');
  await expect(current(page).getByRole('group', { name: 'Change this step' })).toBeFocused();
  await expect(nameField(page)).toBeInViewport({ ratio: 1 });
  const from = await pageClock(page);
  await nameField(page).fill('Play the chorus');
  await press(page, 'Save to routine');
  await expect(heading(page)).toContainText('Play the chorus');
  await expect(playButton(page)).toHaveText('Pause');
  // Back where the bars being played are read.
  expect(Math.abs((await settledScoreTop(page)) - readAt)).toBeLessThanOrEqual(24);
  await expect(playButton(page)).toBeInViewport();
  await page.waitForTimeout(500);
  expect(await longestSilenceMs(page, from, await pageClock(page))).toBeLessThan(1000);
  release();
  await expect
    .poll(async () => (await stepsOf(routine)).map((step) => step.label))
    .toEqual(['Singles and doubles', 'Loud accents', 'Play the chorus']);
  await press(page, 'End');
  await expect(bpm(page)).toBeVisible();
  // Short of a session's length: changing a step logged nothing.
  expect(await songSessionsOf(user)).toEqual([]);
});
