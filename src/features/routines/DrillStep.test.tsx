import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route } from 'react-router';
import { drillOf } from '@/features/drills/catalogue';
import { forgetBacking } from '@/features/drills/drillBacking';
import { DrillPage } from '@/features/drills/DrillPage';
import { DEFAULT_FREE_METER } from '@/features/freePractice/clickScore';
import type { EngineMount } from '@/features/player/playerEngine';
import {
  opArgs,
  queryResult,
  resetFakeSupabase,
  type FakeResult,
  type QueryCall,
} from '@/test/fakeSupabase';
import { barsInPlayOrder, FakePlayerEngine } from '@/test/fakePlayerEngine';
import { renderRoutes, settle } from '@/test/render';
import type { RoutineStep } from './routine';
import { RoutineRoutes } from './RoutineRoutes';
import { RoutineRunProvider } from './RoutineRunProvider';
import type { SavedRoutine } from './savedRoutine';
import { useStepChanges } from './useStepChanges';
import { useRoutineVisit } from './visit';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const engines: FakePlayerEngine[] = [];
vi.mock('@/features/player/alphaTabEngine', () => ({
  createAlphaTabEngine: (mount: EngineMount) => {
    const engine = new FakePlayerEngine();
    engine.mount = mount;
    engines.push(engine);
    return engine;
  },
}));

const T0 = new Date(2027, 0, 20, 18).getTime();
const ROLL = drillOf('double-stroke-open-roll')!;
const ok = (data: unknown): FakeResult => ({ data, error: null });
const roll: RoutineStep = {
  id: 'roll',
  label: ROLL.name,
  drillKey: ROLL.key,
  practiceId: null,
  grooveKey: null,
  meter: DEFAULT_FREE_METER,
  suggestedBpm: null,
  minutes: 5,
  cue: '',
};
const played = (bpm: number) => ({
  id: 'before',
  started_at: new Date(T0 - 86_400_000).toISOString(),
  duration_seconds: 300,
  bpm,
  beats_per_bar: 4,
  beat_unit: 4,
  drill: ROLL.key,
  last_click_bpm: bpm + 4,
  last_click_beats_per_bar: 4,
  last_click_beat_unit: 4,
});

/** The press in the library that starts a saved routine. */
function Library({ steps }: { steps: readonly RoutineStep[] }) {
  const navigation = useRoutineVisit();
  const { store } = useStepChanges();
  const plan: SavedRoutine = { id: 'plan', name: 'Warm-up', revision: 1, steps };
  return (
    <button
      type="button"
      onClick={() => {
        store.start(plan);
        navigation?.begin({ steps, saved: plan, index: 0, pending: [], fromLibrary: true });
      }}
    >
      Warm-up
    </button>
  );
}

