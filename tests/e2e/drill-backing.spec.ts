/// <reference lib="dom" />
// Unit 38: a band under a drill. One MIDI holds the drill, the click and the
// band, so what is checked is what comes out of the page: the click through
// each band's seam, the band on the click's beats, and a drill that is still
// drawn, tapped and logged as itself.
import type { Page } from '@playwright/test';
import { GROOVES } from '../../src/features/freePractice/grooves/catalogue.ts';
import { expect, signIn, test } from './auth';
import {
  backing,
  backingVolume,
  bandDrums,
  clicksHeard,
  drillBpm,
  drillPath,
  drillReady,
  hearClicks,
  hearIt,
  jumpToBeat,
  openDrill,
  PARADIDDLE,
  setDrillBpm,
} from './drillsPage';
import { uncountedLine } from './freePracticePage';
import {
  barCursorBox,
  barNumber,
  boxOf,
  playButton,
  recordedStatuses,
  recordStatuses,
  scoreBox,
  viewport,
  visibleBottom,
} from './playerPage';
import { freeSessionCount, freeSessionsOf, shortSessions } from './practicePage';

/** The gap between each click and the next. */
const gapsOf = (clicks: readonly number[]) =>
  clicks.slice(1).map((at, index) => at - clicks[index]!);

const metronomeVolume = (page: Page) => page.getByRole('slider', { name: 'Metronome volume' });

/** The bands in the picker, by key. */
const offered = (page: Page) =>
  backing(page)
    .locator('option')
    .evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value).filter((key) => key !== ''),
    );

// Each drill is a round of a bar or two under a form of eight or twelve: what comes round is
// both seams at once. The flams of the second come before the beat, where a seam would show.
for (const { key, startBpm, bands } of [
  { key: PARADIDDLE.key, startBpm: 70, bands: ['rock', 'funk', 'pop', 'reggae', 'bossa'] },
  { key: 'flam-accent', startBpm: 60, bands: ['shuffle', 'swing'] },
]) {
  test(`the click under ${key} is even through the seam of every band it has, slow, at home and fast`, async ({
    page,
    user,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'nothing in it depends on the size');
    test.setTimeout(150_000);
    await hearClicks(page);
    await openDrill(page, user, key);
    expect(await offered(page)).toEqual(bands);
    await expect(drillBpm(page)).toHaveText(String(startBpm));
    await recordStatuses(page);
    for (const band of bands) {
      await backing(page).selectOption(band);
      // As much for the synth to play as ever, and too quiet for the ear, which is for the click.
      await backingVolume(page).fill('10');
      const form = GROOVES.find((groove) => groove.key === band)!.bars * 4;
      for (const bpm of [30, startBpm, 240]) {
        await setDrillBpm(page, bpm);
        if ((await playButton(page).textContent()) === 'Play') await playButton(page).click();
        await expect(playButton(page)).toHaveText('Pause');
        await jumpToBeat(page, form - 1.9);
        await expect
          .poll(async () => (await clicksHeard(page)).length, { timeout: 15_000 })
          .toBeGreaterThanOrEqual(3);
        // Into the form's first beat and out of it.
        for (const gap of gapsOf(await clicksHeard(page)).slice(0, 2)) {
          const off = Math.abs(gap - 60_000 / bpm);
          expect(off, `${key} with ${band} at ${bpm} BPM: a gap of ${gap} ms`).toBeLessThan(4);
        }
      }
    }
    // Every band and every tempo was live.
    expect((await recordedStatuses(page)).filter((status) => status !== 'ready')).toEqual([
      'playing',
    ]);
  });
}

test('the band plays on the click’s beats through its own seam, and after a live change of tempo too', async ({
  page,
  user,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'nothing in it depends on the size');
  await hearClicks(page);
  await openDrill(page, user);
  await backing(page).selectOption('rock');
  await bandDrums(page).click();
  await setDrillBpm(page, 100);
  await playButton(page).click();
  for (const bpm of [100, 130]) {
    await setDrillBpm(page, bpm);
    const beatMs = 60_000 / bpm;
    // The click alone, for where its beats are, two bars before the form of eight comes round.
    await backingVolume(page).fill('0');
    await metronomeVolume(page).fill('80');
    await jumpToBeat(page, 24.1);
    await expect.poll(async () => (await clicksHeard(page)).length).toBeGreaterThanOrEqual(5);
    const clicks = await clicksHeard(page);
    for (const gap of gapsOf(clicks)) expect(Math.abs(gap - beatMs)).toBeLessThan(4);
    // Then the band alone, going on from there: loud enough to hear its kit, not its bass.
    await metronomeVolume(page).fill('0');
    await backingVolume(page).fill('35');
    // A note already ringing is heard as one that starts now.
    await page.waitForTimeout(400);
    const from = await page.evaluate(
      () => (window as unknown as { __clicks: number[] }).__clicks.length,
    );
    await expect
      .poll(async () => (await clicksHeard(page)).length, { timeout: 15_000 })
      .toBeGreaterThanOrEqual(from + 16);
    const beats = (await clicksHeard(page))
      .slice(from)
      .map((heard) => (heard - clicks[0]!) / beatMs)
      .filter((beat) => Math.abs(beat - Math.round(beat)) * beatMs < 12)
      .map(Math.round);
    // Its kick and snare are on every beat of these bars. What is heard between them is the
    // hi-hat and a kick, or one still ringing.
    const eight = Array.from({ length: 8 }, (_, index) => beats[0]! + index);
    expect(beats.slice(0, 8), `at ${bpm} BPM`).toEqual(eight);
  }
});

