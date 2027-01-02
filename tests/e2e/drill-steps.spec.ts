/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { expect, test, type E2eUser } from './auth';
import { drillBpm, drillReady, drillTitle, hearIt, setDrillBpm } from './drillsPage';
import { bpm, openFreePractice, pageOverflow } from './freePracticePage';
import { boxOf, playButton, visibleBottom, windowScrollSettled } from './playerPage';
import { freeSessionCount, freeSessionsOf, navLink, shortSessions } from './practicePage';

// A drill as a routine's step (Unit 37c): its own screen, with the step above it. What a swap
// sets is in stepEdit.test.ts, and the tempo it opens at in DrillStep.test.tsx.

const admin = createAdminClient();
const current = (page: Page) => page.getByRole('region', { name: 'Current step' });
const heading = (page: Page) => current(page).getByRole('heading');
const timer = (page: Page) => current(page).getByRole('timer');
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const ROLL = { key: 'double-stroke-open-roll', name: 'Double stroke open roll' };

const click = { kind: 'click', beats_per_bar: 4, beat_unit: 4, suggested_bpm: 80 };
const roll = { label: ROLL.name, kind: 'drill', drill: ROLL.key };

async function makeWarmUp(user: E2eUser, steps: { label: string; [column: string]: unknown }[]) {
  const id = crypto.randomUUID();
  const made = await admin
    .from('routines')
    .insert({ id, user_id: user.id, name: 'Warm-up', write_id: crypto.randomUUID() });
  if (made.error) throw made.error;
  for (const [position, step] of steps.entries()) {
    const { error } = await admin.from('routine_steps').insert({
      kind: 'click',
      cue: '',
      minutes: 5,
      ...step,
      id: crypto.randomUUID(),
      user_id: user.id,
      routine_id: id,
      position,
    });
    if (error) throw error;
  }
  return id;
}

async function startWarmUp(page: Page) {
  await press(page, 'Routines');
  await page
    .getByRole('region', { name: 'Saved routines' })
    // By its name, or once it has been played by the card's own button.
    .getByRole('button', { name: /^(Warm-up|Play again)$/ })
    .click();
  await expect(playButton(page)).toBeEnabled({ timeout: 30_000 });
}

async function play(page: Page, ms: number) {
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(ms);
}

async function pausedOnRoll(page: Page) {
  await expect(drillTitle(page, ROLL.name)).toBeVisible();
  await drillReady(page);
  await expect(playButton(page)).toHaveText('Play');
  await expect(timer(page)).toHaveText('5:00');
}

test('a step that is only words becomes the double stroke roll while it plays, and is there on another device', async ({
  page,
  browser,
  user,
}) => {
  test.setTimeout(120_000);
  await shortSessions(page, 2);
  const routine = await makeWarmUp(user, [
    { label: 'Singles and doubles', ...click, cue: 'One bar of singles, one of doubles.' },
    { label: 'Accents', ...click },
  ]);
  await openFreePractice(page, user);
  await startWarmUp(page);
  await play(page, 3_000);
  await press(page, 'Change');
  await press(page, 'Swap for');
  const like = page.getByRole('group', { name: 'Drills like this step' });
  // The plain doubles are whole in the window. The roll comes next: a phone with a wider font
  // shows the top of it, which says the list goes on.
  const plain = like.getByRole('button', { name: /^Doubles in sixteenths/ });
  await expect(plain).toBeInViewport({ ratio: 1 });
  const choice = like.getByRole('button', { name: new RegExp(`^${ROLL.name}`) });
  await expect(choice).toBeInViewport();
  await choice.click();
  await expect(playButton(page)).toHaveText('Pause');
  await press(page, 'Save to routine');
  await pausedOnRoll(page);
  await expect(page.getByTestId('step-change')).toHaveText('Saved');
  const steps = await admin
    .from('routine_steps')
    .select('kind, drill, label, practice_id')
    .eq('routine_id', routine)
    .order('position');
  if (steps.error) throw steps.error;
  expect(steps.data[0]).toEqual({
    kind: 'drill',
    drill: ROLL.key,
    label: ROLL.name,
    practice_id: null,
  });
  const names = await admin.from('free_practices').select('name').eq('user_id', user.id);
  expect(names).toMatchObject({ error: null, data: [] });

  // The words' own time was logged as it was, and the drill's under its key at its tempo.
  await freeSessionCount(user).toBe(1);
  await setDrillBpm(page, 66);
  await play(page, 3_000);
  await expect(timer(page)).toHaveText(/4:5[5-8]/);
  await press(page, 'End');
  await freeSessionCount(user).toBe(2);
  const sessions = (await freeSessionsOf(user)).map((row) => [row.drill, row.bpm]);
  expect(sessions).toContainEqual([null, 80]);
  expect(sessions).toContainEqual([ROLL.key, 66]);

  const second = await browser.newContext();
  try {
    const other = await second.newPage();
    await openFreePractice(other, user);
    await startWarmUp(other);
    await pausedOnRoll(other);
    await expect(drillBpm(other)).toHaveText('66');
  } finally {
    await second.close();
  }
});

