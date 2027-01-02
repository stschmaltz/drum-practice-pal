/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { expect, signIn, test, type E2eUser } from './auth';
import { bpm } from './freePracticePage';
import {
  openSongOverview,
  playButton,
  uploadFixture,
  viewport,
  windowScrollSettled,
} from './playerPage';
import {
  addLoops,
  freeSessionCount,
  freeSessionsOf,
  loopsOf,
  navLink,
  nudge,
  openPractice,
  practiceSpeed,
  sessionCount,
  sessionsOf,
  shortSessions,
  songSessionCount,
  songSessionsOf,
} from './practicePage';
import {
  EMBED_URL,
  PLAYER_API_URL,
  recordingFrame,
  saveRecordings,
  stubServices,
  videoStub,
  WATCH_URL,
} from './recordingsPage';

const admin = createAdminClient();
const draft = (page: Page) => page.getByRole('region', { name: 'Routine draft' });
const current = (page: Page) => page.getByRole('region', { name: 'Current step' });
const timer = (page: Page) => current(page).getByRole('timer');
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

async function setup(page: Page, user: E2eUser) {
  test.setTimeout(90_000);
  await shortSessions(page, 2);
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  await addLoops(user, [
    { name: 'Intro', firstBar: 1, lastBar: 2 },
    { name: 'Bridge', firstBar: 5, lastBar: 6 },
  ]);
  const { data, error } = await admin
    .from('loops')
    .update({ speed_ratio: 0.7 })
    .eq('user_id', user.id)
    .eq('name', 'Intro')
    .select('id,song_id')
    .single();
  if (error) throw error;
  return data;
}

async function openDraft(page: Page) {
  await navLink(page, 'Free practice').click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await press(page, 'Routines');
}

async function addSource(page: Page, source: string | RegExp) {
  const add = draft(page).getByRole('button', { name: 'Add song' });
  await expect(add).toBeVisible();
  await add.click();
  await page
    .getByRole('region', { name: 'Choose a song' })
    .getByRole('button', { name: /^Multi Track/ })
    .click();
  await page
    .getByRole('region', { name: 'Choose a source' })
    .getByRole('button', { name: source, exact: true })
    .click();
}

async function timeLast(page: Page, cue: string) {
  const item = draft(page).getByRole('listitem').last();
  await item.getByText('5 min', { exact: true }).click();
  await item.getByLabel('Instruction (optional)').fill(cue);
}

async function pausedAt(page: Page, cue: string) {
  await expect(current(page)).toContainText(cue);
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await expect(playButton(page)).toHaveText('Play');
  await expect(timer(page)).toHaveText('5:00');
}

async function sound(page: Page) {
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect(timer(page)).toHaveText(/4:5[0-7]/, { timeout: 10_000 });
}

