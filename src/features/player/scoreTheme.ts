/**
 * The score's colours and size, for alphaTab's rendering settings. alphaTab
 * draws into its own SVG and takes colours as values, not CSS variables, so
 * these repeat the `--color-score-*` tokens in `src/index.css`;
 * tests/unit/designTokens.test.ts fails if the two drift.
 */
export const SCORE_COLORS = {
  paper: '#fbf8f2',
  ink: '#1b1e26',
  muted: '#5b6272',
  accent: '#c2410c',
} as const;

/**
 * alphaTab's `display.resources` colours: notes, rests and clefs in ink,
 * staff lines and bar lines a step lighter so the notes stand out, bar numbers
 * in the accent so a bar is easy to find when picking a loop.
 */
export const SCORE_RESOURCES = {
  mainGlyphColor: SCORE_COLORS.ink,
  secondaryGlyphColor: SCORE_COLORS.muted,
  scoreInfoColor: SCORE_COLORS.ink,
  staffLineColor: SCORE_COLORS.muted,
  barSeparatorColor: SCORE_COLORS.ink,
  barNumberColor: SCORE_COLORS.accent,
} as const;

/**
 * alphaTab's `display.scale` for a song. Left at its default: at 1.15 taps in
 * the phone's horizontal layout missed their bar (12 Build). In page layout,
 * where exercises are scaled (`exerciseScale`), alphaTab's bounds are page
 * pixels at every scale and taps, highlight, cursor and scroll all land (33
 * QA fix round 1). Horizontal layout has not been tried again since; see Unit
 * 13's carried forward list.
 */
export const NOTATION_SCALE = 1;

/**
 * The sticking under an exercise's notes (alphaTab's lyrics). Its own font for
 * them is a 12 px serif italic, whose capitals are some 1.3 mm tall on a phone
 * on a stand (33 QA). Upright and bold reads from further away, and 15 px is
 * the most that leaves air between sixteen letters in a phone's line. It grows
 * with the notation (`exerciseScale`).
 */
export const STICKING_FONT = { families: ['Arial', 'sans-serif'], sizePx: 15 } as const;

/** The width sixteen notes and their letters need at scale 1: a phone's score box. */
const SCALE_ONE_WIDTH_PX = 350;
/** The height of two lines at scale 1, paper included. */
const SCALE_ONE_TWO_LINES_PX = 187;
const LARGEST_SCALE = 2;
/** Sizes go up in quarters, so a window dragged wider isn't drawn again at every pixel. */
const SCALE_STEP = 0.25;

/**
 * How large an exercise is drawn in a score box this wide, that can grow this
 * tall. As a phone draws it and no smaller, and from there as large as there
 * is room for: the longest line there is (a bar of sixteen sixteenths) still
 * fits, and so do two lines, or a phone on its side would turn a two-line
 * drill at every bar with nothing ahead to read. Half as large again on a
 * tablet, twice on a laptop, which stands further from the throne.
 */
export function exerciseScale(boxWidth: number, boxMaxHeight = Infinity): number {
  const room = Math.min(boxWidth / SCALE_ONE_WIDTH_PX, boxMaxHeight / SCALE_ONE_TWO_LINES_PX);
  const fits = Math.min(LARGEST_SCALE, room);
  return Math.max(NOTATION_SCALE, Math.floor(fits / SCALE_STEP) * SCALE_STEP);
}
