/// <reference lib="dom" />
import type { Locator } from '@playwright/test';
import { test, expect, signIn } from './auth';
import { freeSessionsOf, navLink } from './practicePage';

// The browser's viewport includes the fixed tab bar on phones.
function clearOfTabs(button: Locator) {
  return button.evaluate((el) => {
    const tabs = document.querySelector('[data-bottom-tabs]')?.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= (tabs?.height ? tabs.top : innerHeight);
  });
}

const click = { kind: 'click', beatsPerBar: 4, beatUnit: 4 };
const month = Array.from({ length: 16 }, (_, index) => ({
  name: `Session ${String(index + 1).padStart(2, '0')} · Quiet transitions`,
  steps: [
    { ...click, label: 'Warm up', minutes: 5, cue: 'Relax your grip.' },
    { ...click, label: 'Foot control', minutes: 10, cue: 'Keep the pulse under the ride.' },
    { kind: 'first', label: 'Listen for a change', targetKey: 'unheard', minutes: 10 },
    {
      ...click,
      label: 'Land the fill',
      minutes: 20,
      cue: 'Keep the hi-hat steady for four bars. Move just the last two notes to the toms. Return to the groove on beat one and listen for a late kick.',
    },
    { ...click, label: 'Full take', minutes: 15, cue: 'Listen back. Was the last change clean?' },
  ],
}));

test('from Songs, choose a later block in a prepared month and resume it after leaving', async ({
  page,
  user,
}) => {
  const entry = page.getByRole('link', { name: /Start a session/ });
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const step = page.getByRole('region', { name: 'Current step' });
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await signIn(page, user);
  // Nothing to start yet, so Songs offers no session. The way to a first one is Free practice.
  await expect(page.getByText(/^No songs yet/)).toBeVisible();
  await expect(entry).toHaveCount(0);
  await navLink(page, 'Free practice').click();
  await press('Routines');
  await expect(page.getByRole('heading', { name: 'Routines', level: 1 })).toBeFocused();
  await expect(play).toHaveCount(0);
  await page.getByLabel('Import a plan file', { exact: true }).setInputFiles({
    name: 'month.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, routines: month })),
  });
  await press('Save selected');
  await press('Done');
  const name = month[14]!.name;
  const search = page.getByRole('searchbox', { name: 'Search routines' });
  await search.fill('15');
  await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  await search.clear();
  // Reveal a row just above the bottom tabs, where its outline would start off screen.
  await page.getByRole('button', { name: 'Steps in ' + name }).evaluate((el) => {
    const tabs = document.querySelector('[data-bottom-tabs]')?.getBoundingClientRect();
    window.scrollBy(
      0,
      el.getBoundingClientRect().bottom - (tabs?.height ? tabs.top : innerHeight) + 4,
    );
  });
  await press('Steps in ' + name);
  const firstStart = page.getByRole('button', {
    name: `Start at step 1 · Warm up · ${name}`,
    exact: true,
  });
  expect(await clearOfTabs(firstStart)).toBe(true);
  await press(`Start at step 4 · Land the fill · ${name}`);
  await expect(step).toContainText('Land the fill');
  await expect(step).toContainText('Full take');
  await expect(page.getByRole('timer')).toHaveText('20:00');
  await expect(play).toBeEnabled({ timeout: 15000 });
  await expect(play).toBeInViewport({ ratio: 1 });
  expect(await clearOfTabs(play)).toBe(true);
  await page.goto('/');
  await entry.click();
  await expect(page.getByText(/Step 4 of 5/)).toBeVisible();
  await press('Resume');
  await expect(step).toContainText('Land the fill');
  await expect(play).toBeEnabled({ timeout: 15000 });
  await press('Previous');
  await expect(step).toContainText('Listen for a change');
  await expect(step).toContainText('10 min');
  await press('Skip');
  await expect(step).toContainText('Land the fill');
  await press('End');
  await expect(page.getByRole('button', { name: 'Routines' })).toBeFocused();
  expect(await freeSessionsOf(user)).toEqual([]);
});

test('build and reopen a three-minute pad warm-up followed by untimed practice with an empty library', async ({
  page,
  user,
}) => {
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const draft = page.getByRole('region', { name: 'Routine draft' });
  const cues = draft.getByLabel('Instruction (optional)');
  const warmUp = 'Let each stick rebound freely.';
  const explore = 'Improvise accents over the same pulse.';
  const name = 'Pad before rehearsal';
  await signIn(page, user);
  await page.getByRole('link', { name: 'Free practice', exact: true }).click();
  await press('Routines');
  await press('Add current');
  const duration = draft.getByRole('combobox', { name: 'Other duration in minutes' });
  await duration.selectOption('3');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
  await cues.fill(warmUp);
  await press('Duplicate');
  const second = draft.getByRole('listitem').last();
  await second.getByText('Untimed', { exact: true }).click();
  await cues.last().fill(explore);
  await press('Save');
  await page.getByRole('textbox', { name: 'Routine name' }).fill(name);
  await press('Save routine');
  await expect(page.getByRole('button', { name, exact: true })).toBeVisible();

  // Start from the saved copy, with no draft left in memory.
  await page.goto('/');
  await page.getByRole('link', { name: /Start a session/ }).click();
  await press(name);
  const current = page.getByRole('region', { name: 'Current step' });
  const play = page.getByRole('button', { name: 'Play', exact: true });
  const timer = current.getByRole('timer');
  async function ready(cue: string, time: string) {
    await expect(play).toBeEnabled({ timeout: 15_000 });
    await expect(timer).toHaveText(time);
    for (const item of [current.getByText(cue, { exact: true }), timer, play]) {
      await expect(item).toBeInViewport({ ratio: 1 });
      expect(await clearOfTabs(item)).toBe(true);
    }
  }
  await ready(warmUp, '3:00');
  await press('Play');
  await expect(timer).toHaveText(/^2:5\d$/, { timeout: 10_000 });
  await press('Next');
  await ready(explore, 'Untimed');
  await press('End');
  await expect(page.getByRole('button', { name: 'Routines' })).toBeFocused();
  expect(await freeSessionsOf(user)).toEqual([]);
});
