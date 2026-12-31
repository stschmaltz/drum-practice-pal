/**
 * The rules of a run of uploads: the files picked or dropped together, taken
 * one after another in the order given. Pure: each function takes a run and
 * returns the next one. uploadRunStore.ts keeps the run, driveUploadRun.ts
 * does the uploading, and UploadPanel draws it.
 *
 * One file's failure stops nothing. What stops a run is anything that would
 * fail every file after it too: a Cancel, no connection, a sign-in that has
 * run out, a sign-out, or several failures in a row (a connection that says
 * it is online and answers nothing). The files left are then said as not
 * uploaded rather than tried one by one to fail.
 *
 * No file handed over goes without a word: one picked or dropped while a run
 * is going joins its end (`joinRun`), one that can't be started is in the
 * report with the reason, and a report with files not added is carried on by
 * the next pick (`startRun`), not replaced: only Dismiss puts those away.
 */
import type { FailureKind } from '@/lib/errorCopy';
import type { LibrarySong, Song } from './songForm';
import { NO_DRUM_TRACK_MEANS } from './songMetadata';
import type { UploadStep } from './songsApi';

/** A file as it was picked or dropped. A dropped folder comes as a file that can't be read. */
export interface PickedFile {
  file: File;
  folder: boolean;
}

export type StopReason = 'cancelled' | 'offline' | 'signIn' | 'failing' | 'signedOut';

/** `file`: refused for what it is, on this device, so trying it again can't help. */
type FailureWhy = FailureKind | 'file';

export type FileOutcome =
  | { kind: 'added'; song: LibrarySong }
  | { kind: 'duplicate'; song: Song }
  | { kind: 'failed'; why: FailureWhy; copy: string }
  | { kind: 'cancelled' };

export type FileState =
  | { kind: 'queued' }
  | { kind: 'uploading'; step: UploadStep }
  | { kind: 'notTried'; reason: StopReason }
  | FileOutcome;

export interface RunFile extends PickedFile {
  /** Its own in the run, rising in the order given. */
  id: number;
  /** Which go it is in: the first, or a "Try again" after it. */
  go: number;
  state: FileState;
}

export interface UploadRun {
  files: readonly RunFile[];
  go: number;
  /**
   * How many of this go's latest files failed for the server's sake. Kept, not
   * counted from the files: one picked again takes its failure off the list.
   */
  failures: number;
  stopped: StopReason | null;
}

/** This many files failing one after another for want of the server's answer stop the run. */
export const FAILURES_IN_A_ROW = 3;

/**
 * A run of the files picked. A report that still has files to act on isn't
 * replaced: the run carries it on, as if they had joined it a moment earlier,
 * so what wasn't added stays listed. One with nothing left to act on is over.
 */
export function startRun(
  picked: readonly PickedFile[],
  report: UploadRun | null = null,
): UploadRun {
  const go = (report?.go ?? 0) + 1;
  const before = report === null || canForget(report) ? [] : report.files;
  const files = withPicked(before, picked, go, { kind: 'queued' });
  return { files, go, failures: 0, stopped: null };
}

/**
 * The files with more at their end. One listed as not added and now picked
 * again gives way to its new go, or a song in the library by then would still
 * be listed as not. By name, one for one, which is how the report names them;
 * the file itself may have changed since.
 */
function withPicked(
  files: readonly RunFile[],
  picked: readonly PickedFile[],
  go: number,
  state: FileState,
): RunFile[] {
  const names = picked.map(({ file }) => file.name);
  const kept = files.filter((file) => {
    const again = REPORT_ORDER.includes(file.state.kind) ? names.indexOf(file.file.name) : -1;
    if (again === -1) return true;
    names.splice(again, 1);
    return false;
  });
  const firstId = (kept.at(-1)?.id ?? -1) + 1;
  return [...kept, ...picked.map((pick, i) => ({ ...pick, id: firstId + i, go, state }))];
}

/**
 * The run with more files at its end, in the go under way: they go up after
 * the rest. A run that is stopping starts nothing more, so there they are not
 * uploaded, for the same reason as the rest.
 */
