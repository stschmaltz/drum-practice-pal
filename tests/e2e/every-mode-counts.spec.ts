import type { Page } from '@playwright/test';
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { expect, test } from './auth';
import { backing, drillPath, drillReady, PARADIDDLE } from './drillsPage';
import { openFreePractice } from './freePracticePage';
import { openSongOverview, playButton, uploadFixture } from './playerPage';
import {
  addLoops,
  freeSessionsOf,
  navLink,
  openPractice,
  sessionsOf,
  shortSessions,
  songSessionsOf,
} from './practicePage';
import { gotoSource, saveRecordings, stubServices, videoStub, WATCH_URL } from './recordingsPage';

const admin = createAdminClient();
const DRUMLESS_URL = 'https://www.youtube.com/watch?v=aBcDeFgHiJk';
const PLAY_MS = 5_000;
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

/** Plays until `PLAY_MS` has sounded, and gives the time Pause was on show. */
async function play(page: Page) {
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  const began = Date.now();
  await page.waitForTimeout(PLAY_MS);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  return Date.now() - began;
}

// A new way to practise joins this list: a mode that plays and saves nothing is time the
// drummer is never given, and no other test looks at all of them together.
test('every way of practising saves the time it was played, once and under its own kind @one-size', async ({
  page,
  context,
  user,
}) => {
  test.setTimeout(270_000);
  await shortSessions(page, 2);
  await stubServices(context);

  /** Every session the user has, as what it says was practised. */
  async function saved() {
    const { data: extra, error } = await admin
      .from('free_sessions')
      .select('id, groove, practice_id')
      .eq('user_id', user.id);
    if (error) throw error;
    const free = (await freeSessionsOf(user)).map((row) => {
      const more = extra.find((each) => each.id === row.id);
      const what = row.drill
        ? 'drill'
        : [more?.practice_id ? 'named' : 'unnamed', more?.groove ? 'backing' : 'click'].join(' ');
      return { id: row.id, what, seconds: row.duration_seconds };
    });
    const songs = (await songSessionsOf(user)).map((row) => ({
      id: row.id,
      what: row.source,
      seconds: row.duration_seconds,
    }));
    const loops = (await sessionsOf(user)).map((row) => ({
      id: row.id,
      what: 'loop',
      seconds: row.duration_seconds,
    }));
    return [...free, ...songs, ...loops];
  }

  const seen = new Set<string>();
  const counted: string[] = [];
  async function expectSaved(mode: string, what: string, playedMs: number) {
    await expect
      .poll(async () => (await saved()).filter((row) => !seen.has(row.id)).length, {
        message: `${mode}: sessions saved`,
        timeout: 15_000,
      })
      .toBe(1);
    const row = (await saved()).find((each) => !seen.has(each.id))!;
    seen.add(row.id);
    counted.push(mode);
    expect(row.what, mode).toBe(what);
    expect(Math.abs(row.seconds - playedMs / 1000), `${mode}: ${row.seconds} s saved`).toBeLessThan(
      2,
    );
  }

  await test.step('free practice', async () => {
    await openFreePractice(page, user);
    await expectSaved('The click', 'unnamed click', await play(page));
    await press(page, 'New');
    await press(page, 'Double strokes');
    await expect(page.getByRole('button', { name: 'Double strokes', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectSaved('A named exercise', 'named click', await play(page));
    await page.getByLabel('Backing', { exact: true }).selectOption('rock');
    await expectSaved('A backing', 'named backing', await play(page));
    await page.goto(drillPath(PARADIDDLE.key));
    await drillReady(page);
    await expectSaved('A drill', 'drill', await play(page));
    await backing(page).selectOption('rock');
    await expectSaved('A drill with a backing', 'drill', await play(page));
  });

  await test.step('a song', async () => {
    await navLink(page, 'Songs').click();
    await uploadFixture(page, 'multi-track', 'Multi Track');
    await openSongOverview(page, 'Multi Track');
    await saveRecordings(page, 'Multi Track', { Original: WATCH_URL, Drumless: DRUMLESS_URL });
    await addLoops(user, [{ name: 'Verse', firstBar: 1, lastBar: 4 }]);
    const playPath = await page.evaluate(() => location.pathname + '/play');
    await page.reload();
    await openPractice(page, 'Verse');
    await expectSaved('A loop', 'loop', await play(page));
    await page.goto(playPath);
    await expectSaved('The whole tab', 'tab', await play(page));
    await page.goto(playPath + '?listen=1');
    await expectSaved('First listen', 'tab', await play(page));
    for (const source of ['original', 'drumless']) {
      await page.goto(playPath);
      await gotoSource(page, source);
      await videoStub(page).tapPlay();
      const began = Date.now();
      await page.waitForTimeout(PLAY_MS);
      await videoStub(page).pause();
      await expectSaved(`The ${source} recording`, source, Date.now() - began);
    }
  });

  await test.step('a routine', async () => {
    await page.goto('/practice');
    await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
    await press(page, 'Routines');
    await press(page, 'Try it: One riff, three feels');
    await expectSaved('One riff, three feels', 'unnamed backing', await play(page));
    await press(page, 'End');
    await press(page, 'Routines');
    await press(page, 'Add current');
    await press(page, 'Start');
    await expect(page.getByRole('region', { name: 'Current step' })).toBeVisible();
    await expectSaved('A routine step', 'unnamed backing', await play(page));
    await press(page, 'End');
    await press(page, 'Routines');
    await press(page, 'Remove');
    await press(page, 'Add drill');
    await page.getByRole('button', { name: /^Double stroke open roll/ }).click();
    await press(page, 'Start');
    await expect(page.getByRole('region', { name: 'Current step' })).toBeVisible();
    await drillReady(page);
    await expectSaved('A drill in a routine', 'drill', await play(page));
    await press(page, 'End');
  });

  expect(counted).toHaveLength(13);
  // Leaving the last screen ends whatever it still held. Once another has read the sessions
  // back, the database has those thirteen and no second row for any of them.
  await navLink(page, 'Stats').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Stats' })).toBeVisible();
  await page.waitForTimeout(2_000);
  expect((await saved()).map((row) => row.id).sort()).toEqual([...seen].sort());
});
