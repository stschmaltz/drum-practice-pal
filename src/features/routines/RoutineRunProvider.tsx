import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { UNSAFE_NavigationContext, useLocation, useNavigate, type Location } from 'react-router';
import { useSignedInUser } from '@/lib/auth';
import { randomUuid } from '@/lib/randomUuid';
import { FREE_PRACTICE_PATH } from '@/lib/routes';
import { clearPosition, rememberPosition } from './routinePosition';
import { hasOwnScreen } from './routine';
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

/** The browser's own account of where it is. React's location follows it, sometimes late. */
interface BrowserHistory {
  location: Location;
  action: 'POP' | 'PUSH' | 'REPLACE';
}

interface Step {
  go: trails.Go;
  path: string;
  state: trails.Place | { openRoutines: true } | null;
}

/** Longer than any Back takes to be made, in case one never is. */
const MOVE_LOST_MS = 3000;

/**
 * The trail's moves, made by the browser one at a time. A Back is only asked for, and is
 * done when `popstate` says so, so whatever is pressed meanwhile waits for it here.
 */
function useMoves(landed: (action: BrowserHistory['action']) => void) {
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const browser = navigator as unknown as BrowserHistory;
  const navigate = useNavigate();
  const queue = useRef<Step[]>([]);
  const asked = useRef<{ to: string; timer: number } | null>(null);
  const latest = useRef({ landed, navigate });
  useLayoutEffect(() => {
    latest.current = { landed, navigate };
  });

  const { current: moves } = useRef({
    browser,
    busy: () => asked.current !== null || queue.current.length > 0,
    /** Where the browser will stand once what has been asked for is done. */
    heading: () => asked.current?.to ?? idOf(browser.location),
    make(step: Step) {
      queue.current.push(step);
      if (!asked.current) moves.drain();
    },
    /** `how` the browser got to where it is. Its own word for it can be a popstate behind. */
    drain(how = browser.action) {
      for (let step = queue.current.shift(); step; step = queue.current.shift()) {
        const { go, path, state } = step;
        if (!('back' in go)) {
          void latest.current.navigate(path, { replace: go.replace, state });
          how = go.replace ? 'REPLACE' : 'PUSH';
          continue;
        }
        const from = browser.location.key;
        void latest.current.navigate(-go.back);
        how = 'POP';
        if (browser.location.key !== from) continue;
        asked.current = { to: go.to, timer: window.setTimeout(moves.lost, MOVE_LOST_MS) };
        return;
      }
      latest.current.landed(how);
    },
    lost() {
      moves.forget();
      latest.current.landed('POP');
    },
    forget() {
      if (asked.current) window.clearTimeout(asked.current.timer);
      asked.current = null;
      queue.current = [];
    },
    popped() {
      // Somewhere else than was asked for: the drummer's own Back came too, and is right.
      if (asked.current && asked.current.to !== idOf(browser.location)) moves.forget();
      if (asked.current) window.clearTimeout(asked.current.timer);
      asked.current = null;
      moves.drain('POP');
    },
  });
  useLayoutEffect(() => {
    window.addEventListener('popstate', moves.popped);
    return () => {
      window.removeEventListener('popstate', moves.popped);
      moves.forget();
    };
  }, [moves]);
  return moves;
}

const idOf = ({ key, state }: Location) => trails.placeOf(state)?.entry ?? key;

/** Where the page still has to get to: an entry, or one not known until a Back is made. */
const ON_ITS_WAY = 'on its way';

