/**
 * Which backings a drill can be played with (Unit 38), and the one chosen last.
 * Pure but for that memory. The bands are Free practice's (`GROOVES`); how one
 * is joined to a drill is the player's business (`PlayerEngine.setBacking`).
 */
import { GROOVES, type Groove } from '@/features/freePractice/grooves/catalogue';
import { DEFAULT_SONG_VOLUME } from '@/features/player/playerOptions';
import type { Drill } from './drill';

/** Where in the beat a band's offbeat falls: halfway, or two thirds along when it swings. */
type Offbeat = 'even' | 'swung';

/** A note value in alphaTex, with what it is given after it: `.16 {tu 3 lyrics "R"}`. */
const NOTE_VALUE = /\.(\d+)\s*(?:\{([^}]*)\})?/g;

/**
 * Whether the notes of `tex` leave room for a band's offbeat: each beat they
 * divide has a place there. Sixteenths have one halfway and none two thirds
 * along, triplets the other way round, sextuplets both, and a beat cut in five
 * neither. Quarter notes and longer go with anything; so do grace notes, which
 * belong to the note after them.
 */
function hasOffbeat(tex: string, offbeat: Offbeat): boolean {
  for (const [, length, effects = ''] of tex.matchAll(NOTE_VALUE)) {
    if (/\bgr\b/.test(effects)) continue;
    const tuplet = Number(/\btu (\d+)/.exec(effects)?.[1] ?? 1);
    if (Number(length) <= 4 && tuplet === 1) continue;
    const triplets = tuplet === 3 || tuplet === 6;
    // Two triplets of sixteenths, or a sextuplet, are six to a beat: the third of them is halfway.
    const fits = offbeat === 'even' ? tuplet === 1 || (triplets && Number(length) >= 16) : triplets;
    if (!fits) return false;
  }
  return true;
}

const offbeatOf = (groove: Groove): Offbeat =>
  hasOffbeat(groove.alphaTex, 'even') ? 'even' : 'swung';

/**
 * Whether the drill's bars sit in the band's: a click is the same note in both,
 * every bar line of the drill is a beat the band's bar divides at (two bars of
 * 2/4 to one of 4/4), and a round of the drill is whole bars of the band, or
 * goes into one of them evenly.
 */
function hasSameBars(drill: Drill, { meter }: Groove): boolean {
  if (meter.beatUnit !== 4 || meter.beatsPerBar % drill.beatsPerBar !== 0) return false;
  const round = drill.bars.length * drill.beatsPerBar;
  return round % meter.beatsPerBar === 0 || meter.beatsPerBar % round === 0;
}

/**
 * The backings on offer under a drill, in the catalogue's order; none for a
 * drill in 3/4 or 5/4, or for one that changes between notes in twos and threes.
 * A band that swings under even sixteenths, or the other way round, pulls the
 * hands off the very spacing the drill is for, so it isn't offered.
 */
export function backingsFor(drill: Drill): Groove[] {
  return GROOVES.filter(
    (groove) =>
      hasSameBars(drill, groove) && drill.bars.every((bar) => hasOffbeat(bar, offbeatOf(groove))),
  );
}

/** What was chosen last, on any drill: offered again on the next one it fits. */
export interface BandChoice {
  /** The groove's key; null for none. */
  key: string | null;
  /** Its own drums are heard. Off until asked for: the drummer is playing over it. */
  drums: boolean;
  /** How loud it plays, 0 to 1. */
  volume: number;
}

const NOTHING_CHOSEN: BandChoice = { key: null, drums: false, volume: DEFAULT_SONG_VOLUME };

// Until the app is loaded again: a new day at the kit starts with the click alone.
let lastChoice = NOTHING_CHOSEN;

export function rememberBacking(choice: BandChoice): void {
  lastChoice = choice;
}

/** The last choice as far as this drill can take it. The memory keeps a band it can't. */
export function openingBacking(offered: readonly Groove[]): BandChoice {
  return offered.some((groove) => groove.key === lastChoice.key)
    ? lastChoice
    : { ...lastChoice, key: null };
}

/** For tests: as when the app has just been loaded. */
export function forgetBacking(): void {
  lastChoice = NOTHING_CHOSEN;
}
