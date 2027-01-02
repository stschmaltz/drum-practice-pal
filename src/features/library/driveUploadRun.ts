import { stillCurrent } from '@/features/offline/offlineData';
import { failureCopy, failureKind, UserFacingError } from '@/lib/errorCopy';
import { isOnline } from '@/lib/network';
import { SONG_FILE_MESSAGES } from './songFile';
import { SongFileError, type UploadOptions, type UploadResult } from './songsApi';
import { nextQueued, stopRun, withOutcome, withStep, type FileOutcome } from './uploadRun';
import { updateSlot, type UploadSlot } from './uploadRunStore';

export type UploadOne = (file: File, options: UploadOptions) => Promise<UploadResult>;

/**
 * Uploads a run's files one after another: never two at once, since each is
 * read and parsed on the page's own thread. Between files it asks again
 * whether the rest can go: the connection is there, and the device is still
 * signed in as it was at the press (`signedInAt`, `offlineGeneration()` read
 * then), or the next file would be sent as nobody, or as whoever signed in
 * since. Never rejects: every file ends with an outcome in the run.
 */
export async function driveUploadRun(
  slot: UploadSlot,
  signedInAt: number,
  upload: UploadOne,
): Promise<void> {
  for (;;) {
    if (!stillCurrent(signedInAt)) updateSlot(slot, (run) => stopRun(run, 'signedOut'));
    else if (!isOnline()) updateSlot(slot, (run) => stopRun(run, 'offline'));
    const next = nextQueued(slot.run);
    if (!next) return;
    const { id, file, folder } = next;
    updateSlot(slot, (run) => withStep(run, id, 'reading'));
    let outcome: FileOutcome;
    try {
      // Its bytes can't be read, which would say only that something went wrong.
      if (folder) throw new SongFileError(SONG_FILE_MESSAGES.folder);
      const result = await upload(file, {
        signal: slot.controller.signal,
        onStep: (step) => updateSlot(slot, (run) => withStep(run, id, step)),
      });
      outcome =
        result.kind === 'uploaded'
          ? { kind: 'added', song: result.song }
          : { kind: 'duplicate', song: result.song };
    } catch (error) {
      outcome = failureOutcome(error);
    }
    updateSlot(slot, (run) => withOutcome(run, id, outcome));
  }
}

function failureOutcome(error: unknown): FileOutcome {
  if (error instanceof Error && error.name === 'AbortError') return { kind: 'cancelled' };
  const copy = failureCopy(error);
  if (error instanceof SongFileError) return { kind: 'failed', why: 'file', copy };
  // Copy of the app's own about a leftover wraps what really failed.
  const cause = error instanceof UserFacingError ? (error.cause ?? error) : error;
  return { kind: 'failed', why: failureKind(cause), copy };
}
