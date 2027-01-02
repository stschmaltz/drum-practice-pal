/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { expect, signIn, test, type E2eUser } from './auth';
import { bpm, FREE_PRACTICE_PATH, openFreePractice, startClick } from './freePracticePage';
import {
  openSongOverview,
  playButton,
  recordedStatuses,
  recordStatuses,
  uploadFixture,
} from './playerPage';
import {
  addLoops,
  freeSessionCount,
  freeSessionsOf,
  navLink,
  sessionsOf,
  shortSessions,
  songSessionsOf,
} from './practicePage';
import {
  recordingFrame,
  saveRecordings,
  stubServices,
  VIDEO_ID,
  WATCH_URL,
} from './recordingsPage';

// Going back in a routine (Unit 37a): the browser's Back and Forward, the link above a
// song's title, Previous, and the way in again from another page. How the history is kept
// is in trail.test.ts.

const admin = createAdminClient();
const current = (page: Page) => page.getByRole('region', { name: 'Current step' });
const heading = (page: Page) => current(page).getByRole('heading');
const timer = (page: Page) => current(page).getByRole('timer');
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const backToRoutine = (page: Page) => page.getByRole('button', { name: /^Back to routine/ });

const click = { kind: 'click', beats_per_bar: 4, beat_unit: 4, suggested_bpm: 80 };

/** A saved routine called Evening of these steps, five minutes each. */
async function makeEvening(user: E2eUser, steps: { label: string; [column: string]: unknown }[]) {
  const id = crypto.randomUUID();
  const made = await admin
    .from('routines')
    .insert({ id, user_id: user.id, name: 'Evening', write_id: crypto.randomUUID() });
  if (made.error) throw made.error;
  for (const [position, step] of steps.entries()) {
    const { error } = await admin.from('routine_steps').insert({
      kind: 'click',
      cue: '',
      ...step,
      id: crypto.randomUUID(),
      user_id: user.id,
      routine_id: id,
      position,
      minutes: 5,
    });
    if (error) throw error;
  }
}

async function startEvening(page: Page) {
  await press(page, 'Routines');
  await page
    .getByRole('region', { name: 'Saved routines' })
    .getByRole('button', { name: 'Evening', exact: true })
    .click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
}

/** The step is open, paused and on a clock of its own. */
async function pausedOn(page: Page, label: string) {
  await expect(heading(page)).toContainText(label);
  await expect(timer(page)).toHaveText('5:00');
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await expect(playButton(page)).toHaveText('Play');
}

test('Back and Forward walk the clicks of a routine, out to the routines and in again', async ({
  page,
  user,
}) => {
  await makeEvening(user, [
    { label: 'Singles', ...click },
    { label: 'Doubles', ...click },
    { label: 'Accents', ...click },
  ]);
  await openFreePractice(page, user);
  await startEvening(page);
  await press(page, 'Next');
  await press(page, 'Next');
  await pausedOn(page, 'Accents');
  await startClick(page);
  await expect(timer(page)).toHaveText(/4:5\d/, { timeout: 10_000 });
  await page.goBack();
  await pausedOn(page, 'Doubles');
  await page.goForward();
  await pausedOn(page, 'Accents');
  // Previous leaves the same history behind it as Back does.
  await press(page, 'Previous');
  await press(page, 'Previous');
  await pausedOn(page, 'Singles');
  await page.goForward();
  await pausedOn(page, 'Doubles');
  await page.goBack();
  await pausedOn(page, 'Singles');

  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Routines', level: 1 })).toBeVisible();
  await expect(current(page)).toHaveCount(0);
  await press(page, 'Resume');
  await pausedOn(page, 'Singles');
  await press(page, 'Next');
  await press(page, 'End');
  await expect(current(page)).toHaveCount(0);
  // Nothing of an ended routine is left to walk back through.
  await page.goBack();
  await expect(page).not.toHaveURL(new RegExp(`${FREE_PRACTICE_PATH}$`));
});

