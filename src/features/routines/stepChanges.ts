/**
 * What the drummer has changed in the run being played, and what of it the routine has
 * yet to be told. It outlives a step and a screen: a save can be answered after the next
 * song has opened, or after End.
 *
 * Two layers over a step, by its id. `kept` was asked for from now on and isn't known to
 * be in the routine yet. `once` is for this run alone and lies on top.
 */
import { isOnline } from '@/lib/network';
import type { RoutineStep } from './routine';
import { isConflict, isTargetGone } from './routinesApi';
import {
  sameSteps,
  validatePlan,
  writeFor,
  type RoutineIdentity,
  type RoutineWrite,
  type SavedRoutine,
} from './savedRoutine';

/** A named exercise still to be made, under an id of its own so that a retry makes no second one. */
export interface NewPractice {
  id: string;
  name: string;
}

interface StepChange {
  step: RoutineStep;
  /** What the step is, while it has no exercise of its own. One is made only for `kept`. */
  create?: NewPractice;
}

/**
 * Why a change isn't in the routine. `conflict`: changed on another device, so it never
 * will be. `gone`: something else in the routine was deleted. Only `offline` and `failed`
 * can come right by asking again.
 */
export type SaveProblem = 'offline' | 'failed' | 'gone' | 'conflict';

/** A change asked for from now on, in a run that isn't on show any more. */
export interface UnsavedChange {
  planId: string;
  /** The routine's. */
  name: string;
  /** The steps', as changed. */
  labels: readonly string[];
  problem: SaveProblem;
}

export interface ChangesSnapshot {
  /** The routine being run, as last saved from here. Null for a draft and for the riff. */
  plan: SavedRoutine | null;
  kept: Readonly<Record<string, StepChange>>;
  once: Readonly<Record<string, StepChange>>;
  /** Steps whose change has reached the routine in this run. */
  savedIds: readonly string[];
  saving: boolean;
  problem: SaveProblem | null;
  /** Any run's save is under way, an ended one's too. */
  busy: boolean;
  /** What the routines still lack, of this run and of those that have ended. */
  unsaved: readonly UnsavedChange[];
}

interface Connection {
  save: (write: RoutineWrite) => Promise<SavedRoutine>;
  /** Answers with the exercise that has the name, made now or already there. */
  name: (practice: NewPractice) => Promise<{ id: string }>;
  /** A save landed: whatever remembers the routine by its revision moves on. */
  landed: (before: RoutineIdentity, saved: SavedRoutine) => void;
}

interface Run extends Omit<ChangesSnapshot, 'busy' | 'unsaved'> {
  /** Sent, and never answered: it may be in the routine. */
  unanswered: RoutineWrite | null;
}

const newRun = (plan: SavedRoutine | null): Run => ({
  plan,
  kept: {},
  once: {},
  savedIds: [],
  saving: false,
  problem: null,
  unanswered: null,
});

/** The run's steps, with everything changed in it. */
export function playedSteps(
  steps: readonly RoutineStep[],
  { kept, once }: Pick<ChangesSnapshot, 'kept' | 'once'>,
): readonly RoutineStep[] {
  return steps.map((step) => (once[step.id] ?? kept[step.id])?.step ?? step);
}

/** The steps with only what was asked for from now on: what the draft takes when its run ends. */
export function keptSteps(
  steps: readonly RoutineStep[],
  { kept }: Pick<ChangesSnapshot, 'kept'>,
): RoutineStep[] {
  return steps.map((step) => kept[step.id]?.step ?? step);
}

/** The routine as this run last saved it, or as it was given. */
export function latestPlan<T extends RoutineIdentity>(
  plan: T,
  snapshot: Pick<ChangesSnapshot, 'plan'>,
): T | SavedRoutine {
  return snapshot.plan?.id === plan.id ? snapshot.plan : plan;
}

/** Whether "Save to routine" can lead anywhere: not once another device has changed it. */
export const canKeep = ({ problem }: Pick<ChangesSnapshot, 'problem'>) => problem !== 'conflict';

/** Whether asking again can help. Offline it waits for the connection, which the caller knows. */
export const canRetry = ({ problem }: Pick<ChangesSnapshot, 'problem'>) =>
  problem === 'offline' || problem === 'failed';

/** An answer with a code is the server's no: nothing was written. Without one, nobody knows. */
function wasRefused(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code !== ''
  );
}

function problemOf(error: unknown): SaveProblem {
  if (isConflict(error)) return 'conflict';
  if (isTargetGone(error)) return 'gone';
  return !isOnline() && !wasRefused(error) ? 'offline' : 'failed';
}

export class StepChanges {
  private run = newRun(null);
  /** Ended with something asked for and not known to be saved. Kept until it is, or let go. */
  private ended: Run[] = [];
  private sending = 0;
  private connection: Connection | null = null;
  private listeners = new Set<() => void>();
  private snapshot: ChangesSnapshot = { ...this.run, busy: false, unsaved: [] };

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getSnapshot = () => this.snapshot;

  /** Null once the account's screens have gone: nothing more is sent for it. */
  connect(connection: Connection | null) {
    this.connection = connection;
  }

  /**
   * A run begins, or ends with null. What the last one asked for from now on is still sent,
   * or waits here. Started again as it was, its routine has it in the run from the first step.
   */
  start(plan: SavedRoutine | null) {
    if (this.run.plan && hasKept(this.run)) this.ended.push(this.run);
    const waiting = this.ended.find(
      (run) =>
        run.plan?.id === plan?.id &&
        run.plan?.revision === plan?.revision &&
        !run.saving &&
        canRetry(run),
    );
    if (waiting) {
      this.ended = this.ended.filter((run) => run !== waiting);
      waiting.once = {};
      waiting.savedIds = [];
    }
    this.run = waiting ?? newRun(plan);
    this.publish();
  }

