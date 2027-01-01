import type { Page } from '@playwright/test';
import { expect, signIn, test, type E2eUser } from './auth';
import { playButton, uploadFixture, viewport } from './playerPage';
import { addLoops, navLink } from './practicePage';

async function prepareLoop(page: Page, user: E2eUser) {
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  await addLoops(user, [{ name: 'Intro', firstBar: 1, lastBar: 2 }]);
  await navLink(page, 'Free practice').click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  const press = (name: string | RegExp) => page.getByRole('button', { name, exact: true }).click();
  await press('Routines');
  await press('Add song');
  await press(/^Multi Track/);
  await press(/^Intro /);
  const step = page.getByRole('region', { name: 'Routine draft' }).getByRole('listitem');
  await step.getByText('5 min', { exact: true }).click();
  await step.getByLabel('Instruction (optional)').fill('Play even strokes');
  await press('Add current');
  return page.getByRole('region', { name: 'Current step' });
}

test('a parsed loop can still be retried while the sounds are loading', async ({ page, user }) => {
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
