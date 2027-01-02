import { describe, expect, it } from 'vitest';
import {
  arrive,
  begin,
  closePanel,
  finish,
  forget,
  goHome,
  isAtHome,
  NO_TRAIL,
  open,
  openPanel,
  placeOf,
  visitOf,
  type RunMemory,
  type Trail,
} from './trail';

const run: RunMemory = { id: 'run', steps: [], index: 0, pending: [], fromLibrary: true };
const start = () => begin(run, 'home', 'e0').trail;
const at = (trail: Trail) => visitOf(trail)?.index ?? null;
const place = (entry: string, step: number, routine = 'run') => ({ routine, entry, step });

/** Next, Next…: the trail after opening each of these steps in turn. */
const walk = (...steps: number[]) =>
  steps.reduce<Trail>((trail, step, i) => open(trail, step, `e${i + 1}`).trail, start());

it('a step opened is a new entry, and Back returns to the one it was opened from', () => {
  const jumped = open(walk(1), 4, 'far');
  expect(jumped.go).toEqual({ replace: false });
  expect(at(jumped.trail)).toBe(4);
  const back = arrive(jumped.trail, 'k', place('e1', 1), 'POP');
  expect(at(back)).toBe(1);
  expect(back.run?.index).toBe(1);
  expect(at(arrive(back, 'k', place('far', 4), 'POP'))).toBe(4);
});

it('Previous goes back where that is the step behind, and opens it where it is not', () => {
  const previous = open(walk(1, 2), 1, 'new');
  expect(previous.go).toEqual({ back: 1, to: 'e1' });
  expect(visitOf(previous.trail)?.entry).toBe('e1');
  // Two presses before the browser has made the first.
  const twice = open(previous.trail, 0, 'new');
  expect(twice.go).toEqual({ back: 1, to: 'e0' });
  expect(at(twice.trail)).toBe(0);
  expect(open(walk(4), 3, 'new').go).toEqual({ replace: false });
  // Reopened from another page: that page is what is behind.
  const away = arrive(walk(1), 'stats', null, 'PUSH');
  expect(at(away)).toBeNull();
  const again = open(away, 1, 'again');
  expect(again.go).toEqual({ replace: false });
  expect(open(again.trail, 0, 'new').go).toEqual({ replace: false });
  expect(at(arrive(again.trail, 'stats', null, 'POP'))).toBeNull();
});

it('a step opened again keeps its place, with the time only Retry brings', () => {
  const retried = open(walk(1), 1, 'again', 5_000);
  expect(retried.go).toEqual({ replace: true });
  expect(visitOf(retried.trail)).toMatchObject({ entry: 'again', index: 1, retryMs: 5_000 });
  const gone = arrive(retried.trail, 'k', place('e0', 0), 'POP');
  const back = arrive(gone, 'k', place('again', 1), 'POP');
  expect(visitOf(back)?.retryMs).toBeUndefined();
});

describe('the editor over a step', () => {
  const opened = () => openPanel(walk(1), 'p1')!.trail;

  it('is closed by Back, with the step as it was, and opened by Forward', () => {
    const panel = opened();
    expect(visitOf(panel)).toMatchObject({ entry: 'e1', index: 1, panel: true });
    const closed = arrive(panel, 'k', place('e1', 1), 'POP');
    expect(visitOf(closed)).toMatchObject({ entry: 'e1', panel: false, returned: false });
    expect(visitOf(arrive(closed, 'k', { ...place('p1', 1), panel: true }, 'POP'))).toMatchObject({
      entry: 'e1',
      panel: true,
    });
  });

  it('is stepped out of before anything else, and by the end of the run', () => {
    const closed = closePanel(opened())!;
    expect(closed.go).toEqual({ back: 1, to: 'e1' });
    expect(closePanel(closed.trail)).toBeNull();
    expect(open(closed.trail, 0, 'new').go).toEqual({ back: 1, to: 'e0' });
    expect(finish(opened(), []).go).toEqual({ back: 3, to: 'home' });
    expect(openPanel(opened(), 'p2')).toBeNull();
  });
});

it('wherever it was, the trail goes to the entry the browser is on', () => {
  const trail = walk(1, 2);
  for (const type of ['POP', 'PUSH', 'REPLACE'] as const)
    for (const [entry, step] of [
      ['e0', 0],
      ['e1', 1],
      ['e2', 2],
    ] as const)
      expect(visitOf(arrive(trail, 'k', place(entry, step), type))).toMatchObject({
        entry,
        index: step,
      });
  // There already, it is the same trail: nothing is drawn again for it.
  expect(arrive(trail, 'k', place('e2', 2), 'PUSH')).toBe(trail);
});

