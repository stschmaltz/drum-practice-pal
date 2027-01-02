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

// React only warns of two children with one key, and then leaves the old one's elements on the
// page: an editor that nothing closed, which every test passed (37a). Here it fails the test.
const sameKeys: string[] = [];
const reportError = console.error;
console.error = (...args: unknown[]) => {
  if (String(args[0]).includes('two children with the same key')) sameKeys.push(String(args[1]));
  reportError(...args);
};
afterEach(() => {
  expect(sameKeys.splice(0), 'children that share a key with a sibling').toEqual([]);
});

// Per-device preferences (the single-key shortcuts switch) live in localStorage, which
// jsdom keeps for the whole file: start every test from a device that has saved nothing.
// Node-environment files have no window, and nothing of theirs to clear.
afterEach(() => {
  if (typeof window !== 'undefined') window.localStorage.clear();
});

// dom-accessibility-api trims each inline child's text, so `More<span> actions</span>` is named
// "Moreactions", which no browser does. It puts a space around a child that isn't inline, as
// `sr-only` and flex children aren't in the app, whose CSS the tests don't load.
if (typeof document !== 'undefined') {
  const style = document.createElement('style');
  // An author rule beats the browser's own `[hidden]`: a hidden span stays hidden.
  style.textContent = 'span:not([hidden]) { display: inline-block }';
  document.head.append(style);
}

// jsdom's window.scrollTo only reports that it isn't implemented. The song page ends a smooth
// scroll with it at every fold (useStaysOnScreen); a test that cares spies on it.
if (typeof window !== 'undefined') window.scrollTo = () => {};
