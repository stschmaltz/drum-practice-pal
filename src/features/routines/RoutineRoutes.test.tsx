import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext } from '@/lib/auth';
import { settle, signedInAs, testQueryClient } from '@/test/render';
import { DEFAULT_FREE_METER } from '@/features/freePractice/clickScore';
import { useContext, useLayoutEffect } from 'react';
import { SongRoutine } from './SongRoutine';
import { SongClockContext, SongStripContext } from './songClock';
import { RoutineRunProvider } from './RoutineRunProvider';
import { visiting } from '@/test/visiting';
import type { RoutineVisit } from './trail';
import { RoutineRoutes } from './RoutineRoutes';
import type { SavedRoutine } from './savedRoutine';
import { StepChanges } from './stepChanges';
import { StepChangesContext } from './useStepChanges';
import { useRoutineVisit, VisitContext } from './visit';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const queryClient = testQueryClient();
const privateCue = 'Listen to the bass in the turnaround';
const visit: RoutineVisit = {
  id: 'run',
  entry: 'here',
  panel: false,
  returned: false,
  fromLibrary: true,
  index: 0,
  pending: [],
  steps: [
    {
      id: 'one',
      song: { kind: 'tab', songId: 'personal-song' },
      practiceId: null,
      grooveKey: null,
      label: 'Private song',
      cue: privateCue,
      meter: DEFAULT_FREE_METER,
      minutes: 5,
      suggestedBpm: null,
    },
  ],
};

function CurrentVisit() {
  const navigation = useRoutineVisit();
  const location = useLocation();
  return (
    <>
      <button type="button" onClick={() => navigation?.begin(visit)}>
        Start
      </button>
      <output data-testid="browser-state">{JSON.stringify(location.state)}</output>
      <p>{navigation?.live?.steps[0]?.cue ?? 'Independent'}</p>
    </>
  );
}

function routes(account: string) {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext value={signedInAs(account)}>
        <MemoryRouter>
          <Routes>
            <Route
              element={
                <RoutineRunProvider>
                  <RoutineRoutes />
                </RoutineRunProvider>
              }
            >
              <Route path="*" element={<CurrentVisit />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext>
    </QueryClientProvider>
  );
}

it('keeps instructions out of browser history and drops the visit when the account switches in place', async () => {
  const view = render(routes('one'), { reactStrictMode: true });
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
  await screen.findByText(privateCue);
  const history = screen.getByTestId('browser-state').textContent;
  expect(history).not.toContain(privateCue);
  expect(history).not.toContain('personal-song');
  view.rerender(routes('two'));
  expect(screen.getByText('Independent')).toBeVisible();
  view.rerender(routes('one'));
  await settle();
  expect(screen.queryByText(privateCue)).toBeNull();
});

function Clock({ elapsed }: { elapsed: number | null }) {
  const attach = useContext(SongClockContext);
  useLayoutEffect(() => {
    if (!attach || elapsed === null) return;
    attach({
      running: false,
      onTarget: true,
      inJamBar: false,
      stop: () => {},
      label: null,
      eligibleMs: () => elapsed,
    });
    return () => attach(null);
  }, [elapsed, attach]);
  return null;
}

it('holds the countdown through failure, Retry and Repeat', async () => {
  let current = visit;
  function view(elapsed: number | null, key = 1) {
    return (
      <VisitContext.Provider
        value={visiting(current, {
          open: (_, retryMs) => {
            current = { ...current, retryMs };
            return current;
          },
        })}
      >
        <SongRoutine key={key}>
          <Clock elapsed={elapsed} />
        </SongRoutine>
      </VisitContext.Provider>
    );
  }
  const panel = render(view(60_000));
  const time = () => screen.getByRole('timer');
  expect(time()).toHaveTextContent('4:00');
  panel.rerender(view(null));
  await settle();
  expect(time()).toHaveTextContent('4:00');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  panel.rerender(view(10_000, 2));
  expect(time()).toHaveTextContent('3:50');
  fireEvent.click(screen.getByRole('button', { name: 'Repeat' }));
  panel.rerender(view(15_000, 2));
  expect(time()).toHaveTextContent('4:55');
  panel.rerender(view(null, 2));
  await settle();
  expect(time()).toHaveTextContent('4:55');
});

