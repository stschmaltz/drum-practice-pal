/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { test, expect } from './auth';
import { bpm, openFreePractice, tempoStep, uncountedLine } from './freePracticePage';
import { controls, metronomeButton, muteDrumsButton, playButton } from './playerPage';
import { persistedCacheHolds } from './deviceCache';

const title = 'One riff, three feels';

/** From the metronome: the exercise sits with the routines. */
async function startRiff(page: Page) {
  await page.getByRole('button', { name: 'Routines', exact: true }).click();
  await page.getByRole('button', { name: 'Try it: ' + title, exact: true }).click();
}

test('start from an empty library, jump, repeat and change feels at the chosen tempo', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await startRiff(page);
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
  await expect(page.getByRole('button', { name: 'Routines', exact: true })).toBeFocused();
});

test('arrow keys keep choosing feels until focus moves to the step heading @one-size', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await startRiff(page);
  const step = page.getByRole('region', { name: 'Current step' });
  const picker = step.getByLabel('Feel');
  await picker.focus();
  await page.keyboard.press('ArrowDown');
  await expect(picker).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(picker).toHaveValue('2');
  await expect(bpm(page)).toHaveText('96');
  await step.getByRole('button', { name: 'Previous' }).click();
  await expect(step.getByRole('heading')).toBeFocused();
  await step.getByRole('button', { name: 'Next' }).click();
  await expect(step.getByRole('heading')).toBeFocused();
});

test('a cold start opens the chosen feel paused once the backing is available @one-size', async ({
  page,
  user,
}) => {
  let release!: () => void;
  const check = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/rest/v1/free_sessions?*', async (route) => {
    await check;
    await route.continue();
  });
  const step = page.getByRole('region', { name: 'Current step' });
  try {
    await openFreePractice(page, user);
    await startRiff(page);
    await expect(step).toContainText('Checking backing');
    await expect(playButton(page)).toBeDisabled();
    await step.getByLabel('Feel').selectOption({ label: 'Return' });
  } finally {
    release();
  }
  await expect(playButton(page)).toBeEnabled();
  await expect(playButton(page)).toHaveText('Play');
  await expect(step).toContainText('Lift the chorus');
  await expect(bpm(page)).toHaveText('96');
  await expect(muteDrumsButton(page)).toHaveAttribute('aria-pressed', 'true');
});

test('compare the click alone, full silence and the band alone @one-size', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await startRiff(page);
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
  test('starter and ordinary saved copy work offline after reload @one-size', async ({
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
    await startRiff(page);
    await press('Save as routine');
    await expect(page.getByText('Routine saved')).toBeVisible();
    await persistedCacheHolds(page, title);
    await context.setOffline(true);
    try {
      await page.reload();
      await startRiff(page);
      await expect(page.getByRole('button', { name: 'Save as routine' })).toBeDisabled();
      await press('End');
      await press('Routines');
      await page
        .getByRole('region', { name: 'Saved routines' })
        .getByRole('button', { name: title, exact: true })
        .click();
      await expect(page.getByText(/Kick on 1 and 3/)).toBeVisible();
      await press('Play');
      await expect(playButton(page)).toHaveText('Pause');
    } finally {
      await context.setOffline(false);
    }
  });
});

test('a lost save allows feel changes, keeps the closed draft and retries as one copy @one-size', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const save = button('Save as routine');
  const step = page.getByRole('region', { name: 'Current step' });
  const instruction = page.getByLabel('Instruction (optional)');
  await button('Routines').click();
  await button('Add current').click();
  await instruction.fill('Leave my click draft alone');
  await button('Close').click();
  await startRiff(page);

  const writes: unknown[] = [];
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/rest/v1/rpc/save_routine*', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    writes.push(route.request().postDataJSON());
    if (writes.length > 1) return route.continue();
    // The first write committed. Only its response is lost, after a change of feel.
    expect((await route.fetch()).ok()).toBe(true);
    await pending;
    await route.abort('failed');
  });
  try {
    await save.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => writes.length).toBe(1);
    await expect(save).toBeDisabled();
    await expect(save).toBeFocused();
    await button('Next').click();
    await expect(step).toContainText('a of 3');
    await step.getByLabel('Feel').selectOption({ label: 'Return' });
    await expect(step).toContainText('chorus');
    await button('Repeat').click();
    await expect(playButton(page)).toHaveText('Play');
  } finally {
    release();
  }
  await expect(step.getByRole('alert')).toBeVisible();
  await save.focus();
  await page.keyboard.press('Enter');
  const savedNotice = button('Routine saved');
  await expect(savedNotice).toBeFocused();
  await expect(savedNotice).toBeDisabled();
  await page.keyboard.press('Enter');
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
  await button('End').click();
  await button('Routines').click();
  await expect(instruction).toHaveValue('Leave my click draft alone');
  const saved = page
    .getByRole('region', { name: 'Saved routines' })
    .getByRole('button', { name: title, exact: true });
  await expect(saved).toHaveCount(1);
  expect(writes).toHaveLength(2);
  await saved.click();
  await expect(step).toContainText('Kick on 1 and 3');
  await tempoStep(page, 'Faster by 5 BPM').click();
  await muteDrumsButton(page).click();
  await expect(muteDrumsButton(page)).toHaveAttribute('aria-pressed', 'false');
  await button('Next').click();
  await expect(step).toContainText('a of 3');
  await expect(muteDrumsButton(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(bpm(page)).toHaveText('101');
  await page.reload();
  await button('Resume').click();
  await expect(step).toContainText('a of 3');
  await expect(playButton(page)).toHaveText('Play');
  await expect(muteDrumsButton(page)).toHaveAttribute('aria-pressed', 'true');
});

test('End restores keyboard focus while the saved copy is still in flight @one-size', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const starter = button('Routines');
  const again = button('Try it: ' + title);
  await startRiff(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/rest/v1/rpc/save_routine*', async (route) => {
    await pending;
    await route.continue();
  });
  const sent = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().includes('save_routine'),
  );
  try {
    await button('Save as routine').click();
    await sent;
    await button('End').click();
    await expect(starter).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(again).toBeDisabled();
    await expect(page.getByRole('region', { name: 'Current step' })).toHaveCount(0);
  } finally {
    release();
  }
  await expect(again).toBeEnabled();
  await again.press('Enter');
  await expect(button('Save as routine')).toBeEnabled();
  await expect(page.getByText('Routine saved')).toHaveCount(0);
});
