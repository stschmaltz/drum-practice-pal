import '@testing-library/jest-dom/vitest';
// IndexedDB for the offline store (Dexie); jsdom has none.
import 'fake-indexeddb/auto';
import { onlineManager } from '@tanstack/react-query';
import { resetUpdateWaiting } from '@/features/offline/appUpdate';
import { clearOfflineData } from '@/features/offline/offlineData';
import { offlineDb } from '@/features/offline/offlineDb';
import { resetUploadRuns } from '@/features/library/uploadRunStore';
import { clearVisitSittings } from '@/features/practice/visitSittings';
import { clearSignedOutReason } from '@/lib/signedOutReason';
import { resetTokenRecoverySignal } from '@/lib/tokenRecoverySignal';

// Each test starts online, with nothing stored on the "device" by the one before.
afterEach(async () => {
  onlineManager.setOnline(true);
  resetUpdateWaiting();
  // The visit's sittings are module state: no test starts with another's practice.
  clearVisitSittings();
  // So are the uploads under way and the last one's report.
  resetUploadRuns();
  // Likewise "a refresh for a refused read is out": a test may leave one unanswered.
  resetTokenRecoverySignal();
  // And why the last test's page was signed out.
  clearSignedOutReason();
  await clearOfflineData();
  // A sign-out keeps the writes still unsent (13.05a); the next test's device has none.
  await offlineDb.outbox.clear();
});

// jsdom's Blob has no arrayBuffer(), which the upload flow reads files with.
if (typeof Blob !== 'undefined' && !('arrayBuffer' in Blob.prototype)) {
  Object.defineProperty(Blob.prototype, 'arrayBuffer', {
    value(this: Blob) {
      return new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
        reader.readAsArrayBuffer(this);
      });
    },
  });
}

// Per-device preferences (the single-key shortcuts switch) live in localStorage, which
// jsdom keeps for the whole file: start every test from a device that has saved nothing.
// Node-environment files have no window, and nothing of theirs to clear.
afterEach(() => {
  if (typeof window !== 'undefined') window.localStorage.clear();
});

// jsdom's window.scrollTo only reports that it isn't implemented. The song page ends a smooth
// scroll with it at every fold (useStaysOnScreen); a test that cares spies on it.
if (typeof window !== 'undefined') window.scrollTo = () => {};
