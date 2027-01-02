import { act, fireEvent, screen } from '@testing-library/react';
import { Route } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_FREE_SETTING } from '@/features/freePractice/freeSetting';
import { usePracticeTracker } from '@/features/practice/usePracticeTracker';
import { FRESH_READ_WAIT_MS } from '@/features/song/useGaveUpWaiting';
import { queryResult, resetFakeSupabase, type FakeResult } from '@/test/fakeSupabase';
import { renderRoutes, testQueryClient } from '@/test/render';
import { RoutineLibrary } from './RoutineLibrary';
import { positionFor, rememberPosition } from './routinePosition';
import { routineKeys, stepToRow } from './savedRoutine';
import { StepChanges } from './stepChanges';
import { useRoutine } from './useRoutine';
import { StepChangesContext } from './useStepChanges';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const click = {
  id: 'one',
  label: 'Doubles',
  practiceId: null,
  grooveKey: null,
  meter: DEFAULT_FREE_SETTING.meter,
  minutes: 3,
  suggestedBpm: null,
  cue: '',
};
const plan = {
  id: 'morning',
  revision: 1,
  name: 'Morning routine',
  steps: [click, { ...click, id: 'two', label: 'Accents' }],
};

function Library() {
  const routine = useRoutine({
    openRoutines: true,
    player: null,
    tracker: usePracticeTracker(null, { status: 'ready', speedRatio: 1 }, null),
    currentPracticeId: null,
    setting: DEFAULT_FREE_SETTING,
    list: [],
    rows: [],
    ready: true,
    checkingBacking: false,
    readingHistory: false,
    readingPractices: false,
    nameCurrent: vi.fn(),
    apply: vi.fn(),
  });
  return routine.run ? (
    <p>{routine.run.step.label}</p>
  ) : (
    <RoutineLibrary routine={routine} current={click} />
  );
}

