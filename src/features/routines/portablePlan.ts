import { isPortableText as plain } from '@/lib/portableText';
import { offeredMeter } from '@/features/freePractice/clickScore';
import { isRecordingSource, type RecordingSource } from '@/features/recordings/songLinks';
import { drillOf } from '@/features/drills/catalogue';
import { FREE_BPM_MAX, FREE_BPM_MIN, isValidBarRange } from '@/lib/schema';
import type { RoutineStep } from './routine';
import {
  isGoneDrill,
  MAX_CUE,
  MAX_MINUTES,
  MAX_ROUTINE_NAME,
  MAX_STEPS,
  type SavedRoutine,
} from './savedRoutine';

export const MAX_PLAN_BYTES = 512 * 1024;
const MAX_ROUTINES = 100;
const MAX_BAR = 1_000_000;

export interface PortablePlan {
  version: 1;
  routines: PortableRoutine[];
}

export interface PortableRoutine {
  name: string;
  steps: PortableStep[];
}

export interface PortableStep {
  kind: 'click' | 'groove' | 'drill' | 'loop' | 'tab' | 'first' | 'recording';
  label: string;
  cue?: string;
  minutes?: number;
  targetKey?: string;
  beatsPerBar?: number;
  beatUnit?: number;
  suggestedBpm?: number;
  grooveKey?: string;
  drillKey?: string;
  startBar?: number;
  endBar?: number;
  source?: RecordingSource;
}

export class PortableError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function whole(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

// Labels and instructions are user text too. Never silently truncate or rewrite a coach's cue.
function key(value: unknown): value is string {
  return plain(value, 64) && /^[a-z][a-z0-9_-]*$/i.test(value);
}

const extraFields = {
  click: ['targetKey', 'beatsPerBar', 'beatUnit', 'suggestedBpm'],
  groove: ['targetKey', 'grooveKey'],
  // A drill is the app's own, so there is nothing of the drummer's to match it to.
  drill: ['drillKey', 'suggestedBpm'],
  tab: ['targetKey'],
  first: ['targetKey'],
  loop: ['targetKey', 'startBar', 'endBar'],
  recording: ['targetKey', 'source'],
} satisfies Record<PortableStep['kind'], string[]>;

function checkStep(step: unknown, where: string): asserts step is PortableStep {
  if (!record(step) || typeof step.kind !== 'string' || !Object.hasOwn(extraFields, step.kind))
    throw new PortableError(where + 'Choose a supported step kind.');
  const allowed = [
    'kind',
    'label',
    'cue',
    'minutes',
    ...extraFields[step.kind as PortableStep['kind']],
  ];
  if (Object.keys(step).some((k) => !allowed.includes(k)))
    throw new PortableError(where + 'Remove fields that do not belong to this kind of step.');
  if (!plain(step.label, 1024) || (step.cue !== undefined && !plain(step.cue, MAX_CUE, true)))
    throw new PortableError(
      where +
        'Use a plain label of up to 1,024 characters and a cue of up to 500. Remove links, IDs and tokens.',
    );
  if (step.minutes !== undefined && !whole(step.minutes, 1, MAX_MINUTES))
    throw new PortableError(where + 'Use 1 to 180 whole minutes or omit minutes.');
  if (step.targetKey !== undefined && !key(step.targetKey))
    throw new PortableError(where + 'Use a short file-local key starting with a letter.');
  const { beatsPerBar, beatUnit, suggestedBpm, startBar, endBar, source } = step;
  if (suggestedBpm !== undefined && !whole(suggestedBpm, FREE_BPM_MIN, FREE_BPM_MAX))
    throw new PortableError(where + 'Use a suggestion from 30 to 240 BPM or omit it.');
  switch (step.kind) {
    case 'click':
      if (
        typeof beatsPerBar !== 'number' ||
        typeof beatUnit !== 'number' ||
        !offeredMeter({ beatsPerBar, beatUnit })
      )
        throw new PortableError(where + 'Choose a supported click meter.');
      break;
    case 'drill':
      // Unlike a backing's key, there is nothing to replace yet: a mistyped one is put right now.
      if (typeof step.drillKey !== 'string' || !drillOf(step.drillKey))
        throw new PortableError(where + 'No drill in the app has this drillKey.');
      break;
    case 'groove':
      // An absent catalogue entry remains a visible, replaceable slot.
      if (!key(step.grooveKey)) throw new PortableError(where + 'Include a backing key.');
      break;
    case 'loop':
      if (
        (startBar !== undefined || endBar !== undefined) &&
        (typeof startBar !== 'number' ||
          typeof endBar !== 'number' ||
          !isValidBarRange(startBar, endBar, MAX_BAR))
      )
        throw new PortableError(where + 'Supply both bar numbers in order, from 1 to 1,000,000.');
      break;
    case 'recording':
      if (source !== undefined && (typeof source !== 'string' || !isRecordingSource(source)))
        throw new PortableError(where + 'Choose original or drumless.');
  }
}

function material(step: PortableStep) {
  switch (step.kind) {
    case 'click':
    case 'groove':
      return 'practice';
    case 'tab':
    case 'first':
      return 'song';
    default:
      return step.kind;
  }
}

function registerTarget(keys: Map<string, PortableStep>, step: PortableStep, where: string) {
  if (!step.targetKey) return;
  const other = keys.get(step.targetKey);
  if (
    other &&
    (material(step) !== material(other) ||
      (other.source && step.source && other.source !== step.source) ||
      (other.startBar &&
        step.startBar &&
        (other.startBar !== step.startBar || other.endBar !== step.endBar)))
  )
    throw new PortableError(
      where + 'This target key has conflicting materials. Use a separate key.',
    );
  // A later occurrence with no hint must not erase an earlier range or source.
  if (!other || step.source || step.startBar) keys.set(step.targetKey, step);
}

function checkSize(text: string) {
  if (text.length > MAX_PLAN_BYTES || new TextEncoder().encode(text).byteLength > MAX_PLAN_BYTES)
    throw new PortableError('Use a plan of at most 512 KiB.');
}

export function parsePortablePlan(text: string): PortablePlan {
  checkSize(text);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new PortableError('Choose a valid JSON plan.');
  }
  if (!record(value) || value.version !== 1) throw new PortableError('Choose a version 1 plan.');
  if (
    Object.keys(value).some((k) => k !== 'version' && k !== 'routines') ||
    !Array.isArray(value.routines) ||
    !whole(value.routines.length, 1, MAX_ROUTINES)
  )
    throw new PortableError('Include only version and 1 to 100 routines.');
  const keys = new Map<string, PortableStep>();
  const routines = value.routines.map((item: unknown, index: number) => {
    const prefix = 'Routine ' + (index + 1);
    if (
      !record(item) ||
      Object.keys(item).some((k) => k !== 'name' && k !== 'steps') ||
      !plain(item.name, MAX_ROUTINE_NAME) ||
      item.name.trim() !== item.name
    )
      throw new PortableError(
        prefix + '. Use a plain name of up to 120 characters and a steps list.',
      );
    if (!Array.isArray(item.steps) || !whole(item.steps.length, 1, MAX_STEPS))
      throw new PortableError(prefix + '. Include 1 to 100 steps.');
    const steps = item.steps.map((step: unknown, offset: number) => {
      const where = prefix + ', step ' + (offset + 1) + '. ';
      checkStep(step, where);
      registerTarget(keys, step, where);
      return step;
    });
    return { name: item.name, steps };
  });
  return { version: 1, routines };
}