test('Back, Forward and the link above the title hold across a loop, a tab, First listen and a recording', async ({
  page,
  context,
  user,
}) => {
  test.setTimeout(120_000);
  await stubServices(context);
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  await openSongOverview(page, 'Multi Track');
  await saveRecordings(page, 'Multi Track', { Original: WATCH_URL });
  await addLoops(user, [{ name: 'Intro', firstBar: 1, lastBar: 2 }]);
  const song = await admin.from('songs').select('id').eq('user_id', user.id).single();
  const loop = await admin.from('loops').select('id').eq('user_id', user.id).single();
  const link = await admin.from('song_links').select('id').eq('user_id', user.id).single();
  for (const read of [song, loop, link]) if (read.error) throw read.error;
  const song_id = song.data!.id;
  await makeEvening(user, [
    { label: 'Warm up', ...click },
    { label: 'Work the intro', kind: 'loop', song_id, loop_id: loop.data!.id },
    { label: 'Play it through', kind: 'tab', song_id },
    { label: 'Hear it first', kind: 'first', song_id },
    {
      label: 'With the band',
      kind: 'recording',
      song_id,
      link_id: link.data!.id,
      recording_kind: 'original',
      video_id: VIDEO_ID,
    },
    { label: 'Cool down', ...click },
  ]);
  await page.goto(FREE_PRACTICE_PATH);
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await startEvening(page);

  const labels = [
    'Warm up',
    'Work the intro',
    'Play it through',
    'Hear it first',
    'With the band',
    'Cool down',
  ];
  async function openOn(index: number) {
    await expect(heading(page)).toContainText(labels[index]!);
    if (labels[index] === 'With the band') {
      await expect(recordingFrame(page)).toBeVisible();
      return;
    }
    await pausedOn(page, labels[index]!);
  }
  for (let index = 1; index < labels.length; index++) {
    await current(page)
      .getByRole('button', { name: /^(Next|Skip)$/ })
      .click();
    await openOn(index);
    if (index === labels.length - 1) continue;
    // One way back above the title, and it says which step it goes to.
    await expect(page.getByRole('link', { name: labels[index - 1]!, exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Multi Track', exact: true })).toHaveCount(0);
  }
  for (let index = labels.length - 2; index >= 0; index--) {
    await page.goBack();
    await openOn(index);
  }
  for (let index = 1; index < labels.length; index++) {
    await page.goForward();
    await openOn(index);
  }
  await page.goBack();
  await openOn(4);
  await page.getByRole('link', { name: 'Hear it first', exact: true }).click();
  await openOn(3);
  await page.goForward();
  await openOn(4);
  await press(page, 'End');
  await expect(bpm(page)).toBeVisible();
  // Walking through played nothing, so nothing was logged.
  expect(await freeSessionsOf(user)).toEqual([]);
  expect(await sessionsOf(user)).toEqual([]);
  expect(await songSessionsOf(user)).toEqual([]);
});

test('on the first step of a routine the link above the title leads to the routines, and an ordinary song keeps its own', async ({
  page,
  user,
}) => {
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  const song = await admin.from('songs').select('id').eq('user_id', user.id).single();
  if (song.error) throw song.error;
  await makeEvening(user, [
    { label: 'Play it through', kind: 'tab', song_id: song.data.id },
    { label: 'Singles', ...click },
  ]);
  await page.goto(FREE_PRACTICE_PATH);
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await startEvening(page);
  await pausedOn(page, 'Play it through');
  await page.getByRole('link', { name: 'Routines', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Routines', level: 1 })).toBeVisible();
  await press(page, 'Resume');
  await pausedOn(page, 'Play it through');
  await press(page, 'End');
  await page.goto(`/songs/${song.data.id}/play`);
  await expect(page.getByRole('link', { name: 'Multi Track', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Routines', exact: true })).toHaveCount(0);
});

test('another page keeps the routine, with a line that leads back to its step', async ({
  page,
  user,
}) => {
  await makeEvening(user, [
    { label: 'Singles', ...click },
    { label: 'Doubles', ...click },
  ]);
  await openFreePractice(page, user);
  await startEvening(page);
  await press(page, 'Next');
  await press(page, 'Change');
  await current(page).getByRole('textbox', { name: 'Name' }).fill('Slow doubles');
  await press(page, 'Just this time');
  for (const name of ['Songs', 'Stats', 'Settings'] as const) {
    await navLink(page, name).click();
    await expect(backToRoutine(page)).toBeVisible();
    await expect(backToRoutine(page)).toContainText('Evening · 2/2 Slow doubles');
    await expect(backToRoutine(page)).toBeInViewport({ ratio: 1 });
  }
  await backToRoutine(page).click();
  await pausedOn(page, 'Slow doubles');
  await expect(backToRoutine(page)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/settings$/);
  await page.goForward();
  await pausedOn(page, 'Slow doubles');
  await press(page, 'End');
  await navLink(page, 'Stats').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Stats' })).toBeVisible();
  await expect(backToRoutine(page)).toHaveCount(0);
});

test('an unsaved draft being run is gone back to as well, and a reload ends it @one-size', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await press(page, 'Routines');
  await press(page, 'Add current');
  const draft = page.getByRole('region', { name: 'Routine draft' });
  await draft.getByText('5 min', { exact: true }).click();
  await draft.getByLabel('Instruction (optional)').fill('Keep this idea');
  await press(page, 'Start');
  await navLink(page, 'Stats').click();
  await expect(backToRoutine(page)).toContainText('Unsaved routine · 1/1');
  await backToRoutine(page).click();
  await expect(current(page)).toContainText('Keep this idea');
  await page.goBack();
  await navLink(page, 'Free practice').click();
  await expect(backToRoutine(page)).toBeVisible();
  await press(page, 'Routines');
  await expect(draft.getByLabel('Instruction (optional)')).toHaveValue('Keep this idea');
  await backToRoutine(page).click();
  await press(page, 'End');
  await press(page, 'Routines');
  await expect(draft.getByLabel('Instruction (optional)')).toHaveValue('Keep this idea');
  await press(page, 'Start');
  await page.reload();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await expect(current(page)).toHaveCount(0);
  await expect(backToRoutine(page)).toHaveCount(0);
});

test('time played is saved once when Back leaves its step, and the step come back to starts afresh @one-size', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  const names = ['Singles', 'Doubles'].map((name) => ({
    id: crypto.randomUUID(),
    user_id: user.id,
    name,
  }));
  const made = await admin.from('free_practices').insert(names);
  if (made.error) throw made.error;
  await makeEvening(
    user,
    names.map(({ id, name }) => ({
      label: name,
      ...click,
      practice_id: id,
      practice_required: true,
    })),
  );
  await openFreePractice(page, user);
  await startEvening(page);
  await press(page, 'Next');
  await pausedOn(page, 'Doubles');
  await startClick(page);
  await expect(timer(page)).toHaveText(/4:5[0-6]/, { timeout: 10_000 });
  await page.goBack();
  await pausedOn(page, 'Singles');
  await freeSessionCount(user).toBe(1);
  await page.goForward();
  await pausedOn(page, 'Doubles');
  await navLink(page, 'Stats').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Stats' })).toBeVisible();
  await page.waitForTimeout(1_000);
  const sessions = await admin
    .from('free_sessions')
    .select('practice_id, duration_seconds')
    .eq('user_id', user.id);
  if (sessions.error) throw sessions.error;
  expect(sessions.data).toHaveLength(1);
  expect(sessions.data[0]?.practice_id).toBe(names[1]?.id);
  expect(sessions.data[0]?.duration_seconds).toBeLessThan(15);
});

test('Previous is as plain to see as Next, at every size and over a playing score', async ({
  page,
  user,
}, testInfo) => {
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  const song = await admin.from('songs').select('id').eq('user_id', user.id).single();
  if (song.error) throw song.error;
  await makeEvening(user, [
    { label: 'Singles', ...click },
    { label: 'Play it through', kind: 'tab', song_id: song.data.id },
    { label: 'Doubles', ...click },
  ]);
  await page.goto(FREE_PRACTICE_PATH);
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await startEvening(page);
  await press(page, 'Next');
  await pausedOn(page, 'Play it through');
  const sizes = [page.viewportSize()!];
  if (testInfo.project.name === 'phone') sizes.push({ width: 844, height: 390 });
  for (const size of sizes) {
    await page.setViewportSize(size);
    for (const playing of [false, true]) {
      if (playing) {
        await playButton(page).click();
        await expect(playButton(page)).toHaveText('Pause');
      }
      const [previous, next] = ['Previous', 'Next'].map((name) =>
        current(page).getByRole('button', { name, exact: true }),
      );
      // The word as well as the arrow, one row with Next, the same fill and edge.
      const look = (element: HTMLElement) => {
        const { backgroundColor, boxShadow, color, fontSize, fontWeight } =
          getComputedStyle(element);
        const box = element.getBoundingClientRect();
        return {
          style: { backgroundColor, boxShadow, color, fontSize, fontWeight },
          top: Math.round(box.top),
          height: Math.round(box.height),
        };
      };
      // Paused, the window stays by the score. Playing, the step has to be on show by itself.
      if (!playing) await previous!.scrollIntoViewIfNeeded();
      await expect(previous!).toBeInViewport({ ratio: 1 });
      expect(await previous!.evaluate(look), `${size.width} ${playing}`).toEqual(
        await next!.evaluate(look),
      );
      if (size.width >= 390 && size.width !== 844)
        await expect(previous!.getByText('Previous')).toBeInViewport();
      if (playing) {
        await playButton(page).click();
        await expect(playButton(page)).toHaveText('Play');
      }
    }
  }
});

test('Previous keeps its word and the row its one line on a phone whose font is wide', async ({
  page,
  user,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'The widths are set here: one project is enough');
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  const song = await admin.from('songs').select('id').eq('user_id', user.id).single();
  if (song.error) throw song.error;
  await makeEvening(user, [
    { label: 'Singles', ...click },
    { label: 'Accents', ...click },
    { label: 'Play it through', kind: 'tab', song_id: song.data.id },
    { label: 'Doubles', ...click },
  ]);
  await page.goto(FREE_PRACTICE_PATH);
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  // Verdana has DejaVu Sans's widths, the widest a system is likely to draw the app in.
  await page.addStyleTag({
    content: '* { font-family: Verdana, "DejaVu Sans" !important; }',
  });
  await startEvening(page);

  async function expectRoom(where: string) {
    for (const width of [390, 375, 360]) {
      await page.setViewportSize({ width, height: 844 });
      const row = await current(page)
        .getByRole('button', { name: 'Previous', exact: true })
        .evaluate((previous) => {
          const word = previous.querySelector('span')!.getBoundingClientRect();
          const buttons = Array.from(previous.parentElement!.querySelectorAll('button'));
          return {
            word: Math.round(word.width) > 40,
            lines: new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top))).size,
          };
        });
      expect(row, `${where} at ${width}`).toEqual({ word: true, lines: 1 });
    }
  }
  await press(page, 'Next');
  await pausedOn(page, 'Accents');
  await expectRoom('the card');
  await press(page, 'Next');
  await pausedOn(page, 'Play it through');
  await expectRoom('a song’s card');
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect(current(page).getByText('Next: Doubles')).toHaveCount(0);
  await expectRoom('the sticky bar');
});

// Presses quicker than a screen is drawn. Wherever they end, that step is what is on show.
for (const [cpu, slowdown] of [
  ['a quick machine', 1],
  ['a slow one', 6],
] as const)
  test(`any two quick presses settle on the step the browser is on, on ${cpu} @one-size`, async ({
    page,
    user,
  }) => {
    test.setTimeout(240_000);
    await signIn(page, user);
    await uploadFixture(page, 'multi-track', 'Multi Track');
    const song = await admin.from('songs').select('id').eq('user_id', user.id).single();
    if (song.error) throw song.error;
    const song_id = song.data.id;
    await makeEvening(user, [
      { label: 'Singles', ...click },
      { label: 'Doubles', ...click },
      { label: 'Accents', ...click },
      { label: 'Play it through', kind: 'tab', song_id },
      { label: 'Hear it first', kind: 'first', song_id },
      { label: 'Cool down', ...click },
    ]);
    const labels = [
      'Singles',
      'Doubles',
      'Accents',
      'Play it through',
      'Hear it first',
      'Cool down',
    ];
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: slowdown });

    type Press = 'Next' | 'Previous' | 'Back' | 'Forward';
    const quickly = (presses: Press[], gapMs: number) =>
      page.evaluate(
        async ([names, gap]) => {
          for (const [index, name] of names.entries()) {
            if (index > 0) await new Promise((done) => setTimeout(done, gap));
            if (name === 'Back') history.back();
            else if (name === 'Forward') history.forward();
            else
              Array.from(document.querySelectorAll('section[aria-label="Current step"] button'))
                .find((button) => (button.textContent ?? '').trim() === name)
                ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          }
        },
        [presses, gapMs] as const,
      );
    /** The step the browser's own entry names is drawn, and can be played. */
    async function settled(what: string) {
      await page.waitForTimeout(150 * slowdown);
      const step = () =>
        page.evaluate(() => (history.state as { usr?: { step?: number } } | null)?.usr?.step);
      await expect
        .poll(
          async () => {
            const at = await step();
            const shown = await heading(page)
              .textContent({ timeout: 500 })
              .catch(() => 'nothing');
            return at !== undefined && shown?.includes(labels[at]!)
              ? 'the same'
              : `${at}: ${shown}`;
          },
          { message: what, timeout: 10_000 },
        )
        .toBe('the same');
      await expect(playButton(page), what).toBeEnabled({ timeout: 20_000 });
      return (await step())!;
    }

    await page.goto(FREE_PRACTICE_PATH);
    await expect(playButton(page)).toBeEnabled({ timeout: 30_000 });
    // From a click with clicks around it, a click before a song, and a song before a song.
    for (const from of [1, 2, 3]) {
      await startEvening(page);
      for (let index = 1; index <= from; index++) {
        await press(page, 'Next');
        await settled(`on to ${labels[index]}`);
      }
      for (const gap of [0, 10, 50, 120])
        for (const [presses, lands] of [
          [['Next', 'Back'], from],
          [['Back', 'Forward'], from],
          [['Previous', 'Next'], from],
        ] as const) {
          const what = `${presses.join(' then ')}, ${gap} ms apart, from ${labels[from]}`;
          await quickly([...presses], gap);
          const at = await settled(what);
          // A press can find its button gone with the screen it was on. Nothing else differs.
          if (at !== lands) {
            expect(Math.abs(at - lands), what).toBe(1);
            await press(page, at < lands ? 'Next' : 'Previous');
            expect(await settled(`${what}, put right`)).toBe(lands);
          }
        }
      await press(page, 'End');
      await expect(current(page)).toHaveCount(0);
    }
  });

test('Back or Escape closes a step’s editor, and the step plays on', async ({ page, user }) => {
  test.setTimeout(90_000);
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  const song = await admin.from('songs').select('id').eq('user_id', user.id).single();
  if (song.error) throw song.error;
  await makeEvening(user, [
    { label: 'Singles', ...click },
    { label: 'Doubles', ...click },
    { label: 'Play it through', kind: 'tab', song_id: song.data.id },
  ]);
  await page.goto(FREE_PRACTICE_PATH);
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await startEvening(page);
  const change = page.getByRole('button', { name: 'Change', exact: true });
  const name = current(page).getByRole('textbox', { name: 'Name' });
  for (const label of ['Doubles', 'Play it through']) {
    await press(page, 'Next');
    await pausedOn(page, label);
    await playButton(page).click();
    await expect(playButton(page)).toHaveText('Pause');
    await recordStatuses(page);
    await change.click();
    await name.fill('Never kept');
    await page.goBack();
    await expect(name).toHaveCount(0);
    await expect(change).toBeFocused();
    await change.click();
    await name.press('Escape');
    await expect(name).toHaveCount(0);
    await expect(change).toBeFocused();
    await expect(heading(page)).toContainText(label);
    await expect(playButton(page)).toHaveText('Pause');
    expect(await recordedStatuses(page)).toEqual(['playing']);
  }
  // The next Back is the step before, as if no editor had been open.
  await page.goBack();
  await pausedOn(page, 'Doubles');
});
