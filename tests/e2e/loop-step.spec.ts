/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { expect, signIn, test, type E2eUser } from './auth';
import {
  boxOf,
  playButton,
  scoreBox,
  uploadFixture,
  viewport,
  visibleBottom,
  windowScrollSettled,
} from './playerPage';
import { addLoops, navLink } from './practicePage';

async function prepareLoop(
  page: Page,
  user: E2eUser,
  { cue = 'Play even strokes', source = /^Intro / as string | RegExp } = {},
) {
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  await addLoops(user, [{ name: 'Intro', firstBar: 1, lastBar: 2 }]);
  await navLink(page, 'Free practice').click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  const press = (name: string | RegExp) => page.getByRole('button', { name, exact: true }).click();
  await press('Routines');
  await press('Add song');
  await press(/^Multi Track/);
  await press(source);
  const step = page.getByRole('region', { name: 'Routine draft' }).getByRole('listitem');
  await step.getByText('5 min', { exact: true }).click();
  await step.getByLabel('Instruction (optional)').fill(cue);
  await press('Add current');
  return page.getByRole('region', { name: 'Current step' });
}

test('a parsed loop can still be retried while the sounds are loading @one-size', async ({
  page,
  user,
}) => {
  const current = await prepareLoop(page, user);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/(soundfont|drumkit)\//, async (route) => {
    await held;
    await route.continue();
  });
  const retry = current.getByRole('button', { name: 'Retry' });
  try {
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(page.locator('.at-cursor-bar')).toBeAttached({ timeout: 20_000 });
    await expect(playButton(page)).toBeDisabled();
    await expect(retry).toBeEnabled();
    await retry.click();
  } finally {
    release();
  }
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await expect(retry).toHaveCount(0);
  await expect(current.getByRole('timer')).toHaveText('5:00');
});

test('a short loop window keeps the cue, timer and Next beside Pause', async ({ page, user }) => {
  const current = await prepareLoop(page, user);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await page.setViewportSize({ width: Math.max(844, page.viewportSize()!.width), height: 390 });
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect(current.getByRole('timer')).toHaveText(/4:5[0-7]/, { timeout: 10_000 });
  await expect(current.getByText('Play even strokes')).toBeInViewport({ ratio: 1 });
  await expect(current.getByRole('timer')).toBeInViewport({ ratio: 1 });
  await expect(current.getByRole('button', { name: 'Next' })).toBeInViewport({ ratio: 1 });
  await expect(playButton(page)).toBeInViewport({ ratio: 1 });
  await expect(viewport(page)).toBeInViewport();
});

// The step joins the sticky band a render after Play, so a scroll worked out before that
// left the top of the staff behind it.
test('starting a loop leaves its notation clear of the step in the sticky band', async ({
  page,
  user,
}) => {
  // Long enough to push the score past a phone's tab bar, so Play has to scroll.
  const cue = 'Play even strokes. ' + 'Keep the hi-hat steady through the change. '.repeat(6);
  const current = await prepareLoop(page, user, { cue });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  // Twice: the step leaves the band at a pause and joins it again at the next Play.
  for (let pass = 0; pass < 2; pass++) {
    await playButton(page).click();
    await expect(page.getByTestId('practice-bar').getByText(/^Play even strokes/)).toBeVisible();
    await expect(current.getByRole('timer')).not.toHaveText('5:00', { timeout: 10_000 });
    await windowScrollSettled(page);
    // What is being played stays with the cue, for everyone and not only a screen reader.
    const title = await boxOf(current.getByRole('heading', { name: /Intro/ }), 'the step title');
    expect(title.height).toBeGreaterThan(10);
    expect(title.width).toBeGreaterThan(60);
    const band = await boxOf(page.getByTestId('practice-bar'), 'the sticky band');
    const score = await scoreBox(page);
    expect(score.y).toBeGreaterThanOrEqual(band.y + band.height);
    expect(score.y + score.height).toBeLessThanOrEqual(await visibleBottom(page));
    await playButton(page).click();
    await expect(playButton(page)).toHaveText('Play');
  }
});

for (const source of ['Intro', 'Whole tab'] as const) {
  test(`Play leaves the notation clear of the step in the sticky bar: ${source}`, async ({
    page,
    user,
  }) => {
    const current = await prepareLoop(page, user, {
      source: source === 'Intro' ? /^Intro / : source,
    });
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    const width = page.viewportSize()!.width;
    for (const size of [
      { width, height: 664 },
      { width: Math.max(844, width), height: 390 },
    ]) {
      await page.setViewportSize(size);
      await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
      await playButton(page).click();
      await expect(current.getByRole('timer')).toHaveText(/4:5\d/, { timeout: 10_000 });
      await windowScrollSettled(page);
      const hidden = await page.evaluate(() => {
        const bottom = (id: string) =>
          document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect().bottom ?? 0;
        const score = document.querySelector('.jam-score')!.getBoundingClientRect();
        return (
          Math.max(bottom('practice-bar'), bottom('jam-bar'), bottom('controls-slot')) - score.top
        );
      });
      expect(hidden, `${size.width} x ${size.height}`).toBeLessThanOrEqual(0);
      await playButton(page).click();
      await expect(playButton(page)).toHaveText('Play');
      await current.getByRole('button', { name: 'Repeat' }).click();
    }
  });
}

for (const source of ['Intro', 'Whole tab'] as const) {
  test(`Space keeps focus on the step's control as the step moves: ${source}`, async ({
    page,
    user,
  }) => {
    const current = await prepareLoop(page, user, {
      source: source === 'Intro' ? /^Intro / : source,
    });
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
    for (const name of ['Repeat', 'Next']) {
      const control = current.getByRole('button', { name, exact: true });
      await control.focus();
      await page.keyboard.press('Space');
      await expect(playButton(page)).toHaveText('Pause');
      await expect(control).toBeFocused();
      await page.keyboard.press('Space');
      await expect(playButton(page)).toHaveText('Play');
      await expect(control).toBeFocused();
    }
  });
}

test('a First listen step in a short window keeps its clock on screen with Play', async ({
  page,
  user,
}) => {
  const current = await prepareLoop(page, user, { source: 'First listen' });
  const cue =
    'Hide the chart and listen for two bars. Join simply, hold the groove through the first change, then name what tipped it off before you reveal the part. Score the entry, the change and the ending.';
  await page
    .getByRole('region', { name: 'Routine draft' })
    .getByLabel('Instruction (optional)')
    .first()
    .fill(cue);
  await page.setViewportSize({ width: Math.max(844, page.viewportSize()!.width), height: 390 });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await windowScrollSettled(page);
  for (const state of ['Play', 'Pause']) {
    await expect(playButton(page)).toHaveText(state);
    for (const item of [
      playButton(page),
      page.getByRole('button', { name: 'Reveal', exact: true }),
      current.getByRole('timer'),
      current.getByText(cue),
      current.getByRole('button', { name: 'Next' }),
    ]) {
      await expect(item).toBeInViewport({ ratio: 1, timeout: 2000 });
    }
    await expect(viewport(page)).toBeHidden();
    if (state === 'Play') await playButton(page).click();
  }
  await expect(current.getByRole('timer')).toHaveText(/4:5[0-7]/, { timeout: 10_000 });
});
