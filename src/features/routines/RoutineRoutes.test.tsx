import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { expect, it } from 'vitest';
import { AuthContext } from '@/lib/auth';
import { settle, signedInAs } from '@/test/render';
import { DEFAULT_FREE_METER } from '@/features/freePractice/clickScore';
import { useContext, useLayoutEffect } from 'react';
import { SongRoutine } from './SongRoutine';
import { SongClockContext } from './songClock';
import { VisitContext } from './visit';
import { RoutineRoutes } from './RoutineRoutes';
import { useRoutineVisit, type RoutineVisit } from './visit';

const privateCue = 'Listen to the bass in the turnaround';
const visit: RoutineVisit = {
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
      <button type="button" onClick={() => navigation?.move(visit)}>
        Start
      </button>
      <output data-testid="browser-state">{JSON.stringify(location.state)}</output>
      <p>{navigation?.visit?.steps[0]?.cue ?? 'Independent'}</p>
    </>
  );
}

function routes(account: string) {
  return (
    <AuthContext value={signedInAs(account)}>
      <MemoryRouter>
        <Routes>
          <Route element={<RoutineRoutes />}>
            <Route path="*" element={<CurrentVisit />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext>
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
        value={{
          visit: current,
          move: (next) => {
            current = next;
          },
        }}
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
  const navigation = { visit, move: () => {} };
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
