/// <reference lib="dom" />
/**
 * Locators, steps and instruments for the Free practice page (Unit 23), used
 * by free-practice.spec.ts, free-practice-layout.spec.ts and the page's tests
 * in design.spec.ts and offline.spec.ts. In this order:
 * - the page's locators and the windows it is measured at;
 * - where its parts are (`placedParts`), for "nothing moves";
 * - its steps (`openFreePractice`, `startClick` / `stopClick`, `chooseMeter`,
 *   `typeBpm`, `shortIdleStop`, `refuseSessions`);
 * - what the click really did: its beats and their timing, what alphaTab told
 *   its synth, what the player reported as played, and the sound taken away;
 * - where the page's lines are drawn, as words (`drawnLines`).
 * What the database holds for a user is `freeSessionsOf` in practicePage.ts.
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
/**
 * What today's line reads for a session that began at `startedAt`: `counted`
 * while the page's clock is still on the local day the session began, and
 * nothing once it is on the next. The app counts a session on the day it
 * began, so a spec that plays across midnight, or moves the page's clock on
 * (a machine asleep for half an hour, run after 23:30), would otherwise fail
 * for the hour it ran at (23 Readability). Read from the page: its clock and
 * its zone are what the line goes by.
 */
export function todayLineFor(page: Page, startedAt: string, counted: string): Promise<string> {
  return page.evaluate(
    ([began, text]) => (new Date(began!).toDateString() === new Date().toDateString() ? text! : ''),
    [startedAt, counted],
  );
}

/** The line said in today's row while the click runs at volume 0. */
export const uncountedLine = (page: Page) => page.getByTestId('free-uncounted');
export const volumeSlider = (page: Page) =>
  metronome(page).getByRole('slider', { name: 'Metronome volume' });
export const soundsToggle = (page: Page) => metronome(page).getByText('Metronome sounds');
/** The opened sounds' fields: the box that runs on below the page's foot. */
export const soundsFields = (page: Page) => metronome(page).locator('details > div');
/** Inside them: the sound of every beat, and beat one's own. */
export const soundSelect = (page: Page) => metronome(page).getByLabel('Metronome sound');
export const beatOneSelect = (page: Page) => metronome(page).getByLabel('Beat one');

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

/** Presses Play and waits for the page to say the click runs. Its first sample can be a second later: wait for `shownBeat` where the sound matters. */
export async function startClick(page: Page): Promise<void> {
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
}

/** Presses Pause and waits for the page to say the click has stopped. */
export async function stopClick(page: Page): Promise<void> {
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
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

/**
 * From now on the server refuses every free session the page sends (a check
 * the row fails, 23514), so the session's row holds the tallest thing it can:
 * the card with "Try again".
 */
export const refuseSessions = (page: Page) =>
  page.route('**/rest/v1/free_sessions*', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({ code: '23514', message: 'refused', details: null, hint: null }),
    });
  });

/**
 * The meter's choices as they are drawn: each one's name, its width, and how
 * far it runs outside its track or the window (0 when it is inside both).
 */
export const meterSegments = (page: Page) =>
  page.evaluate(() => {
    const group = document.querySelector('section[aria-label="Metronome"] [role="radiogroup"]');
    if (!group) throw new Error('No meter on the page');
    const track = group.getBoundingClientRect();
    return Array.from(group.querySelectorAll('label')).map((label) => {
      const box = label.getBoundingClientRect();
      return {
        name: (label.textContent ?? '').trim(),
        width: Math.round(box.width),
        outside: Math.max(
          0,
          Math.round(box.right - track.right),
          Math.round(track.left - box.left),
          Math.round(box.right - document.documentElement.clientWidth),
        ),
      };
    });
  });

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

/** How many times a new MIDI has gone to the synth: once as the page opens, and once for each change of the metronome's sounds. */
export const midiLoads = async (page: Page) =>
  (await synthCommands(page)).filter((command) => command === 'alphaSynth.loadMidi').length;

interface SoundWindow {
  __audioContexts?: AudioContext[];
  __reports?: { at: number; seek: boolean }[];
  __drumPalPlayer?: {
    on(event: 'position', handler: (position: { seek?: boolean }) => void): () => void;
  };
}

/**
 * Keeps hold of every audio context the page makes from its next load on, so
 * a spec can take the sound away with `takeSoundAway` while the player goes
 * on saying it plays (23 Test round 2).
 */
export async function captureAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const contexts: AudioContext[] = [];
    (window as unknown as SoundWindow).__audioContexts = contexts;
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor(options?: AudioContextOptions) {
        super(options);
        contexts.push(this);
      }
    };
  });
}

/**
 * The system takes the sound, as a phone does for a call or a lock: every
 * audio context is suspended and asking for it back does nothing, so nothing
 * is played from here on though alphaTab still says it plays. Needs
 * `captureAudio` before the page loaded; throws if no context was running,
 * since silence that was never sound proves nothing.
 */
export async function takeSoundAway(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const contexts = (window as unknown as SoundWindow).__audioContexts ?? [];
    if (!contexts.some((context) => context.state === 'running')) {
      throw new Error('No audio context was running: there is no sound to take away');
    }
    await Promise.all(contexts.map((context) => context.suspend()));
    AudioContext.prototype.resume = () => Promise.resolve();
  });
}

/**
 * Records the moment of every position the player reports from now on (ms on
 * the page's clock), and whether it was reported for a move (`seek`) or for
 * samples played: the second kind is what free practice counts by. A new list
 * at each call. Read it with `soundReports`.
 */
