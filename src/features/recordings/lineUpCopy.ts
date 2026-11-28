/**
 * The words of the line-up under a video (Unit 19): what it shows and what
 * its live region says. In a module of its own, with no component, so the
 * components, the API's error and tests share them.
 */
import { videoClockLabel } from './videoClock';

export const LINE_UP_COPY = {
  prompt: 'Line the tab up: when bar 1 starts, press',
  now: 'Bar 1 starts now',
  again: 'Line up again',
  cancel: 'Cancel',
  type: 'Type a time',
  typedLabel: 'Bar 1 starts at',
  typedPlaceholder: '0:07.25',
  typedSave: 'Save',
  typedInvalid: 'A time in the video, like 0:07 or 1:23.5',
  earlier: 'Tab earlier',
  later: 'Tab later',
  follow: 'Follow',
  drifting: 'Drifting? Nudge the tab.',
  firstTap: 'Press Play on the video once. After that, Space and a tap on a bar work it.',
  unavailable: 'The tab can’t follow this video: its player isn’t answering here.',
  offline: 'You’re offline. Lining the tab up needs a connection.',
  /**
   * Offline under a video that had loaded and so stays (RecordingBox): said before it
   * happens, since YouTube's player shows only its own spinner when it runs out. Short on
   * purpose: it has to fit the message's cell on a 320 px phone with text at 125%, and the
   * locked buttons beside it already say that lining up waits for the connection.
   */
  offlineVideoKept: 'You’re offline. The video may run out.',
  playFirst: 'Press Play on the video first.',
  saveFailed: 'Couldn’t save the line-up.',
  changed: 'This recording was changed somewhere else.',
} as const;

/** Where bar 1 is, for the line and for the live region. */
export const barOneLabel = (barOneSeconds: number) => `Bar 1 at ${videoClockLabel(barOneSeconds)}`;

/** Said when "Bar 1 starts now" or a typed time has lined the tab up. */
export const linedUpSaying = (barOneSeconds: number) => `Lined up. ${barOneLabel(barOneSeconds)}.`;

/** Said at each nudge: where bar 1 is now. */
export const nudgedSaying = (barOneSeconds: number) => `${barOneLabel(barOneSeconds)}.`;