it('carries the time already played into another player of the same step', async () => {
  const navigation = visiting(visit);
  const view = (screenKey: string, elapsed: number | null) => (
    <VisitContext.Provider value={navigation}>
      <SongRoutine>
        <Clock key={screenKey} elapsed={elapsed} />
      </SongRoutine>
    </VisitContext.Provider>
  );
  const time = () => screen.getByRole('timer');
  const panel = render(view('listen', 60_000), { reactStrictMode: true });
  expect(time()).toHaveTextContent('4:00');
  panel.rerender(view('listen', null));
  // "Open normal tab": a new screen whose own tracker counts from nothing.
  panel.rerender(view('tab', null));
  panel.rerender(view('tab', 0));
  await settle();
  expect(time()).toHaveTextContent('4:00');
  panel.rerender(view('tab', 10_000));
  expect(time()).toHaveTextContent('3:50');
  fireEvent.click(screen.getByRole('button', { name: 'Repeat' }));
  expect(time()).toHaveTextContent('5:00');
  panel.rerender(view('tab', 15_000));
  expect(time()).toHaveTextContent('4:55');
});

describe('changing a song step while it plays', () => {
  const field = (name: string) => screen.getByRole('textbox', { name });
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const stop = vi.fn();
  const open = vi.fn(() => null);
  const finish = vi.fn();
  function Playing() {
    const attach = useContext(SongClockContext);
    useLayoutEffect(() => {
      attach?.({
        running: true,
        onTarget: true,
        inJamBar: true,
        stop,
        label: 'Live title',
        eligibleMs: () => 60_000,
      });
      return () => attach?.(null);
    }, [attach]);
    return <>{useContext(SongStripContext)}</>;
  }
  function show(given: RoutineVisit, store = new StepChanges()) {
    stop.mockClear();
    open.mockClear();
    finish.mockClear();
    render(
      <StepChangesContext value={store}>
        <VisitContext value={visiting(given, { open, finish })}>
          <SongRoutine>
            <Playing />
          </SongRoutine>
        </VisitContext>
      </StepChangesContext>,
    );
    return store;
  }

  it('takes new words without touching the player, and a draft carries them home', () => {
    show(visit);
    press('Change');
    expect(screen.getByRole('group', { name: 'Change this step' })).toHaveFocus();
    fireEvent.change(field('Name'), { target: { value: 'Learn the turnaround' } });
    fireEvent.change(field('Instruction (optional)'), { target: { value: 'Bass only' } });
    fireEvent.click(screen.getByText('10 min'));
    press('Update draft');
    expect(stop).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByRole('heading')).toHaveTextContent('Learn the turnaround · Live title');
    expect(screen.getByText('Bass only')).toBeVisible();
    expect(screen.getByRole('timer')).toHaveTextContent('9:00');
    expect(screen.getByRole('button', { name: 'Change' })).toHaveFocus();
    press('End');
    expect(stop).toHaveBeenCalledOnce();
    expect(finish).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({
        id: 'one',
        label: 'Learn the turnaround',
        cue: 'Bass only',
        minutes: 10,
      }),
    ]);
  });

  it('a saved routine keeps what is only for now apart from what is saved', async () => {
    const store = new StepChanges();
    const plan = { id: 'plan', name: 'Set', revision: 4, steps: visit.steps };
    const save = vi.fn(async (write: SavedRoutine) => ({ ...write, revision: 5 }));
    store.connect({ save, name: vi.fn(), landed: vi.fn() });
    store.start(plan);
    show({ ...visit, saved: plan, draftSteps: [] }, store);
    press('Change');
    fireEvent.change(field('Name'), { target: { value: 'Only now' } });
    press('Just this time');
    expect(save).not.toHaveBeenCalled();
    press('Change');
    fireEvent.change(field('Name'), { target: { value: 'From now on' } });
    press('Save to routine');
    await waitFor(() => expect(screen.getByTestId('step-change')).toHaveTextContent('Saved'));
    expect(screen.getByRole('heading')).toHaveTextContent('From now on');
    press('End');
    expect(finish).toHaveBeenCalledExactlyOnceWith([]);
  });
});
