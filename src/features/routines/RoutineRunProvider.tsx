import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { useSignedInUser } from '@/lib/auth';
import { randomUuid } from '@/lib/randomUuid';
import { FREE_PRACTICE_PATH } from '@/lib/routes';
import { clearPosition, rememberPosition } from './routinePosition';
import { latestPlan } from './stepChanges';
import { StepChangesProvider } from './StepChangesProvider';
import { pathFor } from './songStep';
import * as trails from './trail';
import { useStepChanges } from './useStepChanges';
import { selectedStep, VisitContext, type Navigation } from './visit';

/**
 * Keeps the routine being played above every page, so that Back, Forward and a look at
 * another page never lose it. It lives in memory only: a reload ends the run.
 */
export function RoutineRunProvider({ children }: { children: ReactNode }) {
  const { id } = useSignedInUser();
  return (
    <StepChangesProvider key={id}>
      <Trail>{children}</Trail>
    </StepChangesProvider>
  );
}

function Trail({ children }: { children: ReactNode }) {
  const { id } = useSignedInUser();
  const { store, snapshot } = useStepChanges();
  const location = useLocation();
  const type = useNavigationType();
  const navigate = useNavigate();
  const [trail, setTrail] = useState(trails.NO_TRAIL);
  // Read as the browser arrives, in the same render: no screen is drawn on the step before.
  const [arrivedAt, setArrivedAt] = useState(location.key);
  const place = trails.placeOf(location.state);
  const visit = trails.visitOf(trail);
  const onPractice = location.pathname === FREE_PRACTICE_PATH;
  // The Free practice tab pressed on a click step leads to the page it is on, and replaces
  // the step's entry with a bare one. The step plays on, and its entry is put back.
  const bare =
    type === 'REPLACE' && !place && onPractice && !!visit && !selectedStep(visit, snapshot)?.song;
  if (arrivedAt !== location.key) {
    setArrivedAt(location.key);
    if (!bare) setTrail(trails.arrive(trail, location.key, place, type));
  }

  // Two presses can come before one render: each works from what the last one left.
  const latest = useRef(trail);
  useLayoutEffect(() => {
    latest.current = trail;
  }, [trail]);
  function commit(next: trails.Trail) {
    latest.current = next;
    setTrail(next);
  }

  function follow(next: trails.Trail, go: trails.Go) {
    commit(next);
    if ('back' in go) {
      void navigate(-go.back);
      return;
    }
    const to = trails.visitOf(next);
    // The store, not the last render: a swap and the move to it are one press.
    void navigate(pathFor(selectedStep(to, store.getSnapshot())?.song), {
      replace: go.replace,
      state: to && { routine: to.id, entry: to.entry, step: to.index },
    });
  }

  useLayoutEffect(() => {
    if (!bare || !visit) return;
    void navigate(FREE_PRACTICE_PATH, {
      replace: true,
      state: { routine: visit.id, entry: visit.entry, step: visit.index },
    });
  });

  // Wherever a step was opened from, this is the place Resume offers after a reload.
  const entry = visit?.entry;
  useLayoutEffect(() => {
    const open = trails.visitOf(latest.current);
    const now = store.getSnapshot();
    const step = selectedStep(open, now);
    if (open?.saved && step) rememberPosition(id, latestPlan(open.saved, now), step.id);
  }, [entry, id, store]);

  const navigation: Omit<Navigation, 'moving'> = {
    visit,
    live: trail.run,
    left: trail.left,
    atHome: trails.isAtHome(trail),
    begin(run) {
      const next = trails.begin({ ...run, id: randomUuid() }, location.key, randomUuid());
      follow(next, { replace: false });
      return trails.visitOf(next);
    },
    open(index, retryMs) {
      const { trail: next, go } = trails.open(latest.current, index, randomUuid(), retryMs);
      follow(next, go);
      return trails.visitOf(next);
    },
    leave() {
      const home = trails.goHome(latest.current);
      if (home) follow(home.trail, home.go);
      else void navigate(FREE_PRACTICE_PATH, { state: { openRoutines: true } });
    },
    finish(draft) {
      const { run } = latest.current;
      if (run?.saved) clearPosition(id, run.saved.id);
      const { trail: next, go } = trails.finish(latest.current, draft);
      follow(next, go);
      store.start(null);
    },
    remember(kept) {
      // Called as a page goes, when the browser may have arrived in a render that
      // `latest` has yet to hear of: laid over whichever trail stands.
      const keep = (now: trails.Trail): trails.Trail =>
        now.run ? { ...now, run: { ...now.run, ...kept(now.run) } } : now;
      latest.current = keep(latest.current);
      setTrail(keep);
    },
    dropDraft() {
      const { run } = latest.current;
      if (!run || run.saved || run.riff || trails.visitOf(latest.current)) return;
      commit(trails.NO_TRAIL);
      store.start(null);
    },
    forget(planId) {
      const next = trails.forget(latest.current, planId);
      const ended = latest.current.run && !next.run;
      if (next !== latest.current) commit(next);
      if (ended) store.start(null);
      return !!next.run?.over && !next.run.saved;
    },
  };

  // A move made here is known before the browser has made it. Until then the page that is
  // going is taken off, so that its player stops and the next one isn't opened twice. One
  // click step to another is the same page, and the click's player stays.
  const expected = visit?.entry ?? null;
  const known = place && (place.routine === trail.run?.id || place.routine === trail.left?.run);
  const settled = expected === (known ? place.entry : null);
  const samePage = onPractice && !(visit && selectedStep(visit, snapshot)?.song);
  return (
    <VisitContext value={{ ...navigation, moving: !settled && !samePage }}>{children}</VisitContext>
  );
}
