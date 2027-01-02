import { expect, it } from 'vitest';
import { importDuration, importSelection } from './importSelection';
import { prepareImport, type Binding } from './planImport';
import type { PortablePlan, PortableStep } from './portablePlan';

it('summarises planned time without counting untimed steps as minutes', () => {
  const tab: PortableStep = { kind: 'tab', label: 'Track' };
  expect(importDuration([tab])).toBe('1 step · 1 untimed');
  expect(importDuration([{ ...tab, minutes: 60 }, tab])).toBe('2 steps · 60 min · 1 untimed');
  expect(importDuration([{ ...tab, minutes: 135 }])).toBe('1 step · 2 hr · 15 min');
});

it('keeps original file positions and counts missing backings separately from a match', () => {
  const plan: PortablePlan = {
    version: 1,
    routines: [
      { name: 'Optional', steps: [{ kind: 'tab', label: 'First song' }] },
      {
        name: 'Solo',
        steps: [
          { kind: 'tab', label: 'Second song' },
          { kind: 'groove', label: 'Backbeat', grooveKey: 'unknown', targetKey: 'hands' },
        ],
      },
    ],
  };
  const choices = new Map<string, Binding>([
    ['Routine 2 step 1', { label: 'Song', song: { kind: 'tab', songId: 'second' } }],
    ['hands', { label: 'Hands', practiceId: 'hands-id' }],
  ]);
  const selected = new Set([1]);
  const { bindings, materials, open } = importSelection(plan, selected, choices);
  expect(materials.map(({ key }) => key)).toEqual(['Routine 2 step 1', 'hands']);
  expect(open).toEqual([0, 1]);
  expect(prepareImport(plan.routines, bindings, selected)[0]?.steps[0]?.song?.songId).toBe(
    'second',
  );
});

it('a newly selected source or first listen requires a new compatible match', () => {
  const plan: PortablePlan = {
    version: 1,
    routines: [
      {
        name: 'Open choice',
        steps: [
          { kind: 'recording', label: 'Track', targetKey: 'track' },
          { kind: 'tab', label: 'Chart', targetKey: 'chart' },
        ],
      },
      {
        name: 'Retest',
        steps: [
          { kind: 'recording', label: 'No drums', targetKey: 'track', source: 'drumless' },
          { kind: 'first', label: 'By ear', targetKey: 'chart' },
        ],
      },
    ],
  };
  const choices = new Map<string, Binding>([
    [
      'track',
      {
        label: 'Track',
        song: {
          kind: 'recording',
          songId: 'song',
          linkId: 'link',
          videoId: 'video',
          kindName: 'original',
        },
      },
    ],
    ['chart', { label: 'Chart', song: { kind: 'tab', songId: 'song' } }],
  ]);
  expect(importSelection(plan, new Set([0]), choices).totalOpen).toBe(0);
  const both = importSelection(plan, new Set([0, 1]), choices);
  expect(both.totalOpen).toBe(4);
  expect(both.bindings.size).toBe(0);
  expect(
    prepareImport(plan.routines, both.bindings)[1]?.steps.map((step) => step.unavailable),
  ).toEqual(['recording', 'first']);
  expect(importSelection(plan, new Set([0]), choices).totalOpen).toBe(0);
});