test('Back, Forward, the link above the title and Back to routine all lead through a drill', async ({
  page,
  user,
}) => {
  test.setTimeout(90_000);
  await makeWarmUp(user, [
    { label: 'Singles', ...click },
    { ...roll, label: 'Even doubles' },
    { label: 'Same again', kind: 'drill', drill: ROLL.key },
    { label: 'Accents', ...click },
  ]);
  await openFreePractice(page, user);
  await startWarmUp(page);
  await press(page, 'Next');
  await pausedOnRoll(page);
  await expect(heading(page)).toContainText('Even doubles');
  // The routine's Previous and Next are the only ones, and its way back the only link up.
  await expect(page.getByRole('navigation', { name: 'Drills in this group' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Drills', exact: true })).toHaveCount(0);
  await press(page, 'Next');
  await pausedOnRoll(page);
  await expect(heading(page)).toContainText('Same again');
  await press(page, 'Next');
  await expect(heading(page)).toContainText('Accents');
  await expect(bpm(page)).toHaveText('80');

  await page.goBack();
  await pausedOnRoll(page);
  await expect(heading(page)).toContainText('Same again');
  await page.getByRole('link', { name: 'Even doubles', exact: true }).click();
  await pausedOnRoll(page);
  await page.goForward();
  await expect(heading(page)).toContainText('Same again');
  await pausedOnRoll(page);
  await navLink(page, 'Stats').click();
  await page.getByRole('button', { name: /^Back to routine/ }).click();
  await pausedOnRoll(page);
  await expect(heading(page)).toContainText('Same again');
  await press(page, 'Change');
  await expect(current(page).getByRole('group', { name: 'Change this step' })).toBeVisible();
  await page.goBack();
  await expect(current(page).getByRole('group', { name: 'Change this step' })).toHaveCount(0);
  await expect(heading(page)).toContainText('Same again');
  await press(page, 'End');
  await expect(current(page)).toHaveCount(0);
  // Walking through played nothing.
  expect(await freeSessionsOf(user)).toEqual([]);
});

test('Play, the BPM, the first bar and Next are in reach on a drill’s step at every size @one-size', async ({
  page,
  user,
}) => {
  test.setTimeout(120_000);
  await makeWarmUp(user, [
    {
      ...roll,
      label: 'Loose doubles',
      cue: 'Start with the fingers open. Close them on the second stroke of each pair.',
    },
    { label: 'Accents', ...click },
  ]);
  await openFreePractice(page, user);
  await startWarmUp(page);
  await pausedOnRoll(page);
  const next = current(page).getByRole('button', { name: 'Next', exact: true });
  const score = page.getByTestId('score-viewport');
  for (const [width, height] of [
    [390, 844],
    [375, 667],
    [844, 390],
    [820, 1180],
    [1440, 900],
  ] as const) {
    const at = `${width} x ${height}`;
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const part of [next, playButton(page), drillBpm(page)])
      await expect(part, at).toBeInViewport({ ratio: 1 });
    expect((await pageOverflow(page)).across, at).toBeLessThanOrEqual(0);
    // Once it plays the step is in the band, and the bar being played is clear of it.
    await play(page, 1_000);
    await windowScrollSettled(page);
    for (const part of [next, playButton(page), drillBpm(page), timer(page)])
      await expect(part, at).toBeInViewport({ ratio: 1 });
    const band = await boxOf(page.getByTestId('drill-bar'), 'the sticky band');
    const box = await boxOf(score, 'the score');
    expect(box.y, at).toBeGreaterThanOrEqual(band.y + band.height);
    expect(box.y + Math.min(box.height, 120), at).toBeLessThanOrEqual(await visibleBottom(page));
    await playButton(page).click();
    await expect(playButton(page)).toHaveText('Play');
  }
});

test('a drill the app no longer has is said so, and is replaced or skipped @one-size', async ({
  page,
  user,
}) => {
  await makeWarmUp(user, [
    { label: 'Old friend', kind: 'drill', drill: 'no-such-drill' },
    { label: 'Accents', ...click },
  ]);
  await openFreePractice(page, user);
  await press(page, 'Routines');
  await expect(page.getByText('1 unavailable')).toBeVisible();
  await page
    .getByRole('region', { name: 'Saved routines' })
    // By its name, or once it has been played by the card's own button.
    .getByRole('button', { name: /^(Warm-up|Play again)$/ })
    .click();
  await expect(heading(page)).toContainText('Old friend');
  await expect(page.getByText(/no longer has this drill/)).toBeVisible();
  await expect(current(page).getByRole('button', { name: 'Retry' })).toHaveCount(0);
  await press(page, 'Skip');
  await expect(heading(page)).toContainText('Accents');
  await press(page, 'Previous');
  await press(page, 'Replace');
  await page.getByRole('searchbox').fill('double stroke');
  await page.getByRole('button', { name: new RegExp(`^${ROLL.name}`) }).click();
  await press(page, 'Save to routine');
  await pausedOnRoll(page);
  await expect(page.getByTestId('step-change')).toHaveText('Saved');
});

test('a plan file with a drill is previewed, saved and exported, and a wrong key saves nothing @one-size', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await press(page, 'Routines');
  const plan = (drillKey: string) => ({
    name: 'plan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        routines: [
          {
            name: 'From a file',
            steps: [{ kind: 'drill', label: 'Doubles', drillKey, suggestedBpm: 72, minutes: 5 }],
          },
        ],
      }),
    ),
  });
  const file = page.getByLabel('Import a plan file');
  await file.setInputFiles(plan('double-stroke-rol'));
  await expect(page.getByRole('alert')).toContainText('Routine 1, step 1');
  await file.setInputFiles(plan(ROLL.key));
  await expect(page.getByText(`Drill · ${ROLL.name} · Suggested 72 BPM if new`)).toBeVisible();
  // Nothing of the drummer's own to match.
  await expect(page.getByRole('region', { name: 'Materials' })).toHaveCount(0);
  await press(page, 'Save selected');
  await expect(page.getByText('1 of 1 saved')).toBeVisible();
  await press(page, 'Done');
  await press(page, 'Export');
  const download = page.waitForEvent('download');
  await press(page, 'Download JSON');
  const stream = await (await download).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  expect(JSON.parse(Buffer.concat(chunks).toString('utf8'))).toMatchObject({
    version: 1,
    routines: [{ steps: [{ kind: 'drill', drillKey: ROLL.key, suggestedBpm: 72 }] }],
  });
  await press(page, 'Cancel');
  await press(page, 'From a file');
  await pausedOnRoll(page);
  await expect(drillBpm(page)).toHaveText('72');
  await expect(hearIt(page)).toBeVisible();
});

