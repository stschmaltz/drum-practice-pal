import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { offlineGeneration } from '@/features/offline/offlineData';
import { useSignedInUser } from '@/lib/auth';
import { isOnline } from '@/lib/network';
import { driveUploadRun } from './driveUploadRun';
import type { PickedFile, UploadRun } from './uploadRun';
import {
  addUploads,
  cancelUploadRun,
  dismissUploadRun,
  retryUploadRun,
  showingUploadRun,
  subscribeUploadRuns,
  uploadRunOf,
  type UploadSlot,
} from './uploadRunStore';
import { useUploadSongs } from './useSongs';

export interface UploadRunControls {
  /** The run under way or its report; null when there is nothing to say. */
  run: UploadRun | null;
  /** Files picked or dropped: a run, or more for the one under way. Offline they are only listed. */
  add: (picked: readonly PickedFile[]) => void;
  cancel: () => void;
  /** Refuses offline. */
  retry: () => void;
  dismiss: () => void;
}

/** The signed-in user's uploads, for the page that shows them. */
export function useUploadRun(): UploadRunControls {
  const { id: userId } = useSignedInUser();
  const { mutate } = useUploadSongs();
  const run = useSyncExternalStore(
    subscribeUploadRuns,
    useCallback(() => uploadRunOf(userId), [userId]),
  );
  useEffect(() => showingUploadRun(userId), [userId]);

  const drive = (slot: UploadSlot | null) => {
    if (!slot) return;
    const signedInAt = offlineGeneration();
    mutate((upload) => driveUploadRun(slot, signedInAt, upload));
  };

  return {
    run,
    add: (picked) => drive(addUploads(userId, picked, isOnline())),
    cancel: () => cancelUploadRun(userId),
    retry: () => {
      if (isOnline()) drive(retryUploadRun(userId));
    },
    dismiss: () => dismissUploadRun(userId),
  };
}