// IDs are only used to group equal targets in memory. Missing targets have no
// surviving identity, so give each one its own slot even if labels happen to match.
function targetIdentity(step: RoutineStep) {
  // A drill the app no longer has is exported as an exercise to be matched or replaced.
  if (step.unavailable || isGoneDrill(step)) return Symbol();
  const song = step.song;
  if (!song) return step.practiceId ? 'practice:' + step.practiceId : undefined;
  if (song.kind === 'loop') return 'loop:' + song.loopId;
  if (song.kind === 'recording')
    return 'recording:' + song.linkId + ':' + song.videoId + ':' + song.kindName;
  return 'song:' + song.songId;
}

function portableStep(step: RoutineStep, keys: Map<string | symbol, string>): PortableStep {
  const gone = isGoneDrill(step);
  const own = step.drillKey && !gone ? 'drill' : step.grooveKey ? 'groove' : 'click';
  const kind = step.unavailable ?? step.song?.kind ?? own;
  const result: PortableStep = { kind, label: step.label };
  if (step.cue) result.cue = step.cue;
  if (step.minutes !== null) result.minutes = step.minutes;
  const identity = targetIdentity(step);
  if (identity) {
    const local = keys.get(identity) ?? 'item-' + (keys.size + 1);
    keys.set(identity, local);
    result.targetKey = local;
  }
  if (kind === 'click') {
    result.beatsPerBar = step.meter.beatsPerBar;
    result.beatUnit = step.meter.beatUnit;
  }
  if (kind === 'drill') result.drillKey = step.drillKey;
  if ((kind === 'click' || kind === 'drill') && step.suggestedBpm !== null)
    result.suggestedBpm = step.suggestedBpm;
  if (kind === 'groove' && step.grooveKey) result.grooveKey = step.grooveKey;
  if (step.song?.kind === 'recording') result.source = step.song.kindName;
  return result;
}

export function serializePortablePlan(plans: readonly SavedRoutine[]): string {
  if (!whole(plans.length, 1, MAX_ROUTINES)) throw new PortableError('Select 1 to 100 routines.');
  const keys = new Map<string | symbol, string>();
  const routines = plans.map(({ name, steps }) => ({
    name,
    steps: steps.map((step) => portableStep(step, keys)),
  }));
  const text = JSON.stringify({ version: 1, routines }, null, 2);
  parsePortablePlan(text);
  return text;
}
