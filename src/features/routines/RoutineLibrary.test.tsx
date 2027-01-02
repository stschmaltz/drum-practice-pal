import { act, fireEvent, screen } from '@testing-library/react';
import { Route } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_FREE_SETTING } from '@/features/freePractice/freeSetting';
import { usePracticeTracker } from '@/features/practice/usePracticeTracker';
import { addDays, dayKeyOf } from '@/features/stats/days';
import { FRESH_READ_WAIT_MS } from '@/features/song/useGaveUpWaiting';
import {
  queryResult,
  resetFakeSupabase,
  type FakeResult,
  type QueryCall,
} from '@/test/fakeSupabase';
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

type Answer = FakeResult | Promise<FakeResult>;
/** Each table's answers in turn, the last one for good. A table not named has no rows. */
function serve(tables: Record<string, Answer[]>) {
  queryResult.mockImplementation(async (call: QueryCall) => {
    const answers = tables[call.table] ?? [];
    return (answers.length > 1 ? answers.shift() : answers[0]) ?? { data: [], error: null };
  });
}
/** An answer to give later. */
function held() {
  let answer!: (result: FakeResult) => void;
  const result = new Promise<FakeResult>((resolve) => {
    answer = resolve;
  });
  return { result, answer };
}

const button = (name: string) => screen.getByRole('button', { name });
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const NEVER = new Promise<FakeResult>(() => {});

function open(store = new StepChanges()) {
  const queryClient = testQueryClient();
  queryClient.setQueryData(routineKeys.list('user-1'), [plan]);
  rememberPosition('user-1', plan, 'two');
  const { result, answer } = held();
  serve({ routines: [result, NEVER] });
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
  const { result, answer } = held();
  serve({ routines: [result] });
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

// The days a routine was played (Unit 37b).

const row = (id: string, name: string) => ({
  ...plan,
  id,
  name,
  routine_steps: plan.steps.map(stepToRow),
});
const both = { data: [row('evening', 'Evening'), row('morning', 'Morning routine')], error: null };
const dayRow = (routine_id: string, daysAgo: number) => ({
  routine_id,
  day: dayKeyOf(addDays(new Date(), -daysAgo)),
  created_at: '2027-01-01T00:00:00Z',
});
const dayRows = (...rows: ReturnType<typeof dayRow>[]) => ({ data: rows, error: null });
const shape = () => screen.getByRole('region', { name: 'Saved routines' }).textContent;
const card = () => screen.queryByRole('heading', { level: 3 })?.textContent;

it('opens with the routine played last, resumed or played again from one card', async () => {
  rememberPosition('user-1', plan, 'two');
  serve({ routines: [both], routine_days: [dayRows(dayRow('morning', 1), dayRow('evening', 3))] });
  renderRoutes(<Route path="/" element={<Library />} />);
  await advance(50);
  expect(card()).toBe('Morning routine');
  expect(screen.getByText('Played on 1 day · yesterday')).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Resume' })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Start over' })).toBeNull();
  expect(screen.getByText('Step 2 of 2 · Accents')).toBeVisible();
  fireEvent.click(button('Play again'));
  expect(screen.getByText('Doubles')).toBeVisible();
});

it('is as it was before with nothing played, and on a database with no table for the days', async () => {
  const noTable = { data: null, error: { message: 'no table', code: 'PGRST205' } };
  for (const days of [dayRows(), noTable]) {
    rememberPosition('user-1', plan, 'two');
    serve({ routines: [both], routine_days: [days] });
    const view = renderRoutes(<Route path="/" element={<Library />} />);
    await advance(50);
    expect(button('Evening')).toBeEnabled();
    expect(button('Morning routine')).toBeEnabled();
    expect(button('Resume')).toBeEnabled();
    expect(button('Start over')).toBeEnabled();
    expect(card()).toBeUndefined();
    expect(screen.queryByText(/Played/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    view.unmount();
  }
});

it('waits a moment for the days, then shows the routines without them and moves none under a late answer', async () => {
  const { result, answer } = held();
  serve({ routines: [both], routine_days: [result] });
  const view = renderRoutes(<Route path="/" element={<Library />} />);
  await advance(FRESH_READ_WAIT_MS - 100);
  expect(screen.getByText('Loading routines…')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Evening' })).toBeNull();
  await advance(200);
  expect(button('Evening')).toBeEnabled();
  const before = shape();
  answer(dayRows(dayRow('morning', 0)));
  await advance(50);
  // Not even a line under a name, which would move every button after it.
  expect(shape()).toBe(before);
  expect(card()).toBeUndefined();
  // Opened again, they are there.
  view.unmount();
  renderRoutes(<Route path="/" element={<Library />} />, { queryClient: view.queryClient });
  await advance(50);
  expect(card()).toBe('Morning routine');
  expect(screen.getByText('Played on 1 day · today')).toBeVisible();
});

it('lists the played ones before the never played, the last played first', async () => {
  const names = ['Never one', 'Old', 'Never two', 'Newer', 'Newest'];
  const rows = names.map((name) => row(name, name));
  const days = dayRows(dayRow('Newest', 0), dayRow('Old', 9), dayRow('Newer', 2));
  serve({ routines: [{ data: rows, error: null }], routine_days: [days] });
  renderRoutes(<Route path="/" element={<Library />} />);
  await advance(50);
  expect(card()).toBe('Newest');
  const starts = screen
    .getAllByRole('button')
    .filter((each) => names.includes(each.textContent ?? ''));
  expect(starts.map((each) => each.textContent)).toEqual([
    'Newer',
    'Old',
    'Never one',
    'Never two',
  ]);
});

it('goes by the days on the device while it checks, with nothing to press until it has', async () => {
  const queryClient = testQueryClient();
  const { result, answer } = held();
  const { day, created_at: since } = dayRow('morning', 2);
  queryClient.setQueryData(routineKeys.days('user-1'), [{ routineId: 'morning', day, since }]);
  serve({ routines: [both], routine_days: [result] });
  renderRoutes(<Route path="/" element={<Library />} />, { queryClient });
  await advance(50);
  expect(card()).toBe('Morning routine');
  expect(button('Play again')).toBeDisabled();
  // Another device has played the other one since.
  answer(dayRows(dayRow('morning', 2), dayRow('evening', 0)));
  await advance(50);
  expect(card()).toBe('Evening');
  expect(button('Play again')).toBeEnabled();
});

it('keeps Resume and Start over off until the days are checked, a moment at most', async () => {
  for (const hangs of [false, true]) {
    rememberPosition('user-1', plan, 'two');
    const queryClient = testQueryClient();
    queryClient.setQueryData(routineKeys.days('user-1'), []);
    const { result, answer } = held();
    serve({ routines: [both], routine_days: [result] });
    const view = renderRoutes(<Route path="/" element={<Library />} />, { queryClient });
    await advance(50);
    for (const name of ['Resume', 'Start over', 'Evening']) expect(button(name)).toBeDisabled();
    if (hangs) {
      await advance(FRESH_READ_WAIT_MS);
      for (const name of ['Resume', 'Start over', 'Evening']) expect(button(name)).toBeEnabled();
    } else {
      answer(dayRows(dayRow('evening', 0)));
      await advance(50);
      expect(card()).toBe('Evening');
      expect(button('Resume')).toBeEnabled();
      expect(screen.queryByRole('button', { name: 'Start over' })).toBeNull();
    }
    view.unmount();
  }
});
