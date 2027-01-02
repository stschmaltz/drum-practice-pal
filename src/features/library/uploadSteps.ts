import type { UploadStep } from './songsApi';

/** What the page says a file is at, before its name. */
export const STEP_LABELS: Record<UploadStep, string> = {
  reading: 'Reading',
  checking: 'Checking',
  uploading: 'Uploading',
  saving: 'Saving',
};
