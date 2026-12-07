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
/** The line said in today's row while the click runs at volume 0. */
export const uncountedLine = (page: Page) => page.getByTestId('free-uncounted');
export const volumeSlider = (page: Page) =>
  metronome(page).getByRole('slider', { name: 'Metronome volume' });
export const soundsToggle = (page: Page) => metronome(page).getByText('Metronome sounds');

/** The windows the page must fit with nothing to scroll (23 QA issues 2 and 3), beside the three projects' own. */
export const ONE_WINDOW_SIZES = [
  [390, 664],
  [360, 640],
  [844, 390],
] as const;

/** Smaller still: these may scroll, with Play and the BPM in the window before any scroll. */
export const SMALL_WINDOW_SIZES = [
  [375, 553],
  [320, 568],
] as const;

export interface PlacedBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** What the page draws that must stay where it is: the controls, and the rows its lines arrive in. */
export type FreePart =
  | 'beat'
  | 'meter'
  | 'tempo'
  | 'bpm'
  | 'tap'
  | 'play'
  | 'volume'
  | 'sounds'
  | 'todayRow'
  | 'idleRow'
  | 'noticeRow';

export const FREE_CONTROLS: readonly FreePart[] = [
  'beat',
  'meter',
  'tempo',
  'bpm',
  'tap',
  'play',
  'volume',
  'sounds',
];
export const FREE_ROWS: readonly FreePart[] = ['todayRow', 'idleRow', 'noticeRow'];
export const FREE_PARTS: readonly FreePart[] = [...FREE_CONTROLS, ...FREE_ROWS];

/**
 * Where each part is in the window now, to the pixel, read in one go so a
 * scroll between two reads can't pass for a move. Throws for a part that
 * isn't drawn: a comparison of nothing with nothing proves nothing.
 */
export function placedParts(page: Page): Promise<Record<FreePart, PlacedBox>> {
  return page.evaluate(() => {
    const panel = document.querySelector('section[aria-label="Metronome"]');
    if (!panel) throw new Error('No metronome on the page');
    const rows = panel.querySelector('[data-testid="free-status"]')?.children;
    const button = (name: string) =>
      Array.from(panel.querySelectorAll('button')).find(
        (candidate) => (candidate.getAttribute('aria-label') ?? candidate.textContent) === name,
      );
    const parts: Record<string, Element | null | undefined> = {
      beat: panel.querySelector('[data-testid="beat-display"]'),
      meter: panel.querySelector('[role="radiogroup"]'),
      tempo: panel.querySelector('[role="group"][aria-label="Tempo"]'),
      bpm: panel.querySelector('[data-testid="free-bpm"]'),
      tap: button('Tap tempo'),
      play: button('Play') ?? button('Pause'),
      volume: panel.querySelector('input[type="range"]'),
      sounds: panel.querySelector('details > summary'),
      todayRow: rows?.[0],
      idleRow: rows?.[1],
      noticeRow: rows?.[2],
    };
    const placed: Record<string, { top: number; bottom: number; left: number; right: number }> = {};
    for (const [name, element] of Object.entries(parts)) {
      if (!element) throw new Error(`The page draws no ${name}`);
      const box = element.getBoundingClientRect();
      if (box.width === 0) throw new Error(`The ${name} has no box`);
      placed[name] = {
        top: Math.round(box.top + window.scrollY),
        bottom: Math.round(box.bottom + window.scrollY),
        left: Math.round(box.left + window.scrollX),
        right: Math.round(box.right + window.scrollX),
      };
    }
    return placed as Record<
      | 'beat'
      | 'meter'
      | 'tempo'
      | 'bpm'
      | 'tap'
      | 'play'
      | 'volume'
      | 'sounds'
      | 'todayRow'
      | 'idleRow'
      | 'noticeRow',
      { top: number; bottom: number; left: number; right: number }
    >;
  });
}

/** Only these parts of a reading, to compare what a change must leave alone. */
export function only(
  placed: Record<FreePart, PlacedBox>,
  parts: readonly FreePart[],
): Partial<Record<FreePart, PlacedBox>> {
  return Object.fromEntries(parts.map((part) => [part, placed[part]]));
}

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

/** Types a tempo into the BPM's own field (tap the BPM, type, Enter). */
export async function typeBpm(page: Page, text: string): Promise<void> {
  await metronome(page)
    .getByRole('button', { name: /^Type a tempo/ })
    .click();
  const field = metronome(page).getByRole('textbox', { name: 'BPM' });
  await field.fill(text);
  await field.press('Enter');
  await expect(field).toHaveCount(0);
}

interface BeatTimesWindow {
  __beatTimes?: number[];
  __beatTimesObserver?: MutationObserver;
}

/**
 * The moment of every change of beat from now on (ms on the page's clock), a
 * new list at each call: the gaps between them are how fast the click really
 * goes. Read them with `beatGapsMs`.
 */
export async function recordBeatTimes(page: Page): Promise<void> {
  await page.evaluate(() => {
    const display = document.querySelector('[data-testid="beat-display"]');
    if (!display) throw new Error('No beat display on the page');
    const record = window as unknown as BeatTimesWindow;
    record.__beatTimesObserver?.disconnect();
    const times: number[] = [];
    record.__beatTimes = times;
    let last = display.getAttribute('data-beat') ?? '';
    record.__beatTimesObserver = new MutationObserver(() => {
      const beat = display.getAttribute('data-beat') ?? '';
      if (beat === last) return;
      last = beat;
      if (beat !== '') times.push(performance.now());
    });
    record.__beatTimesObserver.observe(display, {
      attributes: true,
      attributeFilter: ['data-beat'],
    });
  });
}

/** The gaps between the beats recorded since `recordBeatTimes`, in ms, in order. */
export const beatGapsMs = (page: Page) =>
  page.evaluate(() => {
    const times = (window as unknown as BeatTimesWindow).__beatTimes ?? [];
    return times.slice(1).map((time, index) => time - times[index]!);
  });

interface SynthCommandsWindow {
  __synthCommands?: string[];
}

/**
 * Records, from the page's next load on, every command alphaTab posts to its
 * synth worker (`alphaSynth.loadMidi`, `alphaSynth.play`…), in order. These
 * names are alphaTab's internals: a spec that reads them first asserts
 * something it must have recorded (the first `loadMidi`), so an empty log
 * fails rather than passes.
 */
export async function recordSynthCommands(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const commands: string[] = [];
    (window as unknown as SynthCommandsWindow).__synthCommands = commands;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      const cmd = (args[0] as { cmd?: unknown } | null)?.cmd;
      // The audio output's own traffic (sample requests, several a second) is left out.
      if (
        typeof cmd === 'string' &&
        cmd.startsWith('alphaSynth.') &&
        !cmd.startsWith('alphaSynth.output.')
      ) {
        commands.push(cmd);
      }
      return (post as (...postArgs: unknown[]) => void).apply(this, args);
    } as typeof Worker.prototype.postMessage;
  });
}

export const synthCommands = (page: Page) =>
  page.evaluate(() => (window as unknown as SynthCommandsWindow).__synthCommands ?? []);