export async function recordSoundReports(page: Page): Promise<void> {
  await page.evaluate(() => {
    const debug = window as unknown as SoundWindow;
    const player = debug.__drumPalPlayer;
    if (!player) throw new Error('No player on window.__drumPalPlayer');
    const reports: { at: number; seek: boolean }[] = [];
    debug.__reports = reports;
    player.on('position', ({ seek }) => {
      if (debug.__reports === reports) reports.push({ at: performance.now(), seek: seek === true });
    });
  });
}

export const soundReports = (page: Page) =>
  page.evaluate(() => (window as unknown as SoundWindow).__reports ?? []);

/** The reports that were for samples played, not for a move: the ones that prove sound. */
export const playedReports = async (page: Page) =>
  (await soundReports(page)).filter(({ seek }) => !seek);

/**
 * The longest stretch with no report of samples played, in ms, between
 * `fromMs` and `toMs` on the page's clock (`performance.now()`): from the
 * start of the window to its first report, and between each two after it.
 * Throws when there were none: a silence can't be measured from nothing.
 */
export async function longestSilenceMs(page: Page, fromMs: number, toMs: number): Promise<number> {
  const played = (await playedReports(page))
    .map(({ at }) => at)
    .filter((at) => at >= fromMs && at <= toMs);
  if (played.length === 0) throw new Error('Nothing was reported as played in that window');
  let longest = played[0]! - fromMs;
  for (let index = 1; index < played.length; index++) {
    longest = Math.max(longest, played[index]! - played[index - 1]!);
  }
  return longest;
}

/** `performance.now()` in the page: the clock `recordSoundReports` and `recordBeatTimes` write in. */
export const pageClock = (page: Page) => page.evaluate(() => performance.now());

/** What the page says: each line as the box its words are drawn in, or null while it says nothing. */
export type FreeLine = 'uncounted' | 'today' | 'idle' | 'notice';
export interface DrawnLines {
  lines: Record<FreeLine, (PlacedBox & { textLines: number }) | null>;
  /** The beat's marks, all of them as one box. */
  marks: PlacedBox;
  /** The level-one heading's own box: a pixel when it is left to screen readers. */
  heading: PlacedBox;
}

/**
 * Where the words of each of the page's lines are drawn, in page coordinates
 * like `placedParts`, read from the text's own line boxes: a line that is
 * longer than its row is measured as far as it runs. `notice` is whatever the
 * session's row holds (the kept-on-this-device line, or the refusal's card
 * with its button, measured as the card).
 */
export function drawnLines(page: Page): Promise<DrawnLines> {
  return page.evaluate(() => {
    const panel = document.querySelector('section[aria-label="Metronome"]');
    if (!panel) throw new Error('No metronome on the page');
    const placed = (rects: DOMRect[]) => ({
      top: Math.round(Math.min(...rects.map((rect) => rect.top)) + window.scrollY),
      bottom: Math.round(Math.max(...rects.map((rect) => rect.bottom)) + window.scrollY),
      left: Math.round(Math.min(...rects.map((rect) => rect.left)) + window.scrollX),
      right: Math.round(Math.max(...rects.map((rect) => rect.right)) + window.scrollX),
    });
    const words = (element: Element | null | undefined) => {
      if (!element || (element.textContent ?? '').trim() === '') return null;
      const range = document.createRange();
      range.selectNodeContents(element);
      const rects = Array.from(range.getClientRects()).filter(
        (rect) => rect.width > 1 && rect.height > 1,
      );
      if (rects.length === 0) return null;
      const tops = new Set(rects.map((rect) => Math.round(rect.top)));
      return { ...placed(rects), textLines: tops.size };
    };
    const rows = panel.querySelector('[data-testid="free-status"]')?.children;
    const card = rows?.[2]?.querySelector('[role="alert"]');
    const notice = card
      ? { ...placed([card.getBoundingClientRect()]), textLines: 0 }
      : words(rows?.[2]);
    const marks = Array.from(panel.querySelectorAll('[data-testid="beat-mark"]'));
    const heading = document.querySelector('h1');
    if (marks.length === 0 || !heading)
      throw new Error('The page draws no beat marks or no heading');
    return {
      lines: {
        uncounted: words(panel.querySelector('[data-testid="free-uncounted"]')),
        today: words(panel.querySelector('[data-testid="free-today"]')),
        // Its words, not the box of the paragraph they are in: one line of text is one line here.
        idle: words(panel.querySelector('[data-testid="idle-paused"] p')),
        notice,
      },
      marks: placed(marks.map((mark) => mark.getBoundingClientRect())),
      heading: placed([heading.getBoundingClientRect()]),
    };
  });
}

/** Whether two boxes share any pixel. */
export const boxesOverlap = (a: PlacedBox, b: PlacedBox) =>
  a.top < b.bottom && b.top < a.bottom && a.left < b.right && b.left < a.right;

/**
 * The page's text at another size, as a browser's own text-size setting gives
 * it (the root's font size; 100 puts it back). Media queries in rem follow
 * the browser's setting, not this, so the `tall` and `short` variants stay as
 * the window has them.
 */
export async function textSize(page: Page, percent: number): Promise<void> {
  await page.evaluate((size) => {
    document.documentElement.style.fontSize = size === 100 ? '' : `${size}%`;
    window.scrollTo(0, 0);
  }, percent);
}