function Trail({ children }: { children: ReactNode }) {
  const { id } = useSignedInUser();
  const { store, snapshot } = useStepChanges();
  const location = useLocation();
  const [trail, setTrail] = useState(trails.NO_TRAIL);
  const [target, setTarget] = useState<string | null>(null);
  const moves = useMoves(land);
  const { browser } = moves;
  const visit = trails.visitOf(trail);

  // Two presses can come before one render: each works from what the last one left.
  const latest = useRef(trail);
  const drawn = useRef(location.key);
  useLayoutEffect(() => {
    latest.current = trail;
  }, [trail]);

  /** The trail where the browser stands. Nothing is drawn or decided from a place it has left. */
  function atBrowser(from: trails.Trail, action = browser.action) {
    const now = browser.location;
    if (isBare(from, action)) return from;
    return trails.arrive(from, now.key, trails.placeOf(now.state), action);
  }
  /**
   * The Free practice tab pressed on a click step leads to the page it is on, and replaces
   * the step's entry with a bare one. The step plays on, and its entry is put back.
   */
  function isBare(from: trails.Trail, action = browser.action) {
    const now = browser.location;
    const on = trails.visitOf(from);
    return (
      action === 'REPLACE' &&
      now.pathname === FREE_PRACTICE_PATH &&
      !trails.placeOf(now.state) &&
      !!on &&
      !hasOwnScreen(selectedStep(on, store.getSnapshot()))
    );
  }

  // Read as the page arrives, in the same render: no screen is drawn on the step before.
  const [arrivedAt, setArrivedAt] = useState(location.key);
  if (arrivedAt !== location.key) {
    setArrivedAt(location.key);
    if (target === location.key) setTarget(null);
    if (browser.location.key === location.key && !moves.busy()) setTrail(atBrowser(trail));
  }

  function commit(next: trails.Trail) {
    // Another screen: the page that is going is taken off until the browser's is drawn.
    if (trails.visitOf(next)?.entry !== trails.visitOf(latest.current)?.entry)
      setTarget(ON_ITS_WAY);
    latest.current = next;
    setTrail(next);
  }

  /** The browser has moved, and nothing else is asked of it: what it says now is so. */
  function land(action = browser.action) {
    if (latest.current.run) {
      const next = atBrowser(latest.current, action);
      if (next !== latest.current) commit(next);
    }
    // Back where the page already is, nothing more will come: it is drawn as it stands.
    const { key } = browser.location;
    setTarget((waiting) => (waiting === null || key === drawn.current ? null : key));
  }

  function follow({ trail: next, go }: trails.Move) {
    commit(next);
    const to = trails.visitOf(next);
    // The editor is over the page as it is, whatever address a pedal has given it. The
    // store, not the last render: a swap and the move to it are one press.
    const path = to?.panel
      ? browser.location.pathname + browser.location.search
      : pathFor(selectedStep(to, store.getSnapshot()));
    moves.make({ go, path, state: trails.placeAt(next) });
  }

  useLayoutEffect(() => {
    drawn.current = location.key;
    if (moves.busy() || browser.location.key !== location.key) return;
    const place = trails.placeAt(latest.current);
    if (place && isBare(latest.current))
      moves.make({ go: { replace: true }, path: FREE_PRACTICE_PATH, state: place });
    else land();
    // Each arrival is settled once. What it reads is the browser and the latest trail.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location]);

  // Wherever a step was opened from, this is the place Resume offers after a reload.
  const entry = visit?.entry;
  useLayoutEffect(() => {
    const open = trails.visitOf(latest.current);
    const now = store.getSnapshot();
    const step = selectedStep(open, now);
    if (open?.saved && step) rememberPosition(id, latestPlan(open.saved, now), step.id);
  }, [entry, id, store]);

  function closePanel() {
    const closed = trails.closePanel(latest.current);
    if (closed) follow(closed);
  }

  const navigation: Omit<Navigation, 'moving'> = {
    visit,
    live: trail.run,
    left: trail.left,
    atHome: trails.isAtHome(trail),
    begin(run) {
      const begun = trails.begin({ ...run, id: randomUuid() }, moves.heading(), randomUuid());
      follow(begun);
      return trails.visitOf(begun.trail);
    },
    open(index, retryMs) {
      closePanel();
      const opened = trails.open(latest.current, index, randomUuid(), retryMs);
      follow(opened);
      return trails.visitOf(opened.trail);
    },
    openPanel() {
      const opened = trails.openPanel(latest.current, randomUuid());
      if (opened) follow(opened);
    },
    closePanel,
    leave() {
      closePanel();
      const home = trails.goHome(latest.current);
      if (home) follow(home);
      else {
        // In its turn, after the editor's entry. Where it lands is read as any arrival is.
        const state = { openRoutines: true } as const;
        moves.make({ go: { replace: false }, path: FREE_PRACTICE_PATH, state });
      }
    },
    finish(draft) {
      const { run } = latest.current;
      if (run?.saved) clearPosition(id, run.saved.id);
      follow(trails.finish(latest.current, draft));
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

  // One click step to another is the same page, and the click's player stays.
  const samePage =
    location.pathname === FREE_PRACTICE_PATH && !hasOwnScreen(selectedStep(visit, snapshot));
  const moving = target !== null && target !== location.key && !samePage;
  return <VisitContext value={{ ...navigation, moving }}>{children}</VisitContext>;
}
