import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { expect, it } from 'vitest';
import { AuthContext } from '@/lib/auth';
import { settle, signedInAs } from '@/test/render';
import { DEFAULT_FREE_METER } from '@/features/freePractice/clickScore';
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