test('on a database that takes no drill yet, a draft and a plan file say so, and the draft plays @one-size', async ({
  page,
  user,
}) => {
  await page.route('**/rest/v1/rpc/save_routine*', (route) =>
    route.fulfill({ status: 400, json: { code: '23514', message: 'routine_steps_kind_check' } }),
  );
  await openFreePractice(page, user);
  await press(page, 'Routines');
  await press(page, 'Add drill');
  await page.getByRole('searchbox', { name: 'Find a drill' }).fill('double stroke');
  await page.getByRole('button', { name: new RegExp(`^${ROLL.name}`) }).click();
  await press(page, 'Save');
  await press(page, 'Save routine');
  await expect(page.getByRole('alert')).toContainText('A drill can’t be saved in a routine yet');
  await expect(page.getByText('routine_steps_kind_check')).toHaveCount(0);
  await press(page, 'Start');
  await expect(drillTitle(page, ROLL.name)).toBeVisible();
  await drillReady(page);
  await play(page, 500);
  await press(page, 'End');
  await press(page, 'Routines');
  await page.getByLabel('Import a plan file').setInputFiles({
    name: 'plan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        routines: [
          { name: 'File', steps: [{ kind: 'drill', label: 'Doubles', drillKey: ROLL.key }] },
        ],
      }),
    ),
  });
  await press(page, 'Save selected');
  await expect(page.getByRole('alert')).toContainText('A drill can’t be saved in a routine yet');
  await expect(page.getByRole('button', { name: 'Retry remaining' })).toBeEnabled();
});

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' });

  test('a drill step never opened before plays, and its time is kept and sent once @one-size', async ({
    page,
    context,
    user,
  }) => {
    test.setTimeout(120_000);
    await shortSessions(page, 2);
    await makeWarmUp(user, [{ label: 'Singles', ...click }, roll, { label: 'Accents', ...click }]);
    await openFreePractice(page, user);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.reload();
    await expect(playButton(page)).toBeEnabled({ timeout: 30_000 });
    await startWarmUp(page);
    await context.setOffline(true);
    try {
      await press(page, 'Next');
      await pausedOnRoll(page);
      await setDrillBpm(page, 71);
      await play(page, 3_500);
      await press(page, 'Next');
      await expect(heading(page)).toContainText('Accents');
      // Its last tempo is on the device, sent or not.
      await press(page, 'Previous');
      await pausedOnRoll(page);
      await expect(drillBpm(page)).toHaveText('71');
      expect(await freeSessionsOf(user)).toEqual([]);
    } finally {
      await context.setOffline(false);
    }
    await freeSessionCount(user).toBe(1);
    expect(await freeSessionsOf(user)).toMatchObject([{ drill: ROLL.key, bpm: 71 }]);
  });
});