export function joinRun(run: UploadRun, picked: readonly PickedFile[]): UploadRun {
  const state: FileState =
    run.stopped === null ? { kind: 'queued' } : { kind: 'notTried', reason: run.stopped };
  return { ...run, files: withPicked(run.files, picked, run.go, state) };
}

const isUnsettled = ({ state }: RunFile) => state.kind === 'queued' || state.kind === 'uploading';

/** True between two files as well as during one. */
export function isRunning(run: UploadRun | null): boolean {
  return run !== null && run.files.some(isUnsettled);
}

export function nextQueued(run: UploadRun): RunFile | null {
  return run.files.find(({ state }) => state.kind === 'queued') ?? null;
}

function withState(run: UploadRun, id: number, state: FileState): UploadRun {
  return { ...run, files: run.files.map((file) => (file.id === id ? { ...file, state } : file)) };
}

export function withStep(run: UploadRun, id: number, step: UploadStep): UploadRun {
  return withState(run, id, { kind: 'uploading', step });
}

export function withOutcome(run: UploadRun, id: number, outcome: FileOutcome): UploadRun {
  const failures = failuresAfter(run.failures, outcome);
  const settled = { ...withState(run, id, outcome), failures };
  if (outcome.kind !== 'failed') return settled;
  if (outcome.why === 'signIn') return stopRun(settled, 'signIn');
  return failures >= FAILURES_IN_A_ROW ? stopRun(settled, 'failing') : settled;
}

/** A file refused on the device says nothing about the server, either way. */
function failuresAfter(failures: number, outcome: FileOutcome): number {
  if (outcome.kind !== 'failed') return 0;
  return outcome.why === 'file' ? failures : failures + 1;
}

/** Starts none of the files still queued. The one under way keeps its own ending. */
export function stopRun(run: UploadRun, reason: StopReason): UploadRun {
  if (!isRunning(run) || run.stopped !== null) return run;
  return {
    ...run,
    stopped: reason,
    files: run.files.map((file) =>
      file.state.kind === 'queued' ? { ...file, state: { kind: 'notTried', reason } } : file,
    ),
  };
}

/**
 * Whether Cancel has anything to act on: files not started, or a current one
 * whose insert hasn't begun (past that it can't be cancelled safely).
 */
export function canCancel(run: UploadRun): boolean {
  if (run.stopped !== null) return false;
  return run.files.some(
    ({ state }) =>
      state.kind === 'queued' || (state.kind === 'uploading' && state.step !== 'saving'),
  );
}

/** Whether another try could end differently. Not for a file refused for what it is, or a duplicate. */
function canRetry({ state }: RunFile): boolean {
  if (state.kind === 'failed') return state.why !== 'file';
  return state.kind === 'cancelled' || state.kind === 'notTried';
}

export function retryCount(run: UploadRun): number {
  return run.files.filter(canRetry).length;
}

/** The same run with those files queued again; what is settled for good stays in its report. */
export function retryRun(run: UploadRun): UploadRun {
  const go = run.go + 1;
  return {
    go,
    failures: 0,
    stopped: null,
    files: run.files.map((file) =>
      canRetry(file) ? { ...file, go, state: { kind: 'queued' } } : file,
    ),
  };
}

/** While a run is stopping: how many of its files it won't start. */
export function uploadsLeftOut(run: UploadRun): number {
  if (run.stopped === null) return 0;
  return run.files.filter(({ go, state }) => go === run.go && state.kind === 'notTried').length;
}

export interface RunProgress {
  position: number;
  total: number;
  done: number;
  fileName: string;
  step: UploadStep;
}

/** Where this go has got to. */
export function progressOf(run: UploadRun): RunProgress {
  const files = run.files.filter((file) => file.go === run.go);
  const done = files.filter((file) => !isUnsettled(file)).length;
  const current = files.find(({ state }) => state.kind === 'uploading');
  const shown = current ?? files.find(({ state }) => state.kind === 'queued');
  // By its place, not by how many are done: a Cancel settles the files after it at once.
  const position = shown ? files.indexOf(shown) + 1 : files.length;
  return {
    position,
    total: files.length,
    done: shown ? position - 1 : done,
    fileName: shown?.file.name ?? '',
    step: current?.state.kind === 'uploading' ? current.state.step : 'reading',
  };
}

