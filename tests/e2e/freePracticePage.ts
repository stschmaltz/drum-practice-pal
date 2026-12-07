/// <reference lib="dom" />
/**
 * Locators and steps for the Free practice page (Unit 23), used by
 * free-practice.spec.ts: the metronome's controls, the beat display, and the
 * ways a spec shortens the idle stop. What the database holds for a user is
 * `freeSessionsOf` in practicePage.ts.
 */
import type { Page } from '@playwright/test';
import { expect, signIn, type E2eUser } from './auth';
import { playButton } from './playerPage';

export const FREE_PRACTICE_PATH = '/practice';

export const metronome = (page: Page) => page.getByRole('region', { name: 'Metronome' });
export const bpm = (page: Page) => page.getByTestId('free-bpm');
export const tempoStep = (
  page: Page,
  name: 'Slower by 5 BPM' | 'Slower by 1 BPM' | 'Faster by 1 BPM' | 'Faster by 5 BPM',
) => metronome(page).getByRole('button', { name });
export const tapButton = (page: Page) => metronome(page).getByRole('button', { name: 'Tap tempo' });
export const meterGroup = (page: Page) =>
  metronome(page).getByRole('radiogroup', { name: 'Meter' });
export const beatDisplay = (page: Page) => page.getByTestId('beat-display');
export const beatMarks = (page: Page) => page.getByTestId('beat-mark');
export const todayLine = (page: Page) => page.getByTestId('free-today');
export const idlePausedLine = (page: Page) => page.getByTestId('idle-paused');

/** The beat on show now: 1-based, or null while the click doesn't sound. */
export async function shownBeat(page: Page): Promise<number | null> {
  const beat = await beatDisplay(page).getAttribute('data-beat');
  return beat === null || beat === '' ? null : Number(beat);
}

/**
 * Chooses a meter by its radio, with no pointer hit-test (as `chooseCountIn`
 * does): the specs that use it are about what a change of meter does;
 * design.spec.ts is what says a segment can be tapped.
 */
export async function chooseMeter(page: Page, meter: string): Promise<void> {
  await meterGroup(page).getByRole('radio', { name: meter, exact: true }).dispatchEvent('click');
  await expect(meterGroup(page).locator('input:checked')).toHaveValue(meter);
}

/** Signs in on the Free practice page and waits for its sounds: Play is on once the click can start. */
export async function openFreePractice(page: Page, user: E2eUser): Promise<void> {
  await signIn(page, user, FREE_PRACTICE_PATH);
  await expect(playButton(page)).toBeEnabled({ timeout: 30_000 });
}

/**
 * Shortens the idle stop (an hour in the app) for this page, from its next
 * load on. `window.__drumPalFreeIdleMs` is read in dev and the e2e build only.
 */
export async function shortIdleStop(page: Page, ms: number): Promise<void> {
  await page.addInitScript((idleMs) => {
    (window as unknown as { __drumPalFreeIdleMs: number }).__drumPalFreeIdleMs = idleMs;
  }, ms);
}

/** Every beat the display goes through from now on, in order, each change once. Read it with `recordedBeats`. */
export async function recordBeats(page: Page): Promise<void> {
  await page.evaluate(() => {
    const display = document.querySelector('[data-testid="beat-display"]');
    if (!display) throw new Error('No beat display on the page');
    const beats: string[] = [];
    (window as unknown as { __beats: string[] }).__beats = beats;
    new MutationObserver(() => {
      const beat = display.getAttribute('data-beat') ?? '';
      if (beats.at(-1) !== beat) beats.push(beat);
    }).observe(display, { attributes: true, attributeFilter: ['data-beat'] });
  });
}

export const recordedBeats = (page: Page) =>
  page.evaluate(() => (window as unknown as { __beats?: string[] }).__beats ?? []);

/** Whether the page can be scrolled at all, either way: the page is one screen when it can't. */
export const pageOverflow = (page: Page) =>
  page.evaluate(() => {
    const root = document.documentElement;
    return {
      down: root.scrollHeight - window.innerHeight,
      across: root.scrollWidth - window.innerWidth,
    };
  });
