import { isOnline } from '@/lib/network';
import type { RecordingStatus } from './recordingPlayer';

/**
 * The precondition of opening a recording, asked by every control that does
 * (the overview's buttons and links out, the play screen's video box):
 * YouTube and Spotify need a connection, and without one the frame would only
 * show the browser's error page. Controls draw themselves off on
 * `useOnline()` and their handlers ask this at the press.
 */
export function canOpenRecording(): boolean {
  return isOnline();
}

/**
 * The click handler of a link that opens a recording and does nothing else:
 * a press the gate refuses goes nowhere (no navigation, no new tab).
 */
export function refuseUnlessCanOpen(event: { preventDefault: () => void }): void {
  if (!canOpenRecording()) event.preventDefault();
}

/**
 * Whether a frame is on the page for a video: always with a connection, and
 * without one only a frame that is already there with its video in it. A
 * video that has loaded plays on from what it has buffered, so taking its
 * frame away at a Wi-Fi blip would be the app stopping it, and starting it
 * from the top when the connection is back (Unit 20 batch 7, D8). A new frame
 * is never made offline: it would hold the browser's error page.
 *
 * `loaded`: the frame on the page said its document arrived while the device
 * was online. That alone doesn't prove a video (a browser reports `load` for
 * its own error page too, when the connection was gone before the device
 * knew), so a frame whose player has said it will never answer isn't kept:
 * its script didn't arrive either, or YouTube refused the video. Taking that
 * one away is what lets the next connection make a frame that asks again.
 */
export function showsVideoFrame({
  online,
  loaded,
  status,
}: {
  online: boolean;
  loaded: boolean;
  status: RecordingStatus;
}): boolean {
  return online || (loaded && status !== 'unavailable');
}