async function startWarmUp(
  steps: readonly RoutineStep[],
  { free = [], onSave }: { free?: unknown[]; onSave?: () => FakeResult } = {},
) {
  queryResult.mockImplementation(async (call: QueryCall) => {
    if (call.table === 'free_sessions') return ok(opArgs(call, 'upsert') ? null : free);
    if (call.table === 'user_settings') return ok(null);
    if (call.table === 'rpc:save_routine') return onSave?.() ?? ok(2);
    return ok([]);
  });
  renderRoutes(
    <Route
      element={
        <RoutineRunProvider>
          <RoutineRoutes />
        </RoutineRunProvider>
      }
    >
      <Route path="/practice/drills/:drillKey" element={<DrillPage />} />
      <Route path="*" element={<Library steps={steps} />} />
    </Route>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Warm-up' }));
}

const engine = () => engines.at(-1)!;
/** The `nth` player of the run opens: each step has its own. */
async function load(nth = 1) {
  await waitFor(() => expect(engines[nth - 1]?.loadScore).toHaveBeenCalled());
  act(() => engine().finishLoading({ barCount: 2, bars: barsInPlayOrder([1, 2]), trackCount: 1 }));
  await waitFor(() => expect(playButton()).toBeEnabled());
}
const current = () => within(screen.getByRole('region', { name: 'Current step' }));
const playButton = () => screen.getByRole('button', { name: /^(Play|Pause)$/ });
const press = (name: string) => fireEvent.click(current().getByRole('button', { name }));
const bpm = () => screen.getByTestId('free-bpm');
const timer = () => current().getByRole('timer');
function play() {
  fireEvent.click(playButton());
  act(() => engine().fire('stateChanged', { playing: true }));
}
const seconds = (count: number) => act(() => engine().runFor(count * 1000));

beforeEach(() => {
  resetFakeSupabase();
  forgetBacking();
  engines.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

it.each([
  ['where it was last left, whatever the step suggests', 70, [played(88)], 92],
  ['at the step’s suggestion with no history', 70, [], 70],
  ['at the drill’s own start with neither', null, [], ROLL.startBpm],
])('opens %s', async (_, suggestedBpm, free, expected) => {
  await startWarmUp([{ ...roll, suggestedBpm }], { free });
  await load();
  await waitFor(() => expect(bpm()).toHaveTextContent(String(expected)));
  await settle();
  expect(bpm()).toHaveTextContent(String(expected));
});

it('the step’s clock moves only with sound that counts, and Repeat starts it again', async () => {
  await startWarmUp([roll, { ...roll, id: 'again' }]);
  await load();
  expect(timer()).toHaveTextContent('5:00');
  play();
  seconds(40);
  await waitFor(() => expect(timer()).toHaveTextContent('4:20'));
  // Turned to silence, the drill goes round and nothing is practised.
  fireEvent.change(screen.getByRole('slider', { name: 'Metronome volume' }), {
    target: { value: '0' },
  });
  seconds(30);
  await new Promise((done) => setTimeout(done, 300));
  expect(timer()).toHaveTextContent('4:20');
  fireEvent.change(screen.getByRole('slider', { name: 'Metronome volume' }), {
    target: { value: '80' },
  });
  press('Repeat');
  expect(timer()).toHaveTextContent('5:00');
  seconds(10);
  await waitFor(() => expect(timer()).toHaveTextContent('4:50'));
  // The next step is the same drill: a player, a clock and a session of its own.
  press('Next');
  await load(2);
  expect(playButton()).toHaveAccessibleName('Play');
  expect(timer()).toHaveTextContent('5:00');
  const sent = () =>
    queryResult.mock.calls.flatMap(([call]) =>
      call.table === 'free_sessions' ? (opArgs(call, 'upsert') ?? []).slice(0, 1) : [],
    );
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]).toMatchObject({ drill: ROLL.key, duration_seconds: 50 });
});

it('on a database that takes no drill yet the step plays, says so, and is saved when it can be', async () => {
  let ready = false;
  await startWarmUp([roll], {
    onSave: () =>
      ready ? ok(2) : { data: null, error: { code: '23514', message: 'secret detail' } },
  });
  await load();
  press('Change');
  fireEvent.click(current().getByRole('button', { name: 'Swap for' }));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'flam tap' } });
  fireEvent.click(screen.getByRole('button', { name: /^Flam tap/ }));
  press('Save to routine');
  const notice = () => screen.getByTestId('step-change');
  await waitFor(() =>
    expect(notice()).toHaveTextContent(/A drill can’t be saved in a routine yet/),
  );
  expect(screen.queryByText(/secret detail/)).toBeNull();
  await load(2);
  expect(screen.getByRole('heading', { level: 1, name: 'Flam tap' })).toBeVisible();
  play();
  expect(playButton()).toHaveAccessibleName('Pause');
  ready = true;
  fireEvent.click(playButton());
  act(() => engine().fire('stateChanged', { playing: false }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save again' }));
  await waitFor(() => expect(notice()).toHaveTextContent(/^Saved$/));
});
