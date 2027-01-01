import { expect, it } from 'vitest';
import { grooveFor } from '@/features/freePractice/backing';
import { makeRiff } from './riff';

it('gives each untimed pass its own identity over the same eight bars', () => {
  let counter = 0;
  const next = () => String(++counter);
  const plan = makeRiff(next);
  expect(plan.steps.map((s) => s.label)).toEqual(['Rock', 'Funk', 'Disco', 'Return']);
  expect(new Set([...plan.steps, ...makeRiff(next).steps].map((s) => s.id)).size).toBe(8);
  for (const step of plan.steps) {
    expect(step).toMatchObject({
      practiceId: null,
      minutes: null,
      suggestedBpm: null,
      grooveKey: 'funk',
      meter: { beatsPerBar: 4, beatUnit: 4 },
    });
    expect(step.cue).toContain('2 and 4');
  }
  expect(grooveFor('funk')).toMatchObject({ bars: 8, bpm: 96, meter: plan.steps[0]?.meter });
});
