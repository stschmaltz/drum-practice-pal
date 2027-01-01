import { expect, it } from 'vitest';
import {
  editLoopPath,
  legacyLoopRedirect,
  libraryRedirect,
  loopPracticePath,
  newLoopPath,
  cameFromDrills,
  drillPath,
  drillsPath,
  DRILLS_PATH,
  fillsWindow,
  FREE_PRACTICE_PATH,
  FROM_DRILLS_STATE,
  showsScore,
  songPath,
  songPlayPath,
  songSourcePath,
} from './routes';

const SONG = '11111111-1111-4111-8111-111111111111';
const LOOP = '22222222-2222-4222-8222-222222222222';

it('builds the three levels under a song', () => {
  expect(songPath(SONG)).toBe(`/songs/${SONG}`);
  expect(songPlayPath(SONG)).toBe(`/songs/${SONG}/play`);
  expect(loopPracticePath(SONG, LOOP)).toBe(`/songs/${SONG}/loops/${LOOP}`);
  expect(newLoopPath(SONG)).toBe(`/songs/${SONG}/play?new=1`);
  expect(editLoopPath(SONG, LOOP)).toBe(`/songs/${SONG}/play?edit=${LOOP}`);
  expect(songSourcePath(SONG, 'drumless')).toBe(`/songs/${SONG}/play?source=drumless`);
});

it('sends an old ?loop= link to the loop’s practice screen', () => {
  expect(legacyLoopRedirect(SONG, new URLSearchParams(`loop=${LOOP}`))).toBe(
    loopPracticePath(SONG, LOOP),
  );
});

it.each([
  ['no parameter', SONG, ''],
  ['a loop id that isn’t one', SONG, 'loop=1%27%20or%201=1'],
  ['an empty loop id', SONG, 'loop='],
  ['a song id that isn’t one', 'nope', `loop=${LOOP}`],
])('ignores %s', (_case, songId, search) => {
  expect(legacyLoopRedirect(songId, new URLSearchParams(search))).toBeNull();
});

it('builds the drills’ paths under free practice (Unit 33)', () => {
  expect(DRILLS_PATH).toBe('/practice/drills');
  expect(drillPath('flam-tap')).toBe('/practice/drills/flam-tap');
  expect(drillPath('flam-tap', { group: 'flams' })).toBe('/practice/drills/flam-tap?group=flams');
  expect(drillPath('flam-tap', { group: null, query: 'flam & tap' })).toBe(
    '/practice/drills/flam-tap?q=flam+%26+tap',
  );
  expect(drillsPath({ group: 'flams', query: 'tap' })).toBe('/practice/drills?group=flams&q=tap');
  expect(drillsPath({ group: null, query: '' })).toBe(DRILLS_PATH);
  expect(drillsPath()).toBe(DRILLS_PATH);
});

it.each([
  [FROM_DRILLS_STATE, true],
  [null, false],
  ['drills', false],
  [{ show: 'signOutAnyway' }, false],
])('a drill with router state %j came from the list: %s', (state, came) => {
  expect(cameFromDrills(state)).toBe(came);
});

it('keeps the library’s search and sort on its way to the songs list', () => {
  expect(libraryRedirect('?q=fill&sort=added')).toBe('/?q=fill&sort=added');
  expect(libraryRedirect('')).toBe('/');
});

it.each([
  [songPlayPath(SONG), true],
  [`${songPlayPath(SONG)}/`, true],
  [loopPracticePath(SONG, LOOP), true],
  [songPath(SONG), false],
  ['/', false],
  ['/stats', false],
  ['/settings', false],
  [`${songPath(SONG)}/loops`, false],
  [drillPath('flam-tap'), true],
  [`${drillPath('flam-tap')}/`, true],
  [DRILLS_PATH, false],
  [`${DRILLS_PATH}/`, false],
  [FREE_PRACTICE_PATH, false],
])('%s draws the score: %s', (pathname, expected) => {
  expect(showsScore(pathname)).toBe(expected);
});

it.each([
  [FREE_PRACTICE_PATH, true],
  [`${FREE_PRACTICE_PATH}/`, true],
  ['/', false],
  ['/stats', false],
  ['/settings', false],
  [songPath(SONG), false],
  [songPlayPath(SONG), false],
  [loopPracticePath(SONG, LOOP), false],
  [DRILLS_PATH, false],
  [drillPath('flam-tap'), false],
])('%s is laid out as one window: %s', (pathname, expected) => {
  expect(fillsWindow(pathname)).toBe(expected);
});
