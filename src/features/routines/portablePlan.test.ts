import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_FREE_METER } from '@/features/freePractice/clickScore';
import { DRILLS } from '@/features/drills/catalogue';
import { importMaterials, prepareImport } from './planImport';
import type { RoutineStep } from './routine';
import { validatePlan } from './savedRoutine';
import {
  MAX_PLAN_BYTES,
  parsePortablePlan,
  serializePortablePlan,
  PortableError,
} from './portablePlan';

const sample = (name: string) => readFileSync('tests/fixtures/plans/' + name + '.json', 'utf8');
const click = { kind: 'click', label: 'Doubles', beatsPerBar: 4, beatUnit: 4 };
const routine = { name: 'Morning', steps: [click] };
const read = (...steps: unknown[]) =>
  parsePortablePlan(JSON.stringify({ version: 1, routines: [routine, { ...routine, steps }] }));
const step: RoutineStep = {
  id: 'private-step',
  label: 'Doubles',
  minutes: 5,
  cue: 'Stay quiet',
  practiceId: 'private-name',
  suggestedBpm: null,
  capturedBpm: 126,
  meter: DEFAULT_FREE_METER,
  grooveKey: null,
};
const plan = { id: 'private-routine', name: 'Warm up', revision: 9, steps: [step] };

describe('portable coaching plans', () => {
  it('parses the minimal example exactly as a coach would copy it', () => {
    const example = readFileSync('docs/portable-plan.md', 'utf8').split('```')[1]!.slice(4);
    const plan = parsePortablePlan(example);
    expect(plan.routines[0]!.steps.map((s) => s.kind)).toEqual(['click', 'groove']);
  });
  it('accepts the exact file limit and rejects a single additional byte', () => {
    const text = JSON.stringify({ version: 1, routines: [routine] });
    const exact = text.padEnd(MAX_PLAN_BYTES);
    expect(parsePortablePlan(exact).routines).toEqual([routine]);
    expect(() => parsePortablePlan(exact + ' ')).toThrow(PortableError);
  });
  it('loads the example as an hour and a short alternative without prescribing a tempo', () => {
    const { routines } = parsePortablePlan(sample('coaching-plan'));
    expect(routines.map((r) => r.steps.reduce((sum, s) => sum + (s.minutes ?? 0), 0))).toEqual([
      60, 20,
    ]);
    expect(routines[0]!.steps).toHaveLength(5);
    expect(routines[1]!.steps[1]!.targetKey).toEqual(routines[0]!.steps[3]!.targetKey);
    expect(routines.flatMap((r) => r.steps).every((s) => s.suggestedBpm === undefined)).toBe(true);
  });
  it('accepts literal text, a removed catalogue key, a common exercise and two uses of one song', () => {
    const steps = [
      {
        ...click,
        targetKey: 'shared',
        cue: '<strong>Solo</strong>, use the spare chart.\nIf ready, go up a little.',
      },
      { kind: 'groove', label: 'Old groove', grooveKey: 'retired', targetKey: 'shared' },
      { kind: 'tab', label: 'New song', targetKey: 'track' },
      { kind: 'first', label: 'Hear it', targetKey: 'track' },
    ];
    expect(read(...steps).routines[1]?.steps).toEqual(steps);
  });
  it('refuses malformed, oversized, unsupported and conflicting files', () => {
    for (const text of [
      '{',
      'null',
      '[]',
      '{"version":1,"routines":[]}',
      sample('unsupported-version'),
      sample('conflicting-key'),
      ' '.repeat(MAX_PLAN_BYTES) + '{}',
    ])
      expect(() => parsePortablePlan(text)).toThrow(PortableError);
    expect(() => parsePortablePlan(sample('conflicting-key'))).toThrow(/Routine 1, step 2/);
  });
  it('reports the position without echoing hostile values', () => {
    for (const bad of [
      null,
      {},
      { ...click, kind: 'private-kind' },
      { ...click, label: ' ' },
      { ...click, label: 'a'.repeat(1025) },
      { ...click, cue: 'a'.repeat(501) },
      { ...click, minutes: null },
      { ...click, minutes: 0 },
      { ...click, minutes: 181 },
      { ...click, minutes: 2.5 },
      { ...click, beatUnit: 8 },
      { ...click, beatsPerBar: undefined },
      { ...click, suggestedBpm: 241 },
      { ...click, suggestedBpm: 29 },
      { ...click, suggestedBpm: '90' },
      { ...click, practiceId: 'private' },
      { ...click, source: 'original' },
      { ...click, targetKey: ' ' },
      { kind: 'groove', label: 'Beat' },
      { kind: 'loop', label: 'Loop', startBar: 3, endBar: 2 },
      { kind: 'loop', label: 'Loop', startBar: 3 },
      { kind: 'recording', label: 'Play', source: 'other' },
      { kind: 'first', label: 'Play', suggestedBpm: 120 },
      { kind: 'drill', label: 'Flam tap' },
      { kind: 'drill', label: 'Flam tap', drillKey: 'private-drill' },
      { kind: 'drill', label: 'Flam tap', drillKey: 'flam-tap', suggestedBpm: 20 },
      { kind: 'drill', label: 'Flam tap', drillKey: 'flam-tap', targetKey: 'hands' },
      { ...click, drillKey: 'flam-tap' },
    ]) {
      try {
        read(click, bad);
        throw new Error('accepted');
      } catch (error) {
        expect(error).toBeInstanceOf(PortableError);
        expect((error as PortableError).reason).toMatch(/^Routine 2, step 2/);
        expect((error as PortableError).reason).not.toContain('private');
      }
    }
  });
  it('checks conflicts across routines and intervening steps without explicit hints', () => {
    const loop = { kind: 'loop', label: 'Bridge', targetKey: 'shared' };
    expect(() =>
      read({ ...loop, startBar: 2, endBar: 3 }, loop, { ...loop, startBar: 3, endBar: 4 }),
    ).toThrow(/Routine 2, step 3/);
    const recording = { kind: 'recording', label: 'Play', targetKey: 'same' };
    expect(() =>
      read({ ...recording, source: 'drumless' }, { ...recording, source: 'original' }),
    ).toThrow(/Routine 2, step 2/);
    expect(() =>
      parsePortablePlan(
        JSON.stringify({
          version: 1,
          routines: [
            { name: 'A', steps: [loop] },
            { name: 'B', steps: [{ ...click, targetKey: 'shared' }] },
          ],
        }),
      ),
    ).toThrow(/Routine 2, step 1/);
  });
  it('round-trips a month with fresh file keys and never exports captured settings, media or owner data', () => {
    const songId = 'private-song';
    const songStep = { ...step, practiceId: null };
    const steps: RoutineStep[] = [
      step,
      { ...songStep, song: { kind: 'tab', songId } },
      { ...songStep, song: { kind: 'first', songId } },
      { ...songStep, song: { kind: 'loop', songId, loopId: 'private-loop' } },
      {
        ...songStep,
        song: {
          kind: 'recording',
          songId,
          linkId: 'private-link',
          videoId: 'private-video',
          kindName: 'drumless',
        },
      },
    ];
    const month = Array.from({ length: 16 }, (_, i) => ({
      ...plan,
      name: 'Session ' + (i + 1),
      steps: steps.map((s, j) => ({ ...s, id: 'private-' + i + '-' + j })),
    }));
    const json = serializePortablePlan(month);
    expect(json).not.toMatch(/private|126|capturedBpm|suggestedBpm|revision/);
    const { routines } = parsePortablePlan(json);
    expect(routines.map((r) => r.name)).toEqual(month.map((r) => r.name));
    expect(routines).toHaveLength(16);
    expect(routines.flatMap((r) => r.steps)).toHaveLength(80);
    expect(routines[0]!.steps[4]!.source).toBe('drumless');
    const keys = routines[0]!.steps.map((s) => s.targetKey);
    expect(new Set(keys).size).toBe(4);
    expect(keys[1]).toBe(keys[2]);
    expect(routines[15]!.steps.map((s) => s.targetKey)).toEqual(keys);
  });
  it('retains only explicit suggestions and preserves missing and anonymous targets separately', () => {
    const free = { ...step, practiceId: null, suggestedBpm: 90 };
    const steps: RoutineStep[] = [
      free,
      { ...free, meter: { beatsPerBar: 6, beatUnit: 8 } },
      { ...step, practiceId: null, unavailable: 'click' },
      { ...step, grooveKey: 'rock' },
    ];
    const result = parsePortablePlan(serializePortablePlan([{ ...plan, steps }])).routines[0]!
      .steps;
    expect(result[0]).toMatchObject({ ...click, suggestedBpm: 90 });
    expect(result[0]).not.toHaveProperty('targetKey');
    expect(result[1]).toMatchObject({ beatsPerBar: 6, beatUnit: 8, suggestedBpm: 90 });
    expect(result[2]?.targetKey).toBeTruthy();
    expect(result[3]?.grooveKey).toBe('rock');
    expect(result[3]).not.toHaveProperty('beatsPerBar');
  });
  it('round-trips a drill by its key, and leaves one the app no longer has to be replaced', () => {
    const drill = { ...step, practiceId: null, drillKey: 'flam-tap', suggestedBpm: 70 };
    const steps = [drill, { ...drill, suggestedBpm: null }, { ...drill, drillKey: 'taken-out' }];
    const text = serializePortablePlan([{ ...plan, steps }]);
    const parsed = parsePortablePlan(text);
    const words = { label: 'Doubles', minutes: 5, cue: 'Stay quiet' };
    expect(parsed.routines[0]?.steps.slice(0, 2)).toEqual([
      { kind: 'drill', ...words, drillKey: 'flam-tap', suggestedBpm: 70 },
      { kind: 'drill', ...words, drillKey: 'flam-tap' },
    ]);
    // Nothing of the drummer's to match but the one that is gone.
    expect(importMaterials(parsed)).toHaveLength(1);
    const [back] = prepareImport(parsed.routines, new Map());
    expect(back?.steps.map(({ drillKey, unavailable }) => [drillKey, unavailable])).toEqual([
      ['flam-tap', undefined],
      ['flam-tap', undefined],
      [undefined, 'click'],
    ]);
    expect(back?.steps[0]).toMatchObject({ suggestedBpm: 70, practiceId: null });
    expect(validatePlan('Hands', back!.steps)).toBeNull();
  });
  it('the guide names every drill in the app and no other', () => {
    const guide = readFileSync('docs/portable-plan.md', 'utf8');
    const listed = guide.slice(guide.indexOf('- **Hand builders')).match(/`[a-z0-9-]+`/g) ?? [];
    expect(listed.map((key) => key.slice(1, -1)).sort()).toEqual(
      DRILLS.map((drill) => drill.key).sort(),
    );
  });
  it('groups repeated recordings but separates a replacement on the same link', () => {
    const recording = (id: string, videoId: string): RoutineStep => ({
      ...step,
      id,
      practiceId: null,
      song: {
        kind: 'recording',
        songId: 'private-song',
        linkId: 'private-link',
        videoId,
        kindName: 'original',
      },
    });
    const steps = [
      recording('a', 'private-one'),
      recording('b', 'private-two'),
      recording('c', 'private-one'),
    ];
    const text = serializePortablePlan([{ ...plan, steps }]);
    expect(text).not.toContain('private-');
    const [a, b, c] = parsePortablePlan(text).routines[0]!.steps;
    expect(a?.targetKey).toBeDefined();
    expect(c?.targetKey).toEqual(a?.targetKey);
    expect(b?.targetKey).not.toEqual(a?.targetKey);
  });

  it('keeps missing slots independent even when two plans reuse a step ID', () => {
    // The step primary key is (routine_id, id). Equal occurrence IDs across routines are valid.
    const slot = { ...step, practiceId: null, unavailable: 'click' as const };
    const text = serializePortablePlan([
      { ...plan, steps: [slot] },
      { ...plan, id: 'other', steps: [{ ...slot, label: 'Different practice' }] },
    ]);
    const keys = parsePortablePlan(text).routines.map((r) => r.steps[0]!.targetKey);
    expect(keys).toEqual([expect.any(String), expect.any(String)]);
    expect(new Set(keys).size).toBe(2);
  });

  it('rejects a broken Unicode pair even when its halves surround an allowed line break', () => {
    // JSON accepts isolated surrogate escapes. The database cannot save them as text.
    const cue = 'Quiet \ud83e\n\udd41 loud';
    expect(() => read({ ...click, cue })).toThrow(/Routine 2, step 1/);
    expect(() => serializePortablePlan([{ ...plan, steps: [{ ...step, cue }] }])).toThrow(
      /Routine 1, step 1/,
    );
    expect(read({ ...click, cue: 'Quiet 🥁\n\tloud' }).routines[1]!.steps[0]!.cue).toBe(
      'Quiet 🥁\n\tloud',
    );
  });

  it('keeps ordinary instructions that mention a service, a colon or a repeat mark', () => {
    for (const cue of [
      'Mute the drums on YouTube. Play it twice.',
      'Find it on Spotify.',
      'Spotify: slow version first',
      'Data: write down the tempo.',
      'RLRR // LRLL',
      'RLRR//LRLL',
    ]) {
      expect(read({ ...click, cue }).routines[1]!.steps[0]!.cue).toBe(cue);
      expect(serializePortablePlan([{ ...plan, steps: [{ ...step, cue }] }])).toContain(cue);
    }
  });

  it('applies limits to export and import including UTF-8 size and private data in text', () => {
    for (const cue of [
      'https://example.test',
      'youtu.be/ABCDEFGHIJK',
      'https:example.test',
      '//example.test/take',
      'app://open/take',
      'www.example.test',
      'spotify:track:abc',
      '#access_token=some-secret',
      'token=private-value',
      'coach@example.test',
      '00000000-0000-0000-0000-000000000000',
      'data:audio/ogg;base64,AAA',
      'Bearer private-secret',
      'x'.repeat(501),
      'bad\0cue',
      '\ud800',
    ]) {
      expect(() => read({ ...click, cue })).toThrow(PortableError);
      expect(() => serializePortablePlan([{ ...plan, steps: [{ ...step, cue }] }])).toThrow(
        PortableError,
      );
    }
    expect(() => serializePortablePlan(Array(101).fill(plan))).toThrow(PortableError);
    expect(() => serializePortablePlan([{ ...plan, steps: Array(101).fill(step) }])).toThrow(
      PortableError,
    );
    expect(() => serializePortablePlan([{ ...plan, name: 'x'.repeat(121) }])).toThrow(
      PortableError,
    );
    const large = { ...plan, steps: Array(95).fill({ ...step, cue: '音'.repeat(500) }) };
    expect(() => serializePortablePlan(Array(4).fill(large))).toThrow(/512/);
  });
});
