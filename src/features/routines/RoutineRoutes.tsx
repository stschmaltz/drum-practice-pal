import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { useSignedInUser } from '@/lib/auth';
import { randomUuid } from '@/lib/randomUuid';
import { clearPosition, rememberPosition } from './routinePosition';
import { pathFor } from './songStep';
import { selectedStep, VisitContext, type RoutineVisit } from './visit';

/** The steps live only in memory, above the three players. A reload has no matching visit. */
export function RoutineRoutes() {
  const user = useSignedInUser();
  return <AccountRoutes key={user.id} />;
}

function AccountRoutes() {
  const { id } = useSignedInUser();
  const location = useLocation();
  const navigate = useNavigate();
  const [transition, setTransition] = useState<{
    token: string;
    from: string;
    visit: RoutineVisit;
  } | null>(null);

  function move(visit: RoutineVisit) {
    if (visit.saved) {
      if (visit.index === null) clearPosition(id, visit.saved.id);
      else {
        const step = visit.steps[visit.index];
        if (step) rememberPosition(id, visit.saved, step.id);
      }
    }
    const token = randomUuid();
    setTransition({ token, from: location.key, visit });
    void navigate(pathFor(selectedStep(visit)?.song), { replace: true, state: { routine: token } });
  }

  // Unmount the outgoing player immediately, even if the destination's chunk is still loading.
  if (transition?.from === location.key) return null;
  const state: unknown = location.state;
  const matches =
    transition &&
    typeof state === 'object' &&
    state !== null &&
    'routine' in state &&
    state.routine === transition.token;
  if (transition && !matches) setTransition(null);
  return (
    <VisitContext.Provider value={{ visit: matches ? transition.visit : null, move }}>
      <Outlet key={matches ? transition.token : 'independent'} />
    </VisitContext.Provider>
  );
}
