import type { SessionRecord } from '@/features/practice/sessionTracker';
import { loopRow } from '@/test/loopTable';
import { sessionNoticeKind } from './sessionNotice';

const session = (loopId: string): SessionRecord => ({
  id: `session-${loopId}`,
  loopId,
  startedAt: '2026-11-28T10:00:00.000Z',
  durationSeconds: 45,
  speedRatio: 0.8,
  repeats: 3,
});

const nothing = { unsaved: [], waiting: [], lastLogged: null };
const verse = loopRow('verse');
const shown = { online: true, showLogged: true, loops: [verse] };

describe('sessionNoticeKind', () => {
  it('says nothing with nothing to say', () => {
    expect(sessionNoticeKind(nothing, shown)).toBeNull();
  });

  it('a session that couldn’t be saved comes before everything else, online or not', () => {
    const tracker = {
      unsaved: [session('verse')],
      waiting: [session('verse')],
      lastLogged: session('verse'),
    };
    expect(sessionNoticeKind(tracker, shown)).toBe('unsaved');
    expect(sessionNoticeKind(tracker, { ...shown, online: false })).toBe('unsaved');
    expect(sessionNoticeKind(tracker, { ...shown, showLogged: false })).toBe('unsaved');
  });

  it('a session on its way is “waiting” only while offline: online it is about to be answered', () => {
    const tracker = { ...nothing, waiting: [session('verse')] };
    expect(sessionNoticeKind(tracker, { ...shown, online: false })).toBe('waiting');
    expect(sessionNoticeKind(tracker, shown)).toBeNull();
  });

  it('waiting comes before the session logged before it', () => {
    const tracker = { ...nothing, waiting: [session('verse')], lastLogged: session('verse') };
    expect(sessionNoticeKind(tracker, { ...shown, online: false })).toBe('waiting');
    expect(sessionNoticeKind(tracker, shown)).toBe('logged');
  });

  it('a logged session is said only where a pause says anything', () => {
    const tracker = { ...nothing, lastLogged: session('verse') };
    expect(sessionNoticeKind(tracker, shown)).toBe('logged');
    expect(sessionNoticeKind(tracker, { ...shown, showLogged: false })).toBeNull();
  });

  it('a logged session whose loop has gone says nothing; before the loops are read it is said', () => {
    const tracker = { ...nothing, lastLogged: session('chorus') };
    expect(sessionNoticeKind(tracker, shown)).toBeNull();
    expect(sessionNoticeKind(tracker, { ...shown, loops: [] })).toBeNull();
    expect(sessionNoticeKind(tracker, { ...shown, loops: undefined })).toBe('logged');
  });
});
