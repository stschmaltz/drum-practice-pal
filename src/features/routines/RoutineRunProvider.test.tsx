import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { BrowserRouter, Link, Outlet, Route, Routes, useLocation } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_FREE_METER } from '@/features/freePractice/clickScore';
import { resetFakeSupabase } from '@/test/fakeSupabase';
import { AuthContext } from '@/lib/auth';
import {
  historyBack,
  historyForward,
  renderRoutes,
  signedInAs,
  testQueryClient,
} from '@/test/render';
import { BackToRoutine } from './BackToRoutine';
import type { RoutineStep } from './routine';
import { clearPosition, positionFor } from './routinePosition';
import { RoutineRoutes } from './RoutineRoutes';
import { RoutineRunProvider } from './RoutineRunProvider';
import type { StepChanges } from './stepChanges';
import { useStepBack } from './useStepBack';
import { useStepChanges } from './useStepChanges';
import { selectedStep, useRoutineVisit, type Navigation } from './visit';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);
beforeEach(() => {
  resetFakeSupabase();
  clearPosition();
});

const step = (id: string, songId?: string): RoutineStep => ({
  id,
  label: 'Step ' + id,
  ...(songId && { song: { kind: 'tab', songId } }),
  practiceId: null,
  grooveKey: null,
  meter: DEFAULT_FREE_METER,
  suggestedBpm: null,
  minutes: 5,
  cue: 'Private cue',
});
const plan = {
  id: 'plan',
  name: 'Evening',
  revision: 1,
  steps: [step('a'), step('b', 'one'), step('c', 'two')],
};

let navigation: Navigation;
let store: StepChanges;
let mounts = 0;

/** Stands for any of the players: what it was opened on, and how often one was. */
function Player() {
  navigation = useRoutineVisit()!;
  const { store: changes, snapshot } = useStepChanges();
  store = changes;
  const back = useStepBack();
  const opened = selectedStep(navigation.visit, snapshot);
  const { state } = useLocation();
  useEffect(() => void (mounts += 1), []);
  return (
    <>
      <p data-testid="step">{opened?.label ?? 'No step'}</p>
      <output data-testid="state">{JSON.stringify(state)}</output>
      {back && (
        <button type="button" onClick={back.go}>
          ← {back.label}
        </button>
      )}
      <Link to="/stats">Stats</Link>
      <Link to="/practice">Free practice</Link>
    </>
  );
}

const pages = (
  <Route
    element={
      <RoutineRunProvider>
        <RoutinePages />
      </RoutineRunProvider>
    }
  >
    <Route element={<RoutineRoutes />}>
      <Route path="/practice" element={<Player />} />
      <Route path="/songs/:id/play" element={<Player />} />
    </Route>
    <Route path="/stats" element={<p>Stats page</p>} />
  </Route>
);

function open() {
  mounts = 0;
  return renderRoutes(pages, { path: '/practice', before: ['/before'] });
}
function RoutinePages() {
  return (
    <>
      <BackToRoutine />
      <Outlet />
    </>
  );
}

const shown = (text: string) =>
  waitFor(() => expect(screen.getByTestId('step')).toHaveTextContent(text));
const path = () => screen.getByTestId('location').textContent;
const start = (index = 0) =>
  act(() => {
    store.start(plan);
    navigation.begin({ steps: plan.steps, saved: plan, index, pending: [], fromLibrary: true });
  });
const go = (index: number) => act(() => void navigation.open(index));

it('opens each song afresh, keeps the plan out of the history, and remembers where it is', async () => {
  open();
  start();
  await shown('Step a');
  go(1);
  await shown('Step b');
  expect(path()).toBe('/songs/one/play');
  expect(screen.getByTestId('state').textContent).not.toMatch(/Private|Step|Evening/);
  go(2);
  await shown('Step c');
  expect(positionFor('user-1')).toMatchObject({ stepId: 'c' });
  const before = mounts;
  historyBack();
  await shown('Step b');
  expect(path()).toBe('/songs/one/play');
  expect(mounts).toBe(before + 1);
  expect(positionFor('user-1')).toMatchObject({ stepId: 'b' });
});

it('the way back is named for the step it opens, and for the routines on the first', async () => {
  open();
  start(1);
  await shown('Step b');
  go(2);
  await shown('Step c');
  fireEvent.click(screen.getByRole('button', { name: '← Step b' }));
  await shown('Step b');
  fireEvent.click(screen.getByRole('button', { name: '← Step a' }));
  await shown('Step a');
  fireEvent.click(screen.getByRole('button', { name: '← Routines' }));
  await shown('No step');
  expect(path()).toBe('/practice');
  expect(screen.getByTestId('state')).toHaveTextContent('openRoutines');
});

it('come back to, an entry plays the song its step has now, not the one it had', async () => {
  open();
  start(1);
  await shown('Step b');
  go(2);
  await shown('Step c');
  act(() => store.change(step('b', 'swapped'), { keep: false }));
  historyBack();
  await waitFor(() => expect(path()).toBe('/songs/swapped/play'));
  await shown('Step b');
  historyForward();
  await shown('Step c');
});

/** jsdom's own history, whose Back is made late, as a browser's is. */
it('the way out to the routines waits for the editor’s entry to be stepped out of', async () => {
  window.history.replaceState(null, '', '/practice');
  render(
    <QueryClientProvider client={testQueryClient()}>
      <AuthContext value={signedInAs()}>
        <BrowserRouter>
          <Routes>{pages}</Routes>
        </BrowserRouter>
      </AuthContext>
    </QueryClientProvider>,
  );
  start();
  await shown('Step a');
  fireEvent.click(screen.getByRole('link', { name: 'Stats' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Back to routine/ }));
  await shown('Step a');
  act(() => navigation.openPanel());
  await waitFor(() => expect(navigation.visit?.panel).toBe(true));
  fireEvent.click(screen.getByRole('button', { name: '← Routines' }));
  await shown('No step');
  await new Promise((done) => setTimeout(done, 50));
  expect(screen.getByTestId('step')).toHaveTextContent('No step');
  expect(window.history.state).toMatchObject({ usr: { openRoutines: true } });
});

it('the tab of the page a click step is on leaves the step alone', async () => {
  open();
  start();
  await shown('Step a');
  const before = mounts;
  fireEvent.click(screen.getByRole('link', { name: 'Free practice' }));
  await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('"step":0'));
  await shown('Step a');
  expect(mounts).toBe(before);
});

it('another page offers the way back until the run ends, and an ended run leaves no steps behind', async () => {
  open();
  start();
  await shown('Step a');
  go(1);
  await shown('Step b');
  fireEvent.click(screen.getByRole('link', { name: 'Stats' }));
  const line = await screen.findByRole('button', { name: /^Back to routine/ });
  expect(within(line).getByText('Evening · 2/3 Step b')).toBeVisible();
  historyBack();
  await shown('Step b');
  expect(screen.queryByRole('button', { name: /^Back to routine/ })).toBeNull();
  act(() => navigation.finish([]));
  await shown('No step');
  expect(path()).toBe('/practice');
  expect(positionFor('user-1')).toBeNull();
  historyBack();
  await waitFor(() => expect(path()).toBe('/before'));
});
