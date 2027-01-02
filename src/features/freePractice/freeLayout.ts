/**
 * The Free practice page's layout (Unit 23, QA fix round 1), in one place
 * because the page and its panel must agree: the page is one window
 * (`fillsWindow` in src/lib/routes.ts), and it fits only while every gap and
 * every reserved row is what was measured.
 *
 * The windows it is measured at (`tests/e2e/design.spec.ts`): no scrolling at
 * 390 x 844, 390 x 664 (an iPhone's browser with its bars on show), 360 x 640
 * and 844 x 390, nor offline at 390 x 844; at 375 x 553 and 320 x 568 it may
 * scroll, with Play and the BPM in the window before any scroll.
 */

/**
 * The gap between the page's blocks: 4 px, and wider only in a `tall` window
 * (8 px on a phone, 16 px from 768 px). The base is the tight one, so a
 * window without height to spare needs no override.
 */
export const stackGapClass = 'gap-1 tall:max-md:gap-2 tall:md:gap-4';

/**
 * The rows the page speaks in, there from the first render and filled in
 * later, so a line that arrives moves nothing: today's line (or, in its
 * place, that silent time isn't counted), the pause nobody pressed, and what
 * became of a session that couldn't be sent. Fixed tracks: a line of text
 * each, two for the session's (its words wrap on a phone). What is longer
 * than its track overflows downward and pushes nothing; the session's is
 * last because it can be tallest (a refusal with "Try again").
 *
 * In a short window (a phone on its side) the rows sit under the controls,
 * and there is width where there is no height: today's line and the pause
 * share a row (they are never both long, and the silent line is only said
 * while the click runs, when nothing has paused), over the session's.
 */
const statusRowsBase =
  'grid shrink-0 text-sm short:grid-cols-[2fr_3fr] short:grid-rows-[repeat(2,1.25rem)] short:gap-x-6';
export const statusRowsClass = `${statusRowsBase} grid-rows-[1.25rem_1.25rem_2.5rem]`;

/**
 * During a routine the rows sit under Play with the mixer right after them, so there is
 * no room to overflow into: a refused session's card grows its row instead.
 */
export const stepStatusRowsClass = `${statusRowsBase} grid-rows-[1.25rem_1.25rem_minmax(2.5rem,auto)]`;

// Landscape phones need a grid to fit the metronome. The workspace remains a
// scrolling list. On wide screens a running step sits alongside the controls.
export function metronomeLayout({ editing, hasRun }: { editing: boolean; hasRun: boolean }) {
  const landscape = editing ? '' : 'short:grid short:items-center';
  const desktop = hasRun
    ? 'xl:tall:grid xl:tall:flex-none xl:tall:grid-cols-2 xl:tall:gap-x-8 xl:tall:gap-y-4'
    : '';
  // On a tall stand the controls otherwise collect at the very bottom.
  // Reserve only surplus height so the offline banner can still fit.
  const stand = !editing && !hasRun ? 'md:pb-[clamp(0px,calc(100dvh-60rem),16rem)]' : '';
  return `flex flex-1 flex-col ${stackGapClass} short:flex-none short:grid-cols-2 short:gap-x-6 short:gap-y-0.5 ${landscape} ${desktop} ${stand}`;
}