it('Back from the first step is home, with the run still there to go forward to', () => {
  const home = arrive(walk(), 'home', null, 'POP');
  expect(at(home)).toBeNull();
  expect(isAtHome(home)).toBe(true);
  expect(home.run?.index).toBe(0);
  expect(at(arrive(home, 'k', place('e0', 0), 'POP'))).toBe(0);
  expect(goHome(walk())).toMatchObject({ go: { back: 1, to: 'home' } });
  expect(goHome(walk(1))).toBeNull();
});

it('a page on the way rewriting its own address keeps its place, home included', () => {
  const home = arrive(walk(), 'home', null, 'POP');
  const rewritten = arrive(home, 'home-2', null, 'REPLACE');
  expect(isAtHome(rewritten)).toBe(true);
  // A pedal to another loop keeps the entry's own state.
  const step = walk(1);
  expect(arrive(step, 'k', place('e1', 1), 'REPLACE')).toBe(step);
});

describe('the end', () => {
  it('steps out of every entry of the run, back to where it was started', () => {
    expect(finish(walk(1, 2), []).go).toEqual({ back: 3, to: 'home' });
    const { trail } = finish(walk(1), []);
    expect(trail.run).toBeNull();
    expect(at(trail)).toBeNull();
  });

  it('only leaves the step it is on where another page lies between', () => {
    const again = open(arrive(walk(1), 'stats', null, 'PUSH'), 1, 'again').trail;
    expect(finish(again, []).go).toEqual({ replace: true });
  });

  it('hands the draft to the page it arrives on, and to no later one', () => {
    const { trail } = finish(walk(1), [{ id: 'kept' } as never]);
    const arrived = arrive(trail, 'home', null, 'POP');
    expect(arrived.left?.steps).toHaveLength(1);
    expect(arrive(arrived, 'songs', null, 'PUSH').left).toBeNull();
    // Forward into a run that has ended finds no run.
    expect(at(arrive(arrived, 'k', place('e0', 0), 'POP'))).toBeNull();
  });
});

describe('a routine saved or deleted from the library', () => {
  const saved = { id: 'plan', name: 'Hands', revision: 1 };
  const began = (patch: Partial<RunMemory>) => begin({ ...run, ...patch }, 'home', 'e0').trail;
  const left = (patch: Partial<RunMemory>) => arrive(began(patch), 'home', null, 'POP');
  const draftEdit = { editor: saved, previousWrite: null };

  it('cannot be gone back to, and no other run is touched', () => {
    expect(forget(left({ saved }), 'plan').run).toBeNull();
    expect(forget(left({ draftEdit }), 'plan').run).toBeNull();
    const other = left({ saved: { ...saved, id: 'other' } });
    expect(forget(other, 'plan')).toBe(other);
    expect(forget(NO_TRAIL, 'plan')).toBe(NO_TRAIL);
  });

  it('gone back to before the answer, plays on until its step is left', () => {
    const open = forget(began({ saved }), 'plan');
    expect(at(open)).toBe(0);
    expect(arrive(open, 'stats', null, 'PUSH').run).toBeNull();
  });

  it('is no longer the draft waiting under another run', () => {
    const under = forget(
      left({ saved: { ...saved, id: 'other' }, draftEdit, draftSteps: [] }),
      'plan',
    );
    expect(under.run).toMatchObject({ saved: { id: 'other' }, draftEdit: undefined });
  });
});

it('an entry the trail has lost still says its step, and another run’s says nothing', () => {
  const far = arrive(walk(1), 'before', null, 'POP');
  expect(at(far)).toBeNull();
  expect(at(arrive(far, 'k', place('e1', 1), 'POP'))).toBe(1);
  expect(at(arrive(far, 'k', place('e1', 1, 'older'), 'POP'))).toBeNull();
  expect(arrive(NO_TRAIL, 'k', place('e1', 1), 'POP')).toBe(NO_TRAIL);
});

it('reads only an entry’s own state', () => {
  expect(placeOf(place('e', 0))).toEqual(place('e', 0));
  for (const state of [null, undefined, 'x', { openRoutines: true }, { routine: 'run' }])
    expect(placeOf(state)).toBeNull();
});
