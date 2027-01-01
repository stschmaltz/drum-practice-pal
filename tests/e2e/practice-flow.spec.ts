/// <reference lib="dom" />
import type { Locator } from '@playwright/test';
import { test, expect, signIn } from './auth';
import { freeSessionsOf } from './practicePage';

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
  await entry.click();
  await expect(page.getByRole('heading', { name: 'Routines', level: 1 })).toBeFocused();
  await expect(play).toHaveCount(0);
  await page.getByLabel('Import', { exact: true }).setInputFiles({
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
