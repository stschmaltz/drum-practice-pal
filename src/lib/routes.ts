/**
 * Builders for in-app paths. The route table is in src/App.tsx. Three levels
 * (Unit 16): Songs (`/`), a song's overview, then practising one loop or
 * playing the whole song.
 */
import { isUuid } from './randomUuid';

export const SONGS_PATH = '/';
/** Free practice (Unit 23): practice with no song. One page, a zone its tools are panels of. */
export const FREE_PRACTICE_PATH = '/practice';
/** The drills (Unit 33), a level below free practice: the list, then one drill. */
export const DRILLS_PATH = `${FREE_PRACTICE_PATH}/drills`;
export const STATS_PATH = '/stats';
export const SETTINGS_PATH = '/settings';

/**
 * Router state on the sidebar's "Sign out anyway, in Settings": the link's
 * target is the Settings page's own "Sign out anyway", at the foot of the
 * page, which takes focus and comes on screen for it (SignOutButton). State,
 * not a fragment: nothing of it is in the address, or in a `?next=` made of it.
 */
export const SIGN_OUT_ANYWAY_STATE = { show: 'signOutAnyway' } as const;

export function asksForSignOutAnyway(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    (state as { show?: unknown }).show === SIGN_OUT_ANYWAY_STATE.show
  );
}

/** The query parameters the list of drills keeps its group filter and its search in. */
export const DRILL_GROUP_PARAM = 'group';
export const DRILL_SEARCH_PARAM = 'q';

/** What the list of drills is showing: one group (null for all), and a search. */
export interface DrillsShown {
  group?: string | null;
  query?: string;
}

function drillsSearch({ group = null, query = '' }: DrillsShown): string {
  const params = new URLSearchParams();
  if (group !== null) params.set(DRILL_GROUP_PARAM, group);
  if (query !== '') params.set(DRILL_SEARCH_PARAM, query);
  const search = params.toString();
  return search === '' ? '' : `?${search}`;
}

/** The list of drills, showing that. */
export const drillsPath = (shown: DrillsShown = {}) => `${DRILLS_PATH}${drillsSearch(shown)}`;

/**
 * One drill, by its key in the catalogue. `from` is what the list was
 * showing, carried along so the way back is to the same list.
 */
export const drillPath = (drillKey: string, from: DrillsShown = {}) =>
  `${DRILLS_PATH}/${drillKey}${drillsSearch(from)}`;

/**
 * Router state on a drill opened from the list: the browser's last entry is
 * then the list as it was left, so the way back is the browser's own Back,
 * which also finds the place in it (33 QA issue 6).
 */
export const FROM_DRILLS_STATE = { from: 'drills' } as const;

export function cameFromDrills(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    (state as { from?: unknown }).from === FROM_DRILLS_STATE.from
  );
}

/** A song's overview: its loops and how far each has come. Loads no player. */
export const songPath = (songId: string) => `/songs/${songId}`;

/** Jam mode: the whole song in the player. */
export const songPlayPath = (songId: string) => `${songPath(songId)}/play`;

export const FIRST_LISTEN_PARAM = 'listen';
export const firstListenPath = (songId: string) =>
  `${songPlayPath(songId)}?${FIRST_LISTEN_PARAM}=1`;

/** The query parameter that opens the play screen on one of the song's recordings (Unit 14). */
export const SOURCE_PARAM = 'source';

/** The play screen with a recording's video over the tab: `source` is 'original' or 'drumless'. */
export const songSourcePath = (songId: string, source: string) =>
  `${songPlayPath(songId)}?${SOURCE_PARAM}=${source}`;

/** The query parameters the jam page reads to open the loop form for a new loop or an edit. */
export const NEW_LOOP_PARAM = 'new';
export const EDIT_LOOP_PARAM = 'edit';

/** Jam mode with the loop form open for a new loop; the save goes on to its practice screen. */
export const newLoopPath = (songId: string) => `${songPlayPath(songId)}?${NEW_LOOP_PARAM}=1`;

/** Jam mode with the loop form open on one loop; the save goes back to the song. */
export const editLoopPath = (songId: string, loopId: string) =>
  `${songPlayPath(songId)}?${EDIT_LOOP_PARAM}=${loopId}`;

/** The practice screen: one loop, at its saved speed, ready for Play. */
export const loopPracticePath = (songId: string, loopId: string) =>
  `${songPath(songId)}/loops/${loopId}`;

/** The query parameter earlier builds used to open a song on a loop (`/songs/:id?loop=<id>`). */
export const LEGACY_LOOP_PARAM = 'loop';

/**
 * Where a link from an earlier build goes: `/songs/:id?loop=<id>` is now the
 * loop's practice screen. Null when the parameter is missing or isn't an id.
 */
export function legacyLoopRedirect(songId: string, params: URLSearchParams): string | null {
  const loopId = params.get(LEGACY_LOOP_PARAM);
  return loopId !== null && isUuid(loopId) && isUuid(songId)
    ? loopPracticePath(songId, loopId)
    : null;
}

/** `/library` from earlier builds: the songs list, with its search and sort kept. */
export const libraryRedirect = (search: string) => `${SONGS_PATH}${search}`;

/**
 * Whether a path is a screen that draws the score (the whole song, a loop's
 * practice screen or a drill). Those take the whole width beside the sidebar; other
 * pages, the song's overview included, keep a readable line length.
 */
export function showsScore(pathname: string): boolean {
  return (
    /^\/songs\/[^/]+\/(play|loops\/[^/]+)\/?$/.test(pathname) ||
    /^\/practice\/drills\/[^/]+\/?$/.test(pathname)
  );
}

/**
 * Whether the page offers the way back to a routine that was left (Unit 37a). Not a page
 * that plays: its first sight is its own Play, and Free practice has Resume.
 */
export function offersRoutine(pathname: string): boolean {
  return pathname !== FREE_PRACTICE_PATH && !showsScore(pathname) && !fillsWindow(pathname);
}

/**
 * Whether the screen at this path is laid out as one window (Free practice,
 * Unit 23): it is as tall as the window less whatever the app puts above it,
 * with its controls at the window's foot. So the app's banner, when it comes,
 * takes its room from the screen's spare height and moves no control.
 */
export function fillsWindow(pathname: string): boolean {
  return pathname === FREE_PRACTICE_PATH || pathname === `${FREE_PRACTICE_PATH}/`;
}