  /** The connection is back. A run on show offers its save: these have nowhere to. */
  reconnected() {
    for (const run of this.ended) if (canRetry(run)) void this.send(run);
  }

  /** Sends again what this routine still lacks, or lets it go. */
  retryPlan(planId: string) {
    for (const run of [...this.ended, this.run])
      if (run.plan?.id === planId && canRetry(run)) void this.send(run);
  }
  discard(planId: string) {
    this.ended = this.ended.filter((run) => run.plan?.id !== planId);
    if (this.run.plan?.id === planId) {
      this.run.kept = {};
      if (canRetry(this.run)) this.run.problem = null;
    }
    this.publish();
  }

  /** Changes one step of this run, at once. `keep` is "from now on". */
  change(step: RoutineStep, { keep, create }: { keep: boolean; create?: NewPractice }) {
    const { run } = this;
    const { id } = step;
    const change = create ? { step, create } : { step };
    if (!keep) {
      run.once = { ...run.once, [id]: change };
      this.publish();
      return;
    }
    run.once = without(run.once, id);
    run.savedIds = run.savedIds.filter((saved) => saved !== id);
    const saved = run.plan?.steps.find((planned) => planned.id === id);
    // Put back as it is saved, there is nothing to send, unless a save that was sent may
    // have changed that meanwhile.
    if (saved && !create && !run.saving && !run.unanswered && sameSteps([saved], [step])) {
      run.kept = without(run.kept, id);
      if (!Object.keys(run.kept).length && run.problem !== 'conflict') run.problem = null;
      this.publish();
      return;
    }
    run.kept = { ...run.kept, [id]: change };
    if (!run.plan) run.savedIds = [...run.savedIds, id];
    this.publish();
    void this.send(run);
  }

  /** Sends what the routine still lacks, all of it: each was asked for by name. */
  retry() {
    void this.send(this.run);
  }

  private publish() {
    this.ended = this.ended.filter(hasKept);
    const { plan, kept, once, savedIds, saving, problem } = this.run;
    const unsaved = [...this.ended, this.run].flatMap(unsavedOf);
    const busy = this.sending > 0;
    this.snapshot = { plan, kept, once, savedIds, saving, problem, busy, unsaved };
    for (const listener of this.listeners) listener();
  }

  private async send(run: Run) {
    // A change made while one is out goes with the loop below, once its answer is in.
    if (run.saving || !run.plan || !canKeep(run)) return;
    run.saving = true;
    run.problem = null;
    this.sending += 1;
    this.publish();
    run.problem = await this.sendAll(run);
    run.saving = false;
    this.sending -= 1;
    this.publish();
  }

  private async sendAll(run: Run): Promise<SaveProblem | null> {
    for (;;) {
      const waiting = Object.entries(run.kept);
      const { connection } = this;
      if (!waiting.length || !run.plan) return null;
      if (!connection) return 'failed';
      if (!isOnline()) return 'offline';
      const steps = keptSteps(run.plan.steps, run);
      const lost = run.unanswered;
      const toName = waiting.find(([, change]) => change.create);
      try {
        if (lost && !sameSteps(lost.steps, steps)) {
          // It may have landed. Asked again whole it is answered with its revision either
          // way, and only then can anything newer be saved on top of it.
          await this.deliver(run, lost, connection);
        } else if (toName) {
          const [id, change] = toName;
          const create = change.create!;
          const practice = await connection.name(create);
          // The step may have been changed again while the name was on its way, for now or
          // from now on. New words on the same drill take it, and another swap doesn't.
          run.kept = withPractice(run.kept, id, create, practice.id);
          run.once = withPractice(run.once, id, create, practice.id);
          this.publish();
        } else {
          // Refused here it was never sent, and must not wait as if it might have landed.
          if (validatePlan(run.plan.name, steps)) return 'failed';
          await this.deliver(run, writeFor({ ...run.plan, steps }, lost), connection);
          for (const [id, change] of waiting) {
            if (run.kept[id] !== change) continue;
            run.kept = without(run.kept, id);
            run.savedIds = [...run.savedIds, id];
          }
          this.publish();
        }
      } catch (error) {
        return problemOf(error);
      }
    }
  }

  private async deliver(run: Run, write: RoutineWrite, connection: Connection) {
    const before = run.plan!;
    run.unanswered = write;
    try {
      const saved = await connection.save(write);
      run.unanswered = null;
      run.plan = saved;
      connection.landed(before, saved);
    } catch (error) {
      if (wasRefused(error)) run.unanswered = null;
      throw error;
    }
  }
}

const hasKept = (run: Run) => Object.keys(run.kept).length > 0;

function unsavedOf(run: Run): UnsavedChange[] {
  const { plan, problem, saving } = run;
  if (!plan || !problem || saving || !hasKept(run)) return [];
  const labels = Object.values(run.kept).map(({ step }) => step.label);
  return [{ planId: plan.id, name: plan.name, labels, problem }];
}

function withPractice(
  changes: Readonly<Record<string, StepChange>>,
  id: string,
  { id: made }: NewPractice,
  practiceId: string,
) {
  const change = changes[id];
  if (change?.create?.id !== made) return changes;
  return { ...changes, [id]: { step: { ...change.step, practiceId } } };
}

function without<T>(record: Readonly<Record<string, T>>, id: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => key !== id));
}
