import { onlineManager } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FREE_METER } from '@/features/freePractice/clickScore';
import type { RoutineStep } from './routine';
import type { RoutineWrite, SavedRoutine } from './savedRoutine';
import { keptSteps, playedSteps, StepChanges } from './stepChanges';

const step = (id: string, patch: Partial<RoutineStep> = {}): RoutineStep => ({
  id,
  label: 'Step ' + id,
  practiceId: null,
  grooveKey: null,
  meter: DEFAULT_FREE_METER,
  suggestedBpm: null,
  minutes: 5,
  cue: '',
  ...patch,
});
const plan: SavedRoutine = {
  id: 'plan',
  name: 'Hands',
  revision: 3,
  steps: [step('a'), step('b')],
};
const coded = (code: string) => Object.assign(new Error('refused'), { code });

/** A server holding one routine, whose answers the test lets go one at a time. */
function connected() {
  const store = new StepChanges();
  const writes: RoutineWrite[] = [];
  const answers: { ok: () => void; fail: (error: unknown) => void }[] = [];
  const landed = vi.fn();
  const name = vi.fn(async (practice: { id: string }) => ({ id: practice.id }));
  store.connect({
    save: (write) =>
      new Promise((resolve, reject) => {
        writes.push(write);
        answers.push({
          ok: () =>
            resolve({
              id: write.id,
              name: write.name,
              steps: write.steps,
              revision: write.revision + 1,
            }),
          fail: reject,
        });
      }),
    name,
    landed,
  });
  store.start(plan);
  const answer = async (reply: 'ok' | Error) => {
    await vi.waitFor(() => expect(answers.length).toBeGreaterThan(0));
    const next = answers.shift()!;
    if (reply === 'ok') next.ok();
    else next.fail(reply);
    await new Promise((done) => setTimeout(done));
  };
  const labels = (write: RoutineWrite | undefined) => write?.steps.map((s) => s.label);
  return { store, writes, answer, landed, name, labels, now: store.getSnapshot };
}

afterEach(() => onlineManager.setOnline(true));

it('a kept change is in the run at once, and the run carries the new revision once it lands', async () => {
  const { store, writes, answer, landed, labels, now } = connected();
  store.change(step('a', { label: 'Doubles' }), { keep: true });
  expect(playedSteps(plan.steps, now()).map((s) => s.label)).toEqual(['Doubles', 'Step b']);
  expect(now()).toMatchObject({ saving: true, busy: true, savedIds: [] });
  await answer('ok');
  expect(labels(writes[0])).toEqual(['Doubles', 'Step b']);
  expect(writes[0]?.revision).toBe(3);
  expect(now()).toMatchObject({ saving: false, busy: false, problem: null, kept: {} });
  expect(now().plan?.revision).toBe(4);
  expect(now().savedIds).toEqual(['a']);
  expect(landed).toHaveBeenCalledExactlyOnceWith(plan, now().plan);
  store.change(step('b', { label: 'Accents' }), { keep: true });
  await answer('ok');
  expect(writes[1]?.revision).toBe(4);
  expect(labels(writes[1])).toEqual(['Doubles', 'Accents']);
});

it('just this time changes the run and nothing else, and never rides along with a save', async () => {
  const { store, writes, answer, labels, now } = connected();
  store.change(step('a', { label: 'Only today' }), { keep: false });
  expect(writes).toEqual([]);
  store.change(step('b', { label: 'Accents' }), { keep: true });
  await answer('ok');
  expect(labels(writes[0])).toEqual(['Step a', 'Accents']);
  expect(playedSteps(now().plan!.steps, now()).map((s) => s.label)).toEqual([
    'Only today',
    'Accents',
  ]);
  expect(keptSteps(plan.steps, now()).map((s) => s.label)).toEqual(['Step a', 'Step b']);
});

it('a change made while a save is out follows it on the revision it was given', async () => {
  const { store, writes, answer, labels, now } = connected();
  store.change(step('a', { label: 'First' }), { keep: true });
  store.change(step('a', { label: 'Second' }), { keep: true });
  store.change(step('b', { label: 'Accents' }), { keep: true });
  expect(writes).toHaveLength(1);
  await answer('ok');
  expect(now()).toMatchObject({ saving: true });
  await answer('ok');
  expect(writes.map((w) => [w.revision, ...labels(w)!])).toEqual([
    [3, 'First', 'Step b'],
    [4, 'Second', 'Accents'],
  ]);
  expect(writes[1]?.writeId).not.toBe(writes[0]?.writeId);
  expect(now().plan?.revision).toBe(5);
  expect(now().kept).toEqual({});
});

it('a save still travelling when the run ends is finished, and the next run hears nothing of it', async () => {
  const { store, writes, answer, landed, now } = connected();
  store.change(step('a', { label: 'First' }), { keep: true });
  store.change(step('b', { label: 'Then this' }), { keep: true });
  store.start(null);
  expect(now()).toMatchObject({ busy: true, kept: {} });
  await answer('ok');
  await answer('ok');
  expect(writes).toHaveLength(2);
  expect(landed).toHaveBeenCalledTimes(2);
  expect(now()).toMatchObject({ plan: null, busy: false, savedIds: [] });
});