test('a warm-up, a saved loop twice, a tab and First listen keep distinct cues, tempos and session owners', async ({
  page,
  user,
}) => {
  const intro = await setup(page, user);
  await navLink(page, 'Free practice').click();
  await press(page, 'New');
  await press(page, 'Double strokes');
  await expect(page.getByRole('button', { name: 'Double strokes', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await press(page, 'Routines');
  await press(page, 'Add current');
  await timeLast(page, 'Even pairs');
  await addSource(page, /^Intro .*70%/);
  await timeLast(page, 'Hands alone');
  await draft(page).getByRole('button', { name: 'Duplicate' }).last().click();
  await draft(page).getByLabel('Instruction (optional)').last().fill('Hands and feet');
  await addSource(page, 'Whole tab');
  await timeLast(page, 'Play through changes');
  await addSource(page, 'First listen');
  await timeLast(page, 'Wait for a cue');
  await press(page, 'Add current');
  await timeLast(page, 'Return to doubles');

  await press(page, 'Start');
  await pausedAt(page, 'Even pairs');
  await press(page, 'Faster by 5 BPM');
  await sound(page);
  await press(page, 'Next');
  await pausedAt(page, 'Hands alone');
  await expect(page).toHaveURL(new RegExp('/loops/' + intro.id + '$'));
  await expect(practiceSpeed(page)).toHaveText('70%');
  await freeSessionCount(user).toBe(1);
  expect((await freeSessionsOf(user))[0]?.bpm).toBe(125);
  await nudge(page, 'Faster').click();
  await expect(practiceSpeed(page)).toHaveText('75%');
  await expect
    .poll(async () => (await loopsOf(user)).find((loop) => loop.id === intro.id)?.speed_ratio)
    .toBe(0.75);
  await sound(page);
  await press(page, 'Next');
  await pausedAt(page, 'Hands and feet');
  await expect(practiceSpeed(page)).toHaveText('75%');
  await sessionCount(user).toBe(1);
  expect((await sessionsOf(user))[0]).toMatchObject({ loop_id: intro.id, speed_ratio: 0.75 });

  // Advancing without playing the second copy must neither log nor finish it.
  await press(page, 'Next');
  await pausedAt(page, 'Play through changes');
  await expect(page.getByTestId('jam-speed')).toHaveText('100%');
  // Wider system fonts wrap Pause onto a second row. Leave enough space
  // below expanded controls to exercise the folded strip on a short score.
  if (page.viewportSize()!.width < 500) {
    await page.addStyleTag({
      content:
        '[data-testid="jam-bar"] dl {width:100%} [data-testid="controls-strip"]:not(.sticky) {padding-bottom:100px}',
    });
  }
  await sound(page);
  await windowScrollSettled(page);
  const jam = (await page.getByTestId('jam-bar').boundingBox())!;
  const strip = (await page.getByTestId('controls-strip').boundingBox())!;
  expect(strip.y).toBeGreaterThanOrEqual(jam.y + jam.height - 1);
  // Check before Playwright can scroll the Next button into view for us.
  for (const item of [
    current(page).getByText('Play through changes', { exact: true }),
    timer(page),
    current(page).getByRole('button', { name: 'Next' }),
    playButton(page),
  ]) {
    await expect(item).toBeInViewport({ ratio: 1, timeout: 2000 });
    expect(
      await item.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
        );
      }),
    ).toBe(true);
  }
  await press(page, 'Next');
  await pausedAt(page, 'Wait for a cue');
  await expect(viewport(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Reveal', exact: true })).toBeEnabled();
  await songSessionCount(user).toBe(1);
  await sound(page);
  await press(page, 'Reveal');
  await expect(playButton(page)).toHaveText('Play');
  await expect(viewport(page)).toBeVisible();
  await songSessionCount(user).toBe(2);
  await press(page, 'Next');
  await pausedAt(page, 'Return to doubles');
  await expect(bpm(page)).toHaveText('125');
  await press(page, 'End');
  await expect(current(page)).toHaveCount(0);
  await expect(playButton(page)).toBeEnabled();
  expect(
    (await songSessionsOf(user)).map((row) => [row.song_id, row.source, row.speed_ratio]),
  ).toEqual([
    [intro.song_id, 'tab', 1],
    [intro.song_id, 'tab', 1],
  ]);
  expect(await sessionsOf(user)).toHaveLength(1);
  expect(await freeSessionsOf(user)).toHaveLength(1);
  expect((await loopsOf(user)).find((loop) => loop.id === intro.id)).toMatchObject({
    status: 'active',
    finished_at: null,
  });
});

test('a pedal changes the playing loop but the timer belongs only to the prepared bars', async ({
  page,
  user,
}) => {
  const intro = await setup(page, user);
  await openDraft(page);
  await addSource(page, /^Intro /);
  await timeLast(page, 'Close the gap');
  await press(page, 'Add current');
  await press(page, 'Start');
  await pausedAt(page, 'Close the gap');
  await sound(page);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await page.keyboard.press('PageDown');
  await expect(page.getByRole('heading', { name: 'Bridge', exact: true })).toBeVisible();
  await expect(playButton(page)).toHaveText('Pause');
  await sessionCount(user).toBe(1);
  const frozen = await timer(page).innerText();
  await page.waitForTimeout(3_000);
  await expect(timer(page)).toHaveText(frozen);
  await page.keyboard.press('PageUp');
  await expect(page.getByRole('heading', { name: 'Intro', exact: true })).toBeVisible();
  await expect(timer(page)).not.toHaveText(frozen);
  await sessionCount(user).toBe(2);
  const bridge = (await loopsOf(user)).find((loop) => loop.name === 'Bridge')!;
  expect((await sessionsOf(user)).map((row) => row.loop_id)).toEqual([intro.id, bridge.id]);
  await press(page, 'Next');
  await expect(bpm(page)).toBeVisible();
  await expect(playButton(page)).toHaveText('Play');
  expect(await songSessionsOf(user)).toEqual([]);
});

test('a late Drumless player cannot steal the tab or start the following Original @one-size', async ({
  page,
  context,
  user,
}) => {
  await stubServices(context);
  const intro = await setup(page, user);
  await openSongOverview(page, 'Multi Track');
  await saveRecordings(page, 'Multi Track', {
    Original: WATCH_URL,
    Drumless: 'https://www.youtube.com/watch?v=aBcDeFgHiJk',
  });
  await openDraft(page);
  await addSource(page, 'Drumless');
  await timeLast(page, 'Listen first');
  await addSource(page, 'Whole tab');
  await timeLast(page, 'Read the part');
  await addSource(page, 'Original');
  await timeLast(page, 'Check the change');
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asked = false;
  await context.route(PLAYER_API_URL, async (route) => {
    asked = true;
    await held;
    await route.fallback();
  });
  try {
    await press(page, 'Start');
    await expect(recordingFrame(page)).toHaveAttribute('src', /embed\/aBcDeFgHiJk/);
    await expect.poll(() => asked).toBe(true);
    await expect(current(page)).toContainText('Drumless');
    await expect(timer(page)).toHaveText('5:00');
    await expect(current(page).getByRole('button', { name: 'Retry' })).toBeEnabled({
      timeout: 2000,
    });
    await press(page, 'Skip');
    await pausedAt(page, 'Read the part');
  } finally {
    release();
  }
  await expect(recordingFrame(page)).toHaveCount(0);
  await expect(playButton(page)).toHaveText('Play');
  await press(page, 'Next');
  await expect(current(page)).toContainText('Original');
  await expect(recordingFrame(page)).toHaveAttribute('src', EMBED_URL);
  await expect(timer(page)).toHaveText('5:00');
  const video = videoStub(page);
  await video.tapPlay();
  await expect(timer(page)).toHaveText(/4:5[0-7]/, { timeout: 10_000 });
  await press(page, 'End');
  await expect(recordingFrame(page)).toHaveCount(0);
  await expect(bpm(page)).toBeVisible();
  await songSessionCount(user).toBe(1);
  expect((await songSessionsOf(user))[0]).toMatchObject({
    source: 'original',
    song_id: intro.song_id,
  });
  expect(await sessionsOf(user)).toEqual([]);
});

test.describe('offline routine', () => {
  test.use({ serviceWorkers: 'allow' });
  test('reconnecting a cached loop keeps the player and the timer running during verification @one-size', async ({
    page,
    context,
    user,
  }) => {
    await setup(page, user);
    await openSongOverview(page, 'Multi Track');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
      .toBe(true);
    await openPractice(page, 'Intro');
    await openDraft(page);
    await addSource(page, /^Intro /);
    await timeLast(page, 'Keep playing');
    await context.setOffline(true);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let requested = false;
    try {
      await expect(page.getByTestId('app-banner')).toContainText("You're offline");
      await press(page, 'Start');
      await pausedAt(page, 'Keep playing');
      await sound(page);
      const prior = await timer(page).innerText();
      await page.route('**/rest/v1/loops?*', async (route) => {
        requested = true;
        await held;
        await route.continue();
      });
      await context.setOffline(false);
      await expect.poll(() => requested).toBe(true);
      await expect(playButton(page)).toHaveText('Pause', { timeout: 2000 });
      await expect(timer(page)).not.toHaveText(prior);
      await expect(timer(page)).not.toHaveText('5:00');
    } finally {
      release();
      await context.setOffline(false);
    }
    await press(page, 'End');
    await expect(bpm(page)).toBeVisible();
    await sessionCount(user).toBe(1);
  });

  test('skip an unavailable recording to play a cached loop, then replay its save once @one-size', async ({
    page,
    context,
    user,
  }) => {
    await stubServices(context);
    const intro = await setup(page, user);
    await openSongOverview(page, 'Multi Track');
    await saveRecordings(page, 'Multi Track', { Original: WATCH_URL });
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    // The first load installs the service worker. The next is its client.
    await page.reload();
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
      .toBe(true);
    await openPractice(page, 'Intro');
    await openDraft(page);
    await addSource(page, 'Original');
    await addSource(page, /^Intro /);
    await timeLast(page, 'Two bars');
    await context.setOffline(true);
    try {
      await expect(page.getByTestId('app-banner')).toContainText("You're offline");
      await press(page, 'Start');
      await expect(current(page)).toContainText('Original');
      await expect(current(page).getByRole('button', { name: 'Skip' })).toBeEnabled();
      await expect(recordingFrame(page)).toHaveCount(0);
      await expect(playButton(page)).toHaveCount(0);
      await press(page, 'Skip');
      await pausedAt(page, 'Two bars');
      await expect(practiceSpeed(page)).toHaveText('70%');
      await sound(page);
      await press(page, 'End');
      await expect(bpm(page)).toBeVisible();
      expect(await sessionsOf(user)).toEqual([]);
    } finally {
      await context.setOffline(false);
    }
    await sessionCount(user, { timeout: 15_000 }).toBe(1);
    expect((await sessionsOf(user))[0]).toMatchObject({ loop_id: intro.id, speed_ratio: 0.7 });
    expect(await songSessionsOf(user)).toEqual([]);
  });
});

test('remote deletion leaves a recoverable slot, never a playable fallback @one-size', async ({
  page,
  user,
}) => {
  const intro = await setup(page, user);
  await openDraft(page);
  await addSource(page, /^Intro /);
  await timeLast(page, 'Try again');
  await press(page, 'Add current');
  const { error } = await admin
    .from('loops')
    .delete()
    .eq('user_id', user.id)
    .eq('id', intro.id)
    .select('id')
    .single();
  if (error) throw error;
  await press(page, 'Start');
  await expect(page.getByRole('heading', { name: 'Loop not found' })).toBeVisible();
  await expect(current(page)).toContainText('Intro');
  await expect(current(page).getByRole('button', { name: 'Retry' })).toBeEnabled();
  await expect(current(page).getByRole('button', { name: 'Skip' })).toBeEnabled();
  await expect(playButton(page)).toHaveCount(0);
  await press(page, 'Replace');
  await page
    .getByRole('region', { name: 'Choose a song' })
    .getByRole('button', { name: /^Multi Track/ })
    .click();
  await page
    .getByRole('region', { name: 'Choose a source' })
    .getByRole('button', { name: /^Bridge / })
    .click();
  await press(page, 'Just this time');
  await pausedAt(page, 'Try again');
  await expect(page.getByRole('heading', { name: 'Bridge', exact: true })).toBeVisible();
  await press(page, 'End');
  await expect(bpm(page)).toBeVisible();
  expect(await sessionsOf(user)).toEqual([]);
  expect(await songSessionsOf(user)).toEqual([]);
});

test('an edited recording slot never opens the replacement video, and Retry checks again @one-size', async ({
  page,
  context,
  user,
}) => {
  const services = await stubServices(context);
  const { song_id } = await setup(page, user);
  await openSongOverview(page, 'Multi Track');
  await saveRecordings(page, 'Multi Track', { Original: WATCH_URL });
  await openDraft(page);
  await addSource(page, 'Original');
  await timeLast(page, 'Catch the ending');
  async function changeVideo(url: string) {
    const { error } = await admin
      .from('song_links')
      .update({ url })
      .eq('user_id', user.id)
      .eq('song_id', song_id)
      .eq('kind', 'original')
      .select('id')
      .single();
    if (error) throw error;
  }
  await changeVideo('https://www.youtube.com/watch?v=aBcDeFgHiJk');
  await press(page, 'Start');
  await expect(page.getByText(/^This recording is unavailable/)).toBeVisible();
  await expect(current(page)).toContainText('Catch the ending');
  await expect(playButton(page)).toHaveCount(0);
  await expect(recordingFrame(page)).toHaveCount(0);
  await changeVideo(WATCH_URL);
  await current(page).getByRole('button', { name: 'Retry' }).click();
  await expect(recordingFrame(page)).toHaveAttribute('src', EMBED_URL);
  await expect(timer(page)).toHaveText('5:00');
  await press(page, 'End');
  await expect(bpm(page)).toBeVisible();
  expect(services.requests.some((url) => url.includes('aBcDeFgHiJk'))).toBe(false);
  expect(await songSessionsOf(user)).toEqual([]);
});

test('skipping a pending loop check discards its late answer, and Repeat never splits the tab session @one-size', async ({
  page,
  user,
}) => {
  await setup(page, user);
  await openDraft(page);
  await addSource(page, /^Intro /);
  await addSource(page, 'Whole tab');
  await timeLast(page, 'Hear the change');

  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = false;
  await page.route('**/rest/v1/loops?*', async (route) => {
    if (!held) {
      held = true;
      await wait;
    }
    await route.continue();
  });
  try {
    await press(page, 'Start');
    await expect.poll(() => held).toBe(true);
    await expect(page.getByText('Checking loop\u2026')).toBeVisible();
    await current(page).getByRole('button', { name: 'Skip' }).click();
    await pausedAt(page, 'Hear the change');
  } finally {
    release();
  }
  await sound(page);
  await current(page).getByRole('button', { name: 'Repeat' }).click();
  await expect(timer(page)).toHaveText('5:00');
  await expect(playButton(page)).toHaveText('Pause');
  await expect(timer(page)).toHaveText(/4:5[0-7]/);
  await press(page, 'End');
  await expect(bpm(page)).toBeVisible();
  await songSessionCount(user).toBe(1);
  const [saved] = await songSessionsOf(user);
  expect(saved?.duration_seconds).toBeGreaterThanOrEqual(5);
  expect(await sessionsOf(user)).toEqual([]);
});

test('a loop edited after planning shows its current name and bars above the player', async ({
  page,
  user,
}) => {
  const intro = await setup(page, user);
  await openDraft(page);
  await addSource(page, /^Intro /);
  await timeLast(page, 'Keep the pickup');
  const { error } = await admin
    .from('loops')
    .update({ name: 'Pickup', start_bar: 2, end_bar: 4 })
    .eq('user_id', user.id)
    .eq('id', intro.id)
    .select('id')
    .single();
  if (error) throw error;

  await press(page, 'Start');
  await pausedAt(page, 'Keep the pickup');
  await expect(page.getByRole('heading', { name: 'Pickup', exact: true })).toBeVisible();
  await expect(current(page)).toContainText('Pickup · Bars 2 to 4');
  await expect(current(page)).not.toContainText('Intro');
});

test('Pause anchors the score as the step returns above the player', async ({ page, user }) => {
  await setup(page, user);
  await openDraft(page);
  await addSource(page, 'Whole tab');
  await timeLast(page, 'Hold this beat');
  await press(page, 'Start');
  await pausedAt(page, 'Hold this beat');
  await page.addStyleTag({
    content:
      'html, body, main {overflow-anchor: none !important} main::after {content:""; display:block; height:150vh}',
  });
  await sound(page);
  await windowScrollSettled(page);
  const top = () => viewport(page).evaluate((el) => el.getBoundingClientRect().top);
  const before = await top();
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  await windowScrollSettled(page);
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  await press(page, 'End');
  await songSessionCount(user).toBe(1);
});

test('temporary replacements keep the authored instructions and planned minutes', async ({
  page,
  user,
}) => {
  await setup(page, user);
  await openDraft(page);
  // Newlines exercise scrolling independently of the device font and width.
  const cue = 'Alternate quiet and loud bars.\n'.repeat(16).trim();
  const songCue = 'Listen to the bass.\n'.repeat(12).trim();
  const plan = {
    version: 1,
    routines: [
      {
        name: 'Prepare a take',
        steps: [
          {
            kind: 'click',
            label: 'Warm up',
            minutes: 5,
            beatsPerBar: 4,
            beatUnit: 4,
            targetKey: 'hands',
            cue,
          },
          {
            kind: 'tab',
            label: 'Find a chorus',
            minutes: 10,
            targetKey: 'track',
            cue: songCue,
          },
        ],
      },
    ],
  };
  await page.getByLabel('Import a plan file', { exact: true }).setInputFiles({
    name: 'plan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(plan)),
  });
  await press(page, 'Save selected');
  await press(page, 'Done');
  await press(page, 'Prepare a take');

  const panel = current(page);
  const heading = panel.getByRole('heading');
  await expect(heading).toContainText('Warm up');
  await expect(panel.getByText('5 min', { exact: true })).toBeVisible();
  await expect(timer(page)).toHaveCount(0);
  await press(page, 'Use unnamed');
  await expect(heading).toContainText('Warm up');
  await expect(timer(page)).toHaveText('5:00');
  await expect(playButton(page)).toBeInViewport({ ratio: 1 });
  await expect(panel.getByRole('button', { name: 'Next' })).toBeInViewport({ ratio: 1 });
  const instruction = panel.getByText(cue, { exact: true });
  await instruction.focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => instruction.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(bpm(page)).toHaveText('120');

  await press(page, 'Next');
  await expect(heading).toContainText('Find a chorus');
  await expect(panel.getByText('10 min', { exact: true })).toBeVisible();
  await expect(timer(page)).toHaveCount(0);
  await press(page, 'Replace');
  await panel.getByRole('button', { name: /^Multi Track/ }).click();
  await press(page, 'Whole tab');
  await press(page, 'Just this time');
  await expect(heading).toContainText('Find a chorus');
  await expect(heading).toContainText('Multi Track');
  const songInstruction = panel.getByText(songCue, { exact: true });
  await songInstruction.focus();
  await page.keyboard.press('PageDown');
  await expect.poll(() => songInstruction.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press('PageUp');
  await expect.poll(() => songInstruction.evaluate((el) => el.scrollTop)).toBe(0);
  await expect(heading).toContainText('Find a chorus');
  await expect(timer(page)).toHaveText('10:00');
  await expect(playButton(page)).toHaveText('Play');
  await press(page, 'Previous');
  await expect(panel.getByRole('button', { name: 'Use unnamed' })).toBeVisible();
  await expect(timer(page)).toHaveCount(0);
  await press(page, 'End');
  await freeSessionCount(user).toBe(0);
  await songSessionCount(user).toBe(0);
});

test('a connection that never answers cannot keep a step off a loop or video the device holds @one-size', async ({
  page,
  context,
  user,
}) => {
  await stubServices(context);
  await setup(page, user);
  await openSongOverview(page, 'Multi Track');
  await saveRecordings(page, 'Multi Track', { Original: WATCH_URL });
  await openPractice(page, 'Intro');
  await openDraft(page);
  await addSource(page, /^Intro /);
  await timeLast(page, 'Slow it down');
  await addSource(page, 'Original');
  await timeLast(page, 'Play along');
  const held: string[] = [];
  await page.route(/\/rest\/v1\/(songs|loops|song_links)\?/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    held.push(new URL(route.request().url()).pathname);
  });
  try {
    await press(page, 'Start');
    await pausedAt(page, 'Slow it down');
    await sound(page);
    await press(page, 'Next');
    await expect(current(page)).toContainText('Play along');
    await expect(page.getByText(/^This recording is unavailable/)).toHaveCount(0);
    await expect(recordingFrame(page)).toHaveAttribute('src', EMBED_URL);
    for (const table of ['songs', 'loops', 'song_links']) {
      expect(held).toContain('/rest/v1/' + table);
    }
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
});

test('opening the normal tab from a First listen that cannot start keeps the routine', async ({
  page,
  user,
}) => {
  await setup(page, user);
  await openDraft(page);
  await addSource(page, 'First listen');
  await timeLast(page, 'Wait for a cue');
  await press(page, 'Add current');
  let release!: () => void;
  const sounds = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/(soundfont|drumkit)\//, async (route) => {
    await sounds;
    await route.continue();
  });
  try {
    await press(page, 'Start');
    await page.getByRole('link', { name: 'Open normal tab' }).click();
    await expect(viewport(page)).toBeVisible();
  } finally {
    release();
  }
  await pausedAt(page, 'Wait for a cue');
  await sound(page);
  await press(page, 'Next');
  await expect(bpm(page)).toBeVisible();
  await songSessionCount(user).toBe(1);
});
