import { expect, it } from 'vitest';
import type { AnySession } from '@/features/practice/songSessions';
import { freeStatsSession } from '@/test/freeStatsSession';
import { stepTempo } from './stepTempo';

const on = (day: number) => new Date(2026, 10, day, 18);
const named = (day: number, bpm: number, seconds = 600) =>
  freeStatsSession(on(day), { bpm, duration_seconds: seconds, practice_id: 'doubles' });
const drilled = (day: number, bpm: number) => freeStatsSession(on(day), { bpm, drill: 'flam' });
const looped = (day: number, speed: number): AnySession => ({
  id: `loop-${day}`,
  loop_id: 'l',
  started_at: on(day).toISOString(),
  duration_seconds: 60,
  speed_ratio: speed,
  repeats: 1,
});
const exercise = { practiceId: 'doubles' };
const drill = { practiceId: null, drillKey: 'flam' };
const loop = { practiceId: null, song: { kind: 'loop', songId: 's', loopId: 'l' } } as const;
const tempo = (step: Parameters<typeof stepTempo>[0], ...sessions: unknown[]) =>
  stepTempo(step, sessions as AnySession[]);

it('says where an exercise, a drill and a loop began and are now', () => {
  const others = [named(1, 70), drilled(1, 60), looped(1, 0.6)];
  const all = [...others, named(4, 110), drilled(5, 84), looped(6, 0.85)];
  expect(tempo(exercise, ...all)).toBe('70 → 110 BPM');
  expect(tempo(drill, ...all)).toBe('60 → 84 BPM');
  expect(tempo(loop, ...all)).toBe('60% → 85%');
  // Slower is said the same way.
  expect(tempo(exercise, named(1, 110), named(2, 90))).toBe('110 → 90 BPM');
});

it('goes by the tempo most of a day was played at, not one tried', () => {
  expect(tempo(exercise, named(1, 70), named(1, 140, 30), named(2, 80), named(2, 200, 30))).toBe(
    '70 → 80 BPM',
  );
  const short = { ...drilled(2, 60), duration_seconds: 60 };
  const later = { ...short, started_at: new Date(2026, 10, 2, 20).toISOString() };
  expect(tempo(drill, drilled(1, 70), drilled(2, 110), later)).toBe('70 → 110 BPM');
});

it('says nothing on a first day, when nothing moved, or of what has no tempo of its own', () => {
  expect(tempo(exercise, named(1, 70), named(1, 110))).toBeNull();
  expect(tempo(drill, drilled(1, 70), drilled(1, 110))).toBeNull();
  expect(tempo(exercise, named(1, 70), named(2, 70))).toBeNull();
  expect(tempo(loop, looped(1, 0.8))).toBeNull();
  expect(tempo({ practiceId: null }, freeStatsSession(on(1)), named(2, 90))).toBeNull();
  expect(
    tempo({ practiceId: null, song: { kind: 'tab', songId: 's' } }, looped(1, 0.5), looped(2, 1)),
  ).toBeNull();
});
