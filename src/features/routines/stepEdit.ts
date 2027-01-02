/** Changing a step while it is played: what a swap sets and fills in, as pure rules. */
import { grooveFor } from '@/features/freePractice/backing';
import { offeredMeter, type FreeMeter } from '@/features/freePractice/clickScore';
import { matchingPractice, type FreePractice } from '@/features/freePractice/freePractices';
import { DRILLS } from '@/features/drills/catalogue';
import type { Drill } from '@/features/drills/drill';
import { searchDrills } from '@/features/drills/drillList';
import { foldText } from '@/lib/foldText';
import { hasEveryWord, searchWords } from '@/lib/textSearch';
import type { RoutineStep } from './routine';
import type { SongTarget } from './songStep';
import type { NewPractice } from './stepChanges';

/** What the drummer reads on a step, and can rewrite without touching what it plays. */
export type StepWords = Pick<RoutineStep, 'label' | 'cue' | 'minutes'>;

/** Another exercise or song for the step. Its own name is what the step shows until renamed. */
export interface Swap {
  name: string;
  fields: Partial<Omit<RoutineStep, 'id' | 'label' | 'cue' | 'minutes' | 'ownLabel'>>;
  /** What the name and instruction become in the editor. */
  label: string;
  cue: string;
  create?: NewPractice;
}

export interface StepEdit {
  words: StepWords;
  swap: Swap | null;
}

/**
 * The step with the edit on it. Made from the step as it stands at the press: the name of
 * its exercise can have arrived since the editor was opened.
 */
export function applyEdit(step: RoutineStep, { words, swap }: StepEdit): RoutineStep {
  const label = words.label.trim();
  const { ownLabel, ...rest } = step;
  const own = swap ? label !== swap.name : ownLabel || label !== step.label;
  return { ...rest, ...swap?.fields, ...words, label, ...(own && { ownLabel: true as const }) };
}

/** A step whose exercise or song was deleted is being matched to it again: its words still fit. */
const wordsAfter = (step: RoutineStep, label: string, cue: string) =>
  step.unavailable ? { label: step.label, cue: step.cue } : { label, cue };

const drillNamed = (name: string) =>
  DRILLS.find((drill) => drill.name.toLowerCase() === name.trim().toLowerCase());

/**
 * One of the drummer's exercises. The backing stays. On a click the meter is the one the
 * exercise was last played in, since its tempo means nothing in another.
 */
export function swapToPractice(
  step: RoutineStep,
  practice: FreePractice,
  lastMeter: FreeMeter | null,
): Swap {
  return {
    name: practice.name,
    fields: {
      practiceId: practice.id,
      unavailable: undefined,
      // A suggestion was for the exercise that has gone.
      ...(!step.unavailable && {
        suggestedBpm: null,
        capturedBpm: undefined,
        ...(!step.grooveKey && lastMeter && { meter: lastMeter }),
      }),
    },
    ...wordsAfter(step, practice.name, drillNamed(practice.name)?.how ?? ''),
  };
}

/** Whether a drill's bars fit the backing's: a bar of 2 goes twice into one of 4, a bar of 3 doesn't. */
export function fitsBacking(drill: Pick<Drill, 'beatsPerBar'>, grooveKey: string) {
  const meter = grooveFor(grooveKey)?.meter;
  return !!meter && meter.beatUnit === 4 && meter.beatsPerBar % drill.beatsPerBar === 0;
}

/** A drill, under the exercise that has its name or one to be made when the change is saved. */
export function swapToDrill(
  step: RoutineStep,
  drill: Drill,
  practices: readonly FreePractice[],
  newId: () => string,
): Swap {
  const named = matchingPractice(practices, drill.name);
  const keepsBacking = !!step.grooveKey && fitsBacking(drill, step.grooveKey);
  const meter = offeredMeter({ beatsPerBar: drill.beatsPerBar, beatUnit: 4 }) ?? step.meter;
  // A plan's own tempo and meter still stand for the step it lost the exercise of.
  const lost = step.unavailable === 'click';
  return {
    name: drill.name,
    fields: {
      practiceId: named?.id ?? null,
      unavailable: undefined,
      capturedBpm: undefined,
      ...(keepsBacking
        ? { suggestedBpm: null }
        : {
            grooveKey: null,
            suggestedBpm: (lost ? step.suggestedBpm : null) ?? drill.startBpm,
            meter: lost ? step.meter : meter,
          }),
    },
    ...wordsAfter(step, drill.name, drill.how),
    ...(!named && { create: { id: newId(), name: drill.name } }),
  };
}

/** Another song, loop or recording. An instruction about the same song still fits. */
export function swapToSong(step: RoutineStep, song: SongTarget, label: string): Swap {
  return {
    name: label,
    fields: {
      song,
      unavailable: undefined,
      practiceId: null,
      grooveKey: null,
      suggestedBpm: null,
      capturedBpm: undefined,
    },
    ...wordsAfter(step, label, step.song?.songId === song.songId ? step.cue : ''),
  };
}

/** The words of a name that say what it is, "doubles" and "double" alike. */
const stems = (name: string) =>
  new Set((foldText(name).match(/[a-z]{4,}/g) ?? []).map((word) => word.replace(/s$/, '')));

const CLOSEST = 8;

/** The groups of plain rudiments, as against the exercises built on them. */
const RUDIMENTS: readonly Drill['group'][] = ['rolls', 'diddles', 'flams', 'drags'];

/**
 * The drills whose names share a word with the step's: most swaps are for a near one. Each
 * word has its turn, plain rudiments first, so that "singles and doubles" leads to the roll
 * of each before anything made of them.
 */
function closestDrills(drills: readonly Drill[], label: string) {
  const plain = (drill: Drill) => RUDIMENTS.includes(drill.group);
  const ranked = [...drills.filter(plain), ...drills.filter((drill) => !plain(drill))];
  const turns = [...stems(label)].map((stem) =>
    ranked.filter((drill) => stems(drill.name).has(stem)),
  );
  const longest = Math.max(0, ...turns.map((found) => found.length));
  const inTurn = Array.from({ length: longest }, (_, i) => turns.map((found) => found[i])).flat();
  return [...new Set(inTurn)].filter((drill) => !!drill).slice(0, CLOSEST);
}

/**
 * What a step can be swapped for: the drummer's exercises as they come, then the drills.
 * Left out are the exercise it already is and a drill they have under its own name, which
 * would be the same choice twice. Before anything is typed, the drills like this step lead.
 */
export function swapChoices(
  step: Pick<RoutineStep, 'practiceId' | 'label'>,
  practices: readonly FreePractice[],
  query: string,
) {
  const words = searchWords(query);
  const drills = searchDrills(DRILLS, query).filter(
    (drill) => !matchingPractice(practices, drill.name),
  );
  const close = words.length ? [] : closestDrills(drills, step.label);
  return {
    practices: practices.filter(
      (practice) => practice.id !== step.practiceId && hasEveryWord(practice.name, words),
    ),
    close,
    drills: drills.filter((drill) => !close.includes(drill)),
  };
}
