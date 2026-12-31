/// <reference lib="dom" />
/** Locators and steps for the drills (Unit 26): the list and a drill's screen. */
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
export const drillBpm = (page: Page) => page.getByTestId('free-bpm');
export const hearIt = (page: Page) => page.getByRole('button', { name: 'Hear it' });
export const lastTimeLine = (page: Page) => page.getByTestId('drill-last-time');
export const startedLine = (page: Page) => page.getByTestId('drill-started');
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
