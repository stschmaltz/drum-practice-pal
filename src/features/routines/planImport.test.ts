import { describe, expect, it } from 'vitest';
import { resolveStep } from './routine';
import { DEFAULT_FREE_SETTING } from '@/features/freePractice/freeSetting';
import { importMaterials, prepareImport, materialKey, type Binding } from './planImport';
import {
  parsePortablePlan,
  serializePortablePlan,
  type PortablePlan,
  type PortableStep,
} from './portablePlan';
import { stepFromRow, stepToRow, validatePlan } from './savedRoutine';

const click: PortableStep = { kind: 'click', label: 'Warm up', beatsPerBar: 4, beatUnit: 4 };
const riffs = ['A', 'B', 'C', 'S'];
function month(): PortablePlan {
  return {
    version: 1,
    routines: Array.from({ length: 16 }, (_, i) => ({
      name: 'Session ' + (i + 1),
      steps: [
        { ...click, minutes: 5, targetKey: 'hands', label: i === 15 ? 'Retest' : 'Baseline' },
        { ...click, minutes: 10, targetKey: 'foot' },
        {
          kind: 'first',
          label: i === 12 ? 'Solo only' : 'Cold',
          minutes: 10,
          targetKey: 'track' + ((i % 13) + 1),
          cue: 'Solo, use track 11',
        },
        { kind: 'loop', label: 'Repair', minutes: 20, targetKey: 'riff' + riffs[i % 4] },
        {
          kind: 'loop',
          label: 'Repeat',
          minutes: 15,
          targetKey: 'riff' + riffs[i % 4],
          cue: 'Try the chorus',
        },
      ],
    })),
  };
}

describe('a coaching plan contains intent only', () => {
  it('matches a month once, keeps duplicates and lets a later retest use the same practice after a skip', () => {
    const plan = parsePortablePlan(JSON.stringify(month()));
    const materials = importMaterials(plan);
    expect(materials).toHaveLength(19);
    const bindings = new Map<string, Binding>();
    for (const { key, kind } of materials) {
      if (key === 'track13') continue;
      const label = 'Bound ' + key;
      if (kind === 'click') bindings.set(key, { label, practiceId: 'private-' + key });
      if (kind === 'first') bindings.set(key, { label, song: { kind, songId: 'private-' + key } });
      if (kind === 'loop')
        bindings.set(key, {
          label,
          song: { kind, loopId: 'private-' + key, songId: 'private-song' },
        });
    }
    const rows = prepareImport(plan.routines, bindings);
    expect(rows.map((r) => r.name)).toEqual(plan.routines.map((r) => r.name));
    const all = rows.flatMap((r) => r.steps);
    expect(new Set(all.map((s) => s.id)).size).toBe(80);
    expect(new Set(rows.map((r) => r.id)).size).toBe(16);
    expect(new Set(rows.map((r) => r.writeId)).size).toBe(16);
    expect(rows.every((row) => validatePlan(row.name, row.steps) === null)).toBe(true);
    expect(all.every((step) => step.suggestedBpm === null)).toBe(true);
    expect(rows[0]?.steps[2]).toMatchObject({
      cue: 'Solo, use track 11',
      song: { songId: 'private-track1' },
    });
    expect(rows[12]?.steps[2]).toMatchObject({ unavailable: 'first' });
    expect(rows[15]?.steps[0]).toMatchObject({
      practiceId: rows[0]?.steps[0]?.practiceId,
      label: 'Retest',
    });
    expect(rows[15]?.steps[3]?.song).toEqual(rows[15]?.steps[4]?.song);
    expect(rows[15]?.steps[4]?.cue).toBe('Try the chorus');
    const exported = serializePortablePlan(rows);
    expect(exported).not.toContain('private-');
    const second = prepareImport(parsePortablePlan(exported).routines, new Map());
    expect(second[15]?.steps[0]).toMatchObject({ unavailable: 'click', practiceId: null });
    expect(second[15]?.steps[3]?.song).toBeUndefined();
  });

  it('keeps unkeyed songs independent, unkeyed clicks playable and retired grooves silent', () => {
    const steps: PortableStep[] = [
      click,
      { kind: 'tab', label: 'Same' },
      { kind: 'tab', label: 'Same' },
      { kind: 'groove', label: 'Gone', grooveKey: 'former' },
    ];
    const plan: PortablePlan = { version: 1, routines: [{ name: 'Plan', steps }] };
    const materials = importMaterials(plan);
    expect(materials).toHaveLength(2);
    expect(materialKey(steps[2]!, 0, 2)).not.toBe(materialKey(steps[1]!, 0, 1));
    const [saved] = prepareImport(
      plan.routines,
      new Map([[materials[0]!.key, { song: { kind: 'tab', songId: 'owned' }, label: 'Chart' }]]),
    );
    const [start, chart, missing, retired] = saved!.steps.map((s) => stepFromRow(stepToRow(s)));
    expect(resolveStep(start!, [], DEFAULT_FREE_SETTING, true)).not.toBeNull();
    expect(chart?.song?.songId).toBe('owned');
    expect(missing?.unavailable).toBe('tab');
    expect(resolveStep(retired!, [], DEFAULT_FREE_SETTING, true)).toBeNull();
  });

  it('matches a tab and first listen to one song, and preserves each step kind and click meter', () => {
    const song = { kind: 'tab', songId: 'song' } as const;
    const plan: PortablePlan = {
      version: 1,
      routines: [
        {
          name: 'Pulse',
          steps: [
            { ...click, suggestedBpm: 90, beatsPerBar: 6, beatUnit: 8 },
            { ...click, suggestedBpm: 90 },
            { kind: 'tab', targetKey: 'chart', label: 'Listen' },
            { kind: 'first', targetKey: 'chart', label: 'By ear' },
          ],
        },
      ],
    };
    expect(importMaterials(plan)).toMatchObject([{ key: 'chart', kind: 'first' }]);
    const [saved] = prepareImport(plan.routines, new Map([['chart', { song, label: 'Track' }]]));
    expect(saved!.steps.slice(2).map((s) => s.song)).toEqual([song, { ...song, kind: 'first' }]);
    expect(
      saved!.steps
        .slice(0, 2)
        .map(
          (s) => resolveStep(stepFromRow(stepToRow(s)), [], DEFAULT_FREE_SETTING, true)?.setting,
        ),
    ).toEqual([
      { bpm: 90, meter: { beatsPerBar: 6, beatUnit: 8 } },
      { bpm: 90, meter: { beatsPerBar: 4, beatUnit: 4 } },
    ]);
  });
});