export interface RunTally {
  added: number;
  duplicates: number;
  failed: number;
  notUploaded: number;
}

export function tallyOf(run: UploadRun): RunTally {
  const count = (...kinds: FileState['kind'][]) =>
    run.files.filter(({ state }) => kinds.includes(state.kind)).length;
  return {
    added: count('added'),
    duplicates: count('duplicate'),
    failed: count('failed'),
    notUploaded: count('cancelled', 'notTried'),
  };
}

export function summaryText(run: UploadRun): string {
  const { added, duplicates, failed, notUploaded } = tallyOf(run);
  return [
    `${added === 0 ? 'None' : added} added`,
    duplicates > 0 && `${duplicates} already in your library`,
    failed > 0 && `${failed} couldn't be added`,
    notUploaded > 0 && `${notUploaded} not uploaded`,
  ]
    .filter((part) => part !== false)
    .join(', ');
}

/** Fixed copy for why a file wasn't tried, to go after a colon. */
export const NOT_TRIED_BECAUSE: Record<StopReason, string> = {
  cancelled: 'you cancelled first.',
  offline: 'there was no connection.',
  signIn: 'your sign-in ran out first.',
  failing: 'the files before it kept failing.',
  signedOut: 'you were signed out first.',
};

/** Failures, then files never tried, then duplicates: what may need something done comes first. */
const REPORT_ORDER: FileState['kind'][] = ['failed', 'cancelled', 'notTried', 'duplicate'];

export function notAdded(run: UploadRun): RunFile[] {
  return REPORT_ORDER.flatMap((kind) => run.files.filter(({ state }) => state.kind === kind));
}

/** Fixed copy for why a file isn't in the library by this run; empty for one that is, or may yet be. */
export function whyNotAdded({ state }: RunFile): string {
  switch (state.kind) {
    case 'failed':
      return state.copy;
    case 'cancelled':
      return `Not uploaded: ${NOT_TRIED_BECAUSE.cancelled}`;
    case 'notTried':
      return `Not uploaded: ${NOT_TRIED_BECAUSE[state.reason]}`;
    case 'duplicate':
      return `Already in your library as “${state.song.title}”.`;
    default:
      return '';
  }
}

const DRUMLESS_NAMED = 3;

/** NO_DRUM_TRACK_NOTE for the whole run: the songs it is about, a few by name. Null for none. */
export function drumlessNote(run: UploadRun): string | null {
  const titles = run.files.flatMap(({ state }) =>
    state.kind === 'added' && state.song.drum_track_index === null ? [`“${state.song.title}”`] : [],
  );
  if (titles.length === 0) return null;
  const named = titles.slice(0, DRUMLESS_NAMED);
  const more = titles.length - named.length;
  const last = more > 0 ? `${more} more` : named.pop();
  const list = named.length > 0 ? `${named.join(', ')} and ${last}` : last;
  return `No drum track found in ${list}. ${NO_DRUM_TRACK_MEANS}`;
}

/**
 * Whether leaving the page, or the next pick, may drop the run: it is over and
 * nothing is left to act on. A single file's outcome is one line, said once,
 * as it always was.
 */
export function canForget(run: UploadRun): boolean {
  if (isRunning(run)) return false;
  const { failed, notUploaded } = tallyOf(run);
  return run.files.length === 1 || failed + notUploaded === 0;
}

export function leftOutText(count: number): string {
  return `${count === 1 ? '1 file' : `${count} files`} won't be uploaded.`;
}

const SAID_EVERY = 10;

/**
 * What the live region holds for a run of several files: its start, files
 * that join it (the new total, once), every tenth file and its ending. The
 * steps and names go by on screen only.
 */
export function runAnnouncement(run: UploadRun | null): string {
  if (run === null || run.files.length === 1) return '';
  if (!isRunning(run)) return `${summaryText(run)}.`;
  const leftOut = uploadsLeftOut(run);
  if (leftOut > 0) return `Stopping. ${leftOutText(leftOut)}`;
  const { done, total } = progressOf(run);
  const tens = Math.floor(done / SAID_EVERY) * SAID_EVERY;
  if (tens === 0) return `Uploading ${total === 1 ? '1 file' : `${total} files`}.`;
  return `${tens} of ${total} files done.`;
}
