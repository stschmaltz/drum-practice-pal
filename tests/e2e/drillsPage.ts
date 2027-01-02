/// <reference lib="dom" />
/** Locators and steps for the drills (Unit 33): the list and a drill's screen. */
import type { Page } from '@playwright/test';
import { expect, signIn, type E2eUser } from './auth';
import { playButton } from './playerPage';

export const DRILLS_PATH = '/practice/drills';
export const drillPath = (key: string) => `${DRILLS_PATH}/${key}`;

/** The drill the specs use: a bar or a few of sixteenths in 4/4, on the pad. */
export const PARADIDDLE = { key: 'single-paradiddle', name: 'Single paradiddle' } as const;

export const drillTitle = (page: Page, name: string) =>
  page.getByRole('heading', { level: 1, name, exact: true });
/** A drill's rows in the list: one under its group, and one more under "Lately". */
export const drillRows = (page: Page, name: string) =>
  page.getByRole('main').getByRole('link', { name: new RegExp(`^${name} `) });
export const lately = (page: Page) => page.getByRole('region', { name: 'Lately' });
export const groupSelect = (page: Page) => page.getByRole('combobox', { name: 'Show' });
export const drillSearch = (page: Page) => page.getByRole('searchbox', { name: 'Search by name' });
export const drillBpm = (page: Page) => page.getByTestId('free-bpm');
export const hearIt = (page: Page) => page.getByRole('button', { name: 'Hear it' });
export const lastTimeLine = (page: Page) => page.getByTestId('drill-last-time');
export const drillTodayLine = (page: Page) => page.getByTestId('drill-today');
export const backing = (page: Page) => page.getByRole('combobox', { name: 'Backing' });
export const bandDrums = (page: Page) => page.getByRole('button', { name: 'Band drums' });
export const backingVolume = (page: Page) => page.getByRole('slider', { name: 'Backing volume' });
export const drillBar = (page: Page) => page.getByTestId('drill-bar');

/** Signs in on a drill and waits for its sounds: Play is on once it can start. */
export async function openDrill(page: Page, user: E2eUser, key: string = PARADIDDLE.key) {
  await signIn(page, user, drillPath(key));
  await drillReady(page);
}

/** The drill on show can be played, and its notation is drawn. */
export async function drillReady(page: Page) {
  await expect(playButton(page)).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('score-viewport').locator('svg').first()).toBeVisible();
}

type EarWindow = Window & { __clicks?: number[] };

/**
 * Hears the page from its next load on: whatever is connected to an audio
 * context's output also goes to an audio worklet of the test's own, which
 * notes the moment of each click's attack on the context's clock, to the
 * sample. So it measures what was really played, not what alphaTab says of it
 * (its position runs on through the loop's seam). Read it with `clicksHeard`.
 */
export async function hearClicks(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const clicks: number[] = [];
    (window as unknown as EarWindow).__clicks = clicks;
    // 120 ms after an attack nothing is one: a click rings, and its ring is not another.
    const ear = `registerProcessor('test-ear', class extends AudioWorkletProcessor {
      last = -Infinity;
      process([input]) {
        const samples = input[0] ?? [];
        for (let i = 0; i < samples.length; i++) {
          const at = currentFrame + i;
          if (Math.abs(samples[i]) < 0.12 || at - this.last < sampleRate * 0.12) continue;
          this.last = at;
          this.port.postMessage((at / sampleRate) * 1000);
        }
        return true;
      }
    });`;
    const url = URL.createObjectURL(new Blob([ear], { type: 'text/javascript' }));
    const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => unknown;
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      if (args[0] instanceof AudioDestinationNode) {
        void this.context.audioWorklet.addModule(url).then(() => {
          const node = new AudioWorkletNode(this.context, 'test-ear');
          node.port.onmessage = (event) => clicks.push(event.data as number);
          connect.call(this, node);
        });
      }
      return connect.apply(this, args);
    } as typeof AudioNode.prototype.connect;
  });
}

/** The moment of every click heard so far, in ms on the audio clock. */
export const clicksHeard = (page: Page): Promise<number[]> =>
  page.evaluate(() => (window as unknown as EarWindow).__clicks ?? []);

/** Sets the drill's BPM by typing it. */
export async function setDrillBpm(page: Page, bpm: number): Promise<void> {
  await page.getByRole('button', { name: /^Type a tempo/ }).click();
  await page.getByRole('textbox', { name: 'BPM' }).fill(String(bpm));
  await page.keyboard.press('Enter');
  await expect(drillBpm(page)).toHaveText(String(bpm));
}

/**
 * Moves playback to a beat of everything that is played, every round of it
 * counted, and forgets the clicks heard before: how a seam minutes away is
 * heard in seconds. No control does this (a tap goes to a bar of the first
 * round), so it asks the service's own engine, which the page keeps private.
 */
export async function jumpToBeat(page: Page, beat: number): Promise<void> {
  await page.evaluate(async (tick) => {
    const { __drumPalPlayer: player } = window as unknown as {
      __drumPalPlayer: { engine: { seek(tick: number): void } };
    };
    player.engine.seek(tick);
    // What was already on its way to the speakers.
    await new Promise((resolve) => setTimeout(resolve, 100));
    (window as unknown as EarWindow).__clicks!.length = 0;
  }, beat * 960);
}