describe('a save that did not work', () => {
  it('is asked for again with the same write after a lost answer', async () => {
    const { store, writes, answer, now } = connected();
    store.change(step('a', { label: 'Doubles' }), { keep: true });
    await answer(new TypeError('Failed to fetch'));
    expect(now()).toMatchObject({ problem: 'failed', saving: false });
    expect(playedSteps(plan.steps, now())[0]?.label).toBe('Doubles');
    store.retry();
    await answer('ok');
    expect(writes[1]).toBe(writes[0]);
    expect(now()).toMatchObject({ problem: null, savedIds: ['a'] });
  });

  it('settles the lost one before a different change goes on top of it', async () => {
    const { store, writes, answer, labels } = connected();
    store.change(step('a', { label: 'Doubles' }), { keep: true });
    await answer(new TypeError('Failed to fetch'));
    // Put back as it was: the lost save may have landed, so this is no "nothing changed".
    store.change(step('a'), { keep: true });
    await answer('ok');
    await answer('ok');
    expect(writes[1]).toBe(writes[0]);
    expect(writes[2]?.revision).toBe(4);
    expect(labels(writes[2])).toEqual(['Step a', 'Step b']);
  });

  it('goes as a new write after a refusal, which wrote nothing', async () => {
    const { store, writes, answer } = connected();
    store.change(step('a', { label: 'Doubles' }), { keep: true });
    await answer(coded('42501'));
    store.change(step('a', { label: 'Triples' }), { keep: true });
    await answer('ok');
    expect(writes).toHaveLength(2);
    expect(writes[1]).toMatchObject({ revision: 3 });
    expect(writes[1]?.writeId).not.toBe(writes[0]?.writeId);
  });

  it('never goes again over another device’s change, and says which deletion is in the way', async () => {
    for (const [code, problem] of [
      ['PT409', 'conflict'],
      ['23503', 'gone'],
    ] as const) {
      const { store, writes, answer, now } = connected();
      store.change(step('a', { label: 'Doubles' }), { keep: true });
      await answer(coded(code));
      expect(now().problem).toBe(problem);
      expect(playedSteps(plan.steps, now())[0]?.label).toBe('Doubles');
      if (problem === 'gone') continue;
      store.retry();
      store.change(step('b', { label: 'Accents' }), { keep: true });
      await new Promise((done) => setTimeout(done));
      expect(writes).toHaveLength(1);
    }
  });

  it('waits offline without a request, and is sent when asked for again', async () => {
    const { store, writes, answer, now } = connected();
    onlineManager.setOnline(false);
    store.change(step('a', { label: 'Doubles' }), { keep: true });
    await vi.waitFor(() => expect(now().problem).toBe('offline'));
    expect(writes).toEqual([]);
    onlineManager.setOnline(true);
    store.retry();
    await answer('ok');
    expect(now()).toMatchObject({ problem: null, savedIds: ['a'] });
  });
});

describe('what was asked for and not saved, once the run has ended', () => {
  const other: SavedRoutine = { ...plan, id: 'other', name: 'Feet' };
  async function endedOffline() {
    const all = connected();
    onlineManager.setOnline(false);
    all.store.change(step('a', { label: 'Doubles' }), { keep: true });
    await vi.waitFor(() => expect(all.now().problem).toBe('offline'));
    all.store.start(null);
    return all;
  }

  it('is kept through another routine, and sent by itself when the connection is back', async () => {
    const { store, writes, answer, landed, labels, now } = await endedOffline();
    store.start(other);
    expect(now().unsaved).toEqual([
      { planId: 'plan', name: 'Hands', labels: ['Doubles'], problem: 'offline' },
    ]);
    onlineManager.setOnline(true);
    store.reconnected();
    await answer('ok');
    expect(labels(writes[0])).toEqual(['Doubles', 'Step b']);
    expect(landed).toHaveBeenCalledOnce();
    expect(now()).toMatchObject({ unsaved: [], plan: { id: 'other' }, savedIds: [] });
  });

  it('is there, still to be saved, when its routine is started again', async () => {
    const { store, writes, answer, now } = await endedOffline();
    store.start(plan);
    expect(playedSteps(plan.steps, now())[0]?.label).toBe('Doubles');
    expect(now()).toMatchObject({ problem: 'offline' });
    onlineManager.setOnline(true);
    store.retry();
    await answer('ok');
    expect(writes).toHaveLength(1);
    expect(now()).toMatchObject({ unsaved: [], savedIds: ['a'] });
  });

  it('says it cannot be saved over another device’s change, and goes only when discarded', async () => {
    const { store, writes, answer, now } = await endedOffline();
    onlineManager.setOnline(true);
    store.reconnected();
    await answer(coded('PT409'));
    expect(now().unsaved).toMatchObject([{ planId: 'plan', problem: 'conflict' }]);
    store.reconnected();
    store.start({ ...plan, revision: 9 });
    expect(now().kept).toEqual({});
    expect(now().unsaved).toHaveLength(1);
    store.discard('plan');
    expect(now().unsaved).toEqual([]);
    expect(writes).toHaveLength(1);
  });

  it('is heard of when a save that was out at the end fails, and not what was just for now', async () => {
    const { store, answer, now } = connected();
    store.change(step('b', { label: 'Only today' }), { keep: false });
    store.change(step('a', { label: 'Doubles' }), { keep: true });
    store.start(null);
    expect(now().unsaved).toEqual([]);
    await answer(new TypeError('Failed to fetch'));
    expect(now().unsaved).toMatchObject([{ labels: ['Doubles'], problem: 'failed' }]);
  });
});

