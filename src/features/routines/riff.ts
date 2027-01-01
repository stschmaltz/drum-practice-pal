import { DEFAULT_FREE_METER } from '@/features/freePractice/clickScore';
import type { RoutineWrite } from './savedRoutine';

export const RIFF_TITLE = 'One riff, three feels';
export const RIFF_SUMMARY = 'Play rock, funk and disco over the same band. Nothing to set up.';
const passes = [
  ['Rock', 'Kick on 1 and 3. Change only when ready.'],
  ['Funk', 'Kick on 1, the & of 2 and 3. Quiet snare on the a of 3.'],
  ['Disco', 'Kick on all four beats. Accent offbeat hats.'],
  ['Return', 'Pick your favourite. Lift the chorus without speeding up.'],
] as const;

export function makeRiff(nextId: () => string): RoutineWrite {
  return {
    id: nextId(),
    writeId: nextId(),
    revision: 0,
    name: RIFF_TITLE,
    steps: passes.map(([label, instruction]) => ({
      id: nextId(),
      label,
      practiceId: null,
      grooveKey: 'funk',
      meter: DEFAULT_FREE_METER,
      suggestedBpm: null,
      minutes: null,
      cue: 'Snare on 2 and 4. ' + instruction,
    })),
  };
}
