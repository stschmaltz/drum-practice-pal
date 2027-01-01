/// <reference lib="dom" />
import { test, expect } from './auth';
import { bpm, openFreePractice, tempoStep, uncountedLine } from './freePracticePage';
import { controls, metronomeButton, muteDrumsButton, playButton } from './playerPage';
import { persistedCacheHolds } from './deviceCache';

const title = 'One riff, three feels';
test('start from an empty library, jump, repeat and change feels at the chosen tempo', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await press(title);
  const step = page.getByRole('region', { name: 'Current step' });
  await expect(step).toContainText('Kick on 1 and 3');
  await expect(bpm(page)).toHaveText('96');
  await expect(playButton(page)).toHaveText('Play');
  await expect(muteDrumsButton(page)).toHaveAttribute('aria-pressed', 'true');
  await tempoStep(page, 'Slower by 5 BPM').click();
  await muteDrumsButton(page).click();
  await expect(muteDrumsButton(page)).toHaveAttribute('aria-pressed', 'false');
  await press('Next');
  await expect(step).toContainText('a of 3');
  await expect(muteDrumsButton(page)).toHaveAttribute('aria-pressed', 'true');
  await press('Play');
  await expect(playButton(page)).toHaveText('Pause');
  await step.getByLabel('Feel').selectOption({ label: 'Return' });
  await expect(step).toContainText('chorus');
  await expect(playButton(page)).toHaveText('Play');
  await press('Repeat');
  await expect(step).toContainText('chorus');
  await expect(bpm(page)).toHaveText('91');
  await press('End');
  await expect(page.getByRole('button', { name: title })).toBeFocused();
});

test('compare the click alone, full silence and the band alone', async ({ page, user }) => {
  await openFreePractice(page, user);
  await page.getByRole('button', { name: title }).click();
  const band = controls(page).getByRole('slider', { name: 'Song volume' });
  await band.fill('0');
  const click = metronomeButton(page);
  if ((await click.getAttribute('aria-pressed')) === 'false') await click.click();
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect(uncountedLine(page)).toHaveText('');
  await click.click();
  await expect(uncountedLine(page)).toContainText('All sound is off');
  await band.fill('70');
  await expect(uncountedLine(page)).toHaveText('');
  await expect(click).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(playButton(page)).toHaveText('Play');
});

test.describe('cached exercise', () => {
  test.use({ serviceWorkers: 'allow' });
  test('starter and ordinary saved copy work offline after reload', async ({
    page,
    context,
    user,
  }) => {
    test.setTimeout(90000);
    await openFreePractice(page, user);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await press(title);
    await press('Save as routine');
    await expect(page.getByText('Routine saved')).toBeVisible();
    await persistedCacheHolds(page, title);
    await context.setOffline(true);
    try {
      await page.reload();
      await press(title);
      await expect(page.getByRole('button', { name: 'Save as routine' })).toBeDisabled();
      await press('End');
      await press('Routines');
      await page
        .getByRole('region', { name: 'Saved routines' })
        .getByRole('button', { name: title })
        .click();
      await expect(page.getByText(/Kick on 1 and 3/)).toBeVisible();
      await press('Play');
      await expect(playButton(page)).toHaveText('Pause');
    } finally {
      await context.setOffline(false);
    }
  });
});
