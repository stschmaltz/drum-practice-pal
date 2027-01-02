import { Navigate, Outlet, useLocation, useNavigationType } from 'react-router';
import { FREE_PRACTICE_PATH } from '@/lib/routes';
import { pathFor } from './songStep';
import { useStepChanges } from './useStepChanges';
import { selectedStep, useRoutineVisit } from './visit';

/** The three players a routine's steps open. Each song step is mounted afresh. */
export function RoutineRoutes() {
  const navigation = useRoutineVisit();
  const { snapshot } = useStepChanges();
  const { pathname, search, state } = useLocation();
  const type = useNavigationType();
  if (navigation?.moving) return null;
  const visit = navigation?.visit;
  const step = selectedStep(visit, snapshot);
  const path = pathFor(step?.song);
  // Come back to, an entry can still have the address of a song swapped for another since,
  // or of a loop the pedal had moved on to. The step is what it plays now. Its editor
  // closing is no coming back: the page stays on whatever it was playing.
  if (type === 'POP' && visit?.returned && step && path !== pathname + search)
    return <Navigate to={path} state={state as unknown} replace />;
  const key = pathname === FREE_PRACTICE_PATH ? 'practice' : (visit?.entry ?? 'independent');
  return <Outlet key={key} />;
}