describe('a drill with no exercise of its own', () => {
  const create = { id: 'new', name: 'Single paradiddle' };

  it('gets one before the routine is saved, and the routine names it', async () => {
    const { store, writes, answer, name } = connected();
    name.mockResolvedValueOnce({ id: 'already-there' });
    store.change(step('a', { label: create.name }), { keep: true, create });
    await answer('ok');
    expect(name).toHaveBeenCalledExactlyOnceWith(create);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.steps[0]?.practiceId).toBe('already-there');
  });

  it('stays in the run unnamed and unsaved when it cannot be made, and is tried under one id', async () => {
    const { store, writes, answer, name, now } = connected();
    name.mockRejectedValueOnce(coded('42501'));
    store.change(step('a', { label: create.name }), { keep: true, create });
    await vi.waitFor(() => expect(now().problem).toBe('failed'));
    expect(writes).toEqual([]);
    expect(playedSteps(plan.steps, now())[0]).toMatchObject({
      label: create.name,
      practiceId: null,
    });
    store.retry();
    await answer('ok');
    expect(name.mock.calls.map(([practice]) => practice.id)).toEqual(['new', 'new']);
    expect(writes[0]?.steps[0]?.practiceId).toBe('new');
  });
});

describe('a drill changed again before its exercise is there', () => {
  const create = { id: 'new', name: 'Single paradiddle' };
  const drill = step('a', { label: create.name });

  it('keeps which drill it is through changes for now, and makes the exercise only to save it', async () => {
    const { store, writes, answer, name, now } = connected();
    store.change(drill, { keep: false, create });
    store.change({ ...drill, label: 'Slow paradiddle' }, { keep: false, create });
    await new Promise((done) => setTimeout(done));
    expect(name).not.toHaveBeenCalled();
    store.change(playedSteps(plan.steps, now())[0]!, { keep: true, create: now().once.a?.create });
    await answer('ok');
    expect(name).toHaveBeenCalledExactlyOnceWith(create);
    expect(writes[0]?.steps[0]).toMatchObject({ label: 'Slow paradiddle', practiceId: 'new' });
  });

  it('gives the exercise to words that are only for now, and not to a later swap', async () => {
    for (const [later, expected] of [
      [
        { step: { ...drill, label: 'Slower' }, create },
        { label: 'Slower', practiceId: 'theirs' },
      ],
      [
        { step: step('a', { label: 'Flam' }), create: { id: 'other', name: 'Flam' } },
        { label: 'Flam', practiceId: null },
      ],
      [
        { step: step('a', { label: 'Ghosts', practiceId: 'ghosts' }) },
        { label: 'Ghosts', practiceId: 'ghosts' },
      ],
    ] as const) {
      const { store, answer, name, now } = connected();
      let named: (row: { id: string }) => void = () => {};
      name.mockReturnValueOnce(new Promise((resolve) => (named = resolve)));
      store.change(drill, { keep: true, create });
      const { step: changed, ...rest } = later;
      store.change(changed, { keep: false, ...rest });
      named({ id: 'theirs' });
      await answer('ok');
      expect(now().plan?.steps[0]).toMatchObject({ label: create.name, practiceId: 'theirs' });
      expect(playedSteps(now().plan!.steps, now())[0]).toMatchObject(expected);
    }
  });
});

it('an unsaved draft takes the change itself, with nothing sent', () => {
  const { store, writes, now } = connected();
  store.start(null);
  store.change(step('a', { label: 'Doubles' }), { keep: true });
  store.change(step('b', { label: 'Only today' }), { keep: false });
  expect(writes).toEqual([]);
  expect(now()).toMatchObject({ problem: null, saving: false });
  expect(keptSteps(plan.steps, now()).map((s) => s.label)).toEqual(['Doubles', 'Step b']);
});

it('saving a step as it is already saved sends nothing', () => {
  const { store, writes, now } = connected();
  store.change(step('a', { label: 'Only today' }), { keep: false });
  store.change(step('a'), { keep: true });
  expect(writes).toEqual([]);
  expect(playedSteps(plan.steps, now())).toEqual(plan.steps);
});