beforeEach(() => {
  resetFakeSupabase();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const button = (name: string) => screen.getByRole('button', { name });
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function open(store = new StepChanges()) {
  const queryClient = testQueryClient();
  queryClient.setQueryData(routineKeys.list('user-1'), [plan]);
  rememberPosition('user-1', plan, 'two');
  let answer!: (result: FakeResult) => void;
  queryResult.mockReturnValueOnce(
    new Promise<FakeResult>((resolve) => {
      answer = resolve;
    }),
  );
  renderRoutes(
    <Route
      path="/"
      element={
        <StepChangesContext value={store}>
          <Library />
        </StepChangesContext>
      }
    />,
    { queryClient },
  );
  return answer;
}

it.each([
  [plan.name, 'Doubles'],
  ['Resume', 'Accents'],
] as const)(
  'allows %s from cache after a bounded wait and holds the chosen step through a late reply',
  async (action, step) => {
    const answer = open();
    await advance(FRESH_READ_WAIT_MS - 1);
    expect(button(plan.name)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    await advance(1);
    expect(button(plan.name)).toBeEnabled();
    expect(button('Resume')).toBeEnabled();
    expect(screen.getByText(/Using routines saved on this device/)).toBeVisible();
    fireEvent.click(button(action));
    expect(screen.getByText(step)).toBeVisible();
    answer({ data: [], error: null });
    await advance(50);
    expect(screen.getByText(step)).toBeVisible();
  },
);

it('uses a late revision for the list and stops offering the old position', async () => {
  const answer = open();
  await advance(FRESH_READ_WAIT_MS);
  expect(button('Resume')).toBeEnabled();
  answer({
    data: [{ ...plan, name: 'Evening', revision: 2, routine_steps: plan.steps.map(stepToRow) }],
    error: null,
  });
  await advance(50);
  expect(button('Evening')).toBeEnabled();
  expect(screen.getByText(/This routine changed/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
  expect(screen.queryByText(/Using routines saved on this device/)).toBeNull();
});

it('waits for confirmation before clearing a position absent from cache', async () => {
  const answer = open();
  rememberPosition('user-1', { ...plan, id: 'another' }, 'two');
  act(() => window.dispatchEvent(new Event('storage')));
  await advance(FRESH_READ_WAIT_MS);
  expect(button(plan.name)).toBeEnabled();
  expect(positionFor('user-1')?.routineId).toBe('another');
  answer({ data: [], error: null });
  await advance(50);
  expect(positionFor('user-1')).toBeNull();
});

it('still offers the cached position when the check is refused', async () => {
  const answer = open();
  answer({ data: null, error: { code: '42501', message: 'Denied' } });
  await advance(50);
  expect(screen.getByText(/Couldn’t check the saved routine/)).toBeVisible();
  fireEvent.click(button('Resume'));
  expect(screen.getByText('Accents')).toBeVisible();
});

it('bounds a retry after a failed check without losing the cached position', async () => {
  const answer = open();
  answer({ data: null, error: { code: '42501', message: 'Denied' } });
  await advance(50);
  queryResult.mockReturnValueOnce(new Promise<FakeResult>(() => {}));
  fireEvent.click(button('Try again'));
  await advance(50);
  expect(button(plan.name)).toBeDisabled();
  await advance(FRESH_READ_WAIT_MS);
  expect(button('Resume')).toBeEnabled();
});

const follows = (first: HTMLElement, second: HTMLElement) =>
  !!(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

it('gives a new user something to play, then the builder, then the import and what it is for', async () => {
  queryResult.mockResolvedValue({ data: [], error: null });
  renderRoutes(<Route path="/" element={<Library />} />);
  await advance(50);
  const ready = button('Try it: One riff, three feels');
  const build = screen.getByRole('region', { name: 'Routine draft' });
  const file = screen.getByLabelText('Import a plan file');
  expect(follows(ready, build)).toBe(true);
  expect(follows(build, file)).toBe(true);
  expect(file).toHaveAccessibleDescription(/teacher or an AI assistant.*\.json/);
  fireEvent.click(ready);
  expect(screen.getByText('Rock')).toBeVisible();
});

it('puts the drummer’s own routines before the ready-made one, and keeps the file input', async () => {
  let answer!: (result: FakeResult) => void;
  queryResult.mockReturnValueOnce(
    new Promise<FakeResult>((resolve) => {
      answer = resolve;
    }),
  );
  renderRoutes(<Route path="/" element={<Library />} />);
  const file = screen.getByLabelText('Import a plan file');
  answer({ data: [{ ...plan, routine_steps: plan.steps.map(stepToRow) }], error: null });
  await advance(50);
  expect(follows(button(plan.name), button('Try it: One riff, three feels'))).toBe(true);
  // The same element: a picker already open when the list lands still hands over its file.
  expect(screen.getByLabelText('Import a plan file')).toBe(file);
  expect(follows(file, button(plan.name))).toBe(true);
  expect(file).not.toHaveAccessibleDescription();
});

it('editing a routine shows it as saved, without what a run left by another page had changed', async () => {
  const store = new StepChanges();
  store.start(plan);
  store.change({ ...click, label: 'Only then', cue: 'Loud' }, { keep: false });
  const answer = open(store);
  answer({
    data: [{ ...plan, routine_steps: plan.steps.map(stepToRow) }],
    error: null,
  });
  await advance(50);
  fireEvent.click(button('More actions for Morning routine'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
  expect(screen.getByRole('heading', { name: /^1\. Doubles/ })).toBeVisible();
  const [cue] = screen.getAllByRole('textbox', { name: 'Instruction (optional)' });
  fireEvent.change(cue!, { target: { value: 'Soft' } });
  expect(cue).toHaveValue('Soft');
  // Started from here, it is the routine again, not that run.
  fireEvent.click(button('Morning routine'));
  expect(screen.getByText('Doubles')).toBeVisible();
});