test('a band comes and goes under a drill that is still itself: its bars, its taps, its session', async ({
  page,
  user,
}) => {
  test.setTimeout(60_000);
  await shortSessions(page, 2);
  await openDrill(page, user, 'four-on-a-hand');
  await recordStatuses(page);
  await backing(page).selectOption('rock');
  // At once: the sounds are being made again for the band.
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  for (const key of ['funk', 'bossa', '', 'pop']) await backing(page).selectOption(key);
  await hearIt(page).click();
  await bandDrums(page).click();
  await setDrillBpm(page, 200);
  // Two bars under a form of eight: the drill's own are all there is to be in.
  const seen = new Set<number>();
  for (let sample = 0; sample < 25; sample++) {
    seen.add(await barNumber(page));
    await page.waitForTimeout(150);
  }
  expect([...seen].sort()).toEqual([1, 2]);

  // A tap on its last bar, and the cursor is in that bar, in the drill's own drawing.
  await viewport(page).evaluate((box) => box.scrollIntoView({ block: 'end', behavior: 'instant' }));
  await setDrillBpm(page, 30);
  const letters = viewport(page)
    .locator('svg text')
    .filter({ hasText: /^[RL]$/ });
  const letter = await boxOf(letters.last(), 'the last letter');
  await page.mouse.click(letter.x + letter.width / 2, letter.y + letter.height / 2);
  await expect.poll(() => barNumber(page)).toBe(2);
  const cursor = await barCursorBox(page);
  expect(letter.x + letter.width / 2).toBeGreaterThanOrEqual(cursor.x);
  expect(letter.x + letter.width / 2).toBeLessThanOrEqual(cursor.x + cursor.width);

  // The click at 0 under a band is something to play to. With the band down too, nothing is.
  await metronomeVolume(page).fill('0');
  await hearIt(page).click();
  await expect(uncountedLine(page)).toHaveText('');
  await backingVolume(page).fill('0');
  await expect(uncountedLine(page)).toHaveText("All sound is off. This time isn't counted.");
  await playButton(page).click();
  // Another band at once, before the stop is answered: Pause is still what was asked for last.
  await backing(page).selectOption('rock');
  await expect(playButton(page)).toHaveText('Play');
  await page.waitForTimeout(700);
  expect(await recordedStatuses(page)).toEqual(['ready', 'playing', 'ready']);

  await freeSessionCount(user).toBe(1);
  expect((await freeSessionsOf(user))[0]).toMatchObject({
    drill: 'four-on-a-hand',
    groove: null,
    beats_per_bar: 4,
    beat_unit: 4,
  });

  // The next drill has the last choice, if it fits, and starts nothing.
  await page.getByRole('link', { name: /^Next drill/ }).click();
  await drillReady(page);
  await expect(backing(page)).toHaveValue('rock');
  await expect(playButton(page)).toHaveText('Play');
});

test('the band’s picker is in the window with the BPM, Play and the first bar, and a choice moves none of them', async ({
  page,
  user,
}, testInfo) => {
  await openDrill(page, user);
  const sizes: [number, number][] =
    testInfo.project.name === 'phone'
      ? [
          [390, 844],
          [390, 664],
          [844, 390],
          [320, 568],
        ]
      : [[page.viewportSize()!.width, page.viewportSize()!.height]];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    // The reader's own text size, a quarter up, at every size but the smallest's fold.
    for (const textSize of ['100%', '125%']) {
      await page.evaluate((size) => (document.documentElement.style.fontSize = size), textSize);
      const at = `${width} x ${height}, text at ${textSize}`;
      await backing(page).selectOption('');
      const parts = async () => ({
        picker: await boxOf(backing(page), 'Backing'),
        bpm: await boxOf(drillBpm(page), 'the BPM'),
        play: await boxOf(playButton(page), 'Play'),
        score: await scoreBox(page),
      });
      const before = await parts();
      const pageWidth = () => page.evaluate(() => document.documentElement.scrollWidth);
      const widthBefore = await pageWidth();
      await backing(page).selectOption('reggae');
      const drums = await boxOf(bandDrums(page), 'Band drums');
      // In the narrowest window with larger text the picker gives its drums some of its width.
      const picker = width < 360 ? expect.objectContaining({ y: before.picker.y }) : before.picker;
      expect(await parts(), at).toEqual({ ...before, picker });
      for (const box of [before.picker, drums]) {
        expect(box.height, at).toBeGreaterThanOrEqual(44);
        expect(box.width, at).toBeGreaterThanOrEqual(44);
        expect(box.x, at).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, at).toBeLessThanOrEqual(width);
      }
      // At 844 x 390 with larger text the band at the top is already wider than the window.
      expect(await pageWidth(), at).toBe(widthBefore);
      if (textSize === '100%') expect(widthBefore, at).toBeLessThanOrEqual(width);
      if (textSize !== '100%' || width < 390) continue;
      const bottom = await visibleBottom(page);
      for (const [what, box] of [
        ['Backing', before.picker],
        ['the BPM', before.bpm],
        ['Play', before.play],
      ] as const) {
        expect(box.y, `${what} at ${at}`).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, `${what} at ${at}`).toBeLessThanOrEqual(bottom);
      }
      await expect(async () => {
        const bar = await barCursorBox(page);
        expect(bar.y + bar.height, `the first bar at ${at}`).toBeLessThanOrEqual(bottom);
      }).toPass({ timeout: 5_000 });
    }
  }
});

test('a drill no band fits has no picker', async ({ page, user }) => {
  await signIn(page, user, drillPath('four-over-three'));
  await drillReady(page);
  await expect(backing(page)).toHaveCount(0);
});
