import { FAILURE_COPY } from '@/lib/errorCopy';
import type { LibrarySong } from './songForm';
import { SONG_FILE_MESSAGES } from './songFile';
import {
  canCancel,
  drumlessNote,
  FAILURES_IN_A_ROW,
  isRunning,
  joinRun,
  nextQueued,
  notAdded,
  runAnnouncement,
  progressOf,
  retryRun,
  startRun,
  stopRun,
  summaryText,
  tallyOf,
  uploadsLeftOut,
  whyNotAdded,
  withOutcome,
  withStep,
  type FileOutcome,
  type UploadRun,
} from './uploadRun';

const song = (title: string, overrides: Partial<LibrarySong> = {}): LibrarySong => ({
  id: title,
  title,
  artist: '',
  original_tempo: 120,
  bar_count: 16,
  drum_track_index: 0,
  created_at: '2026-12-31T00:00:00Z',
  last_practiced_at: null,
  ...overrides,
});
const files = (...names: string[]) =>
  names.map((name) => ({ file: new File(['x'], name), folder: false }));
const added = (title = 'Song'): FileOutcome => ({ kind: 'added', song: song(title) });
const duplicate: FileOutcome = { kind: 'duplicate', song: song('Old') };
const refused: FileOutcome = { kind: 'failed', why: 'file', copy: SONG_FILE_MESSAGES.midi };
const lost: FileOutcome = { kind: 'failed', why: 'network', copy: FAILURE_COPY.network };
const signIn: FileOutcome = { kind: 'failed', why: 'signIn', copy: FAILURE_COPY.signIn };

/** Uploads the next queued file with this outcome, as the driver does. */
function upload(run: UploadRun, outcome: FileOutcome): UploadRun {
  const next = nextQueued(run);
  if (!next) throw new Error('Nothing queued');
  return withOutcome(withStep(run, next.id, 'uploading'), next.id, outcome);
}
const uploadAll = (run: UploadRun, ...outcomes: FileOutcome[]) => outcomes.reduce(upload, run);
const kinds = (run: UploadRun) => run.files.map((file) => file.state.kind);

describe('a run of uploads', () => {
  it('takes the files in the order given, one at a time, and is over once each has an answer', () => {
    let run = startRun(files('a.gp', 'b.gp', 'c.gp'));
    const order: string[] = [];
    for (let next = nextQueued(run); next; next = nextQueued(run)) {
      order.push(next.file.name);
      expect(isRunning(run)).toBe(true);
      run = withStep(run, next.id, 'reading');
      expect(kinds(run).filter((kind) => kind === 'uploading')).toHaveLength(1);
      run = withOutcome(run, next.id, added());
    }
    expect(order).toEqual(['a.gp', 'b.gp', 'c.gp']);
    expect(isRunning(run)).toBe(false);
  });

  it('is still running between two files, when none is being uploaded', () => {
    const run = upload(startRun(files('a.gp', 'b.gp')), added());
    expect(kinds(run)).toEqual(['added', 'queued']);
    expect(isRunning(run)).toBe(true);
  });

  it('says which file of how many, its name and its step', () => {
    let run = startRun(files('a.gp', 'b.gp', 'c.gp'));
    expect(progressOf(run)).toEqual({
      position: 1,
      total: 3,
      done: 0,
      fileName: 'a.gp',
      step: 'reading',
    });
    run = upload(run, refused);
    expect(progressOf(run)).toMatchObject({ position: 2, total: 3, done: 1, fileName: 'b.gp' });
    run = withStep(run, nextQueued(run)!.id, 'saving');
    expect(progressOf(run)).toMatchObject({ position: 2, fileName: 'b.gp', step: 'saving' });
    run = uploadAll(withOutcome(run, 1, added()), added());
    // Over: never "4 of 3".
    expect(progressOf(run)).toMatchObject({ position: 3, total: 3, done: 3 });
  });

  it.each([
    ['a refused file', refused],
    ['a duplicate', duplicate],
    ['one lost connection', lost],
  ])('%s in the middle stops nothing', (_what, outcome) => {
    const run = uploadAll(startRun(files('a.gp', 'b.gp', 'c.gp')), added(), outcome);
    expect(run.stopped).toBeNull();
    expect(nextQueued(run)?.file.name).toBe('c.gp');
  });

  it('a sign-in that has run out stops it: the rest are not tried', () => {
    const run = uploadAll(startRun(files('a.gp', 'b.gp', 'c.gp', 'd.gp')), added(), signIn);
    expect(kinds(run)).toEqual(['added', 'failed', 'notTried', 'notTried']);
    expect(run.stopped).toBe('signIn');
    expect(isRunning(run)).toBe(false);
  });
});

describe('failures in a row', () => {
  const many = () => startRun(files(...Array.from({ length: 10 }, (_, i) => `${i}.gp`)));

  it('stop the run: the server isn’t answering, though the device says it is online', () => {
    const before = uploadAll(many(), added(), ...Array(FAILURES_IN_A_ROW - 1).fill(lost));
    expect(before.stopped).toBeNull();
    const run = upload(before, lost);
    expect(run.stopped).toBe('failing');
    expect(tallyOf(run)).toMatchObject({ added: 1, failed: 3, notUploaded: 6 });
  });

  it('are counted afresh after a file the server did answer for', () => {
    const run = uploadAll(many(), lost, lost, added(), lost, lost, duplicate, lost, lost);
    expect(run.stopped).toBeNull();
  });

  it('a file refused on this device says nothing about the server, either way', () => {
    expect(uploadAll(many(), ...Array(6).fill(refused)).stopped).toBeNull();
    expect(uploadAll(many(), lost, refused, lost, refused, lost).stopped).toBe('failing');
  });

  it('still count once one of the files is picked again, which takes its line out of the report', () => {
    let run = upload(startRun(files('a.gp', 'b.gp', 'c.gp', 'd.gp')), lost);
    run = joinRun(withStep(run, 1, 'uploading'), files('a.gp'));
    run = upload(withOutcome(run, 1, lost), lost);
    expect(run.stopped).toBe('failing');
    expect(tallyOf(run)).toMatchObject({ failed: 2, notUploaded: 2 });
  });

  it('leave a run whose last file was the third with nothing left untried', () => {
    const run = uploadAll(startRun(files('a.gp', 'b.gp', 'c.gp')), lost, lost, lost);
    expect(tallyOf(run)).toMatchObject({ failed: 3, notUploaded: 0 });
    expect(isRunning(run)).toBe(false);
  });
});

describe('cancelling', () => {
  it('starts none of the rest, and leaves the current file its own ending', () => {
    let run = upload(startRun(files('a.gp', 'b.gp', 'c.gp')), added());
    run = withStep(run, 1, 'saving');
    expect(canCancel(run)).toBe(true);
    run = stopRun(run, 'cancelled');
    expect(kinds(run)).toEqual(['added', 'uploading', 'notTried']);
    expect(isRunning(run)).toBe(true);
    expect(canCancel(run)).toBe(false);
    // Its insert had started, so it lands.
    run = withOutcome(run, 1, added('B'));
    expect(summaryText(run)).toBe('2 added, 1 not uploaded');
  });

  it('before the insert the current file goes too, and nothing uploaded is taken back', () => {
    let run = upload(startRun(files('a.gp', 'b.gp', 'c.gp')), added());
    run = stopRun(withStep(run, 1, 'uploading'), 'cancelled');
    run = withOutcome(run, 1, { kind: 'cancelled' });
    expect(summaryText(run)).toBe('1 added, 2 not uploaded');
  });

  it('has nothing left to act on while the last file is being saved', () => {
    const run = upload(startRun(files('a.gp', 'b.gp')), added());
    expect(canCancel(withStep(run, 1, 'uploading'))).toBe(true);
    expect(canCancel(withStep(run, 1, 'saving'))).toBe(false);
  });

  it('a stop with nothing left to stop changes nothing', () => {
    const run = uploadAll(startRun(files('a.gp')), added());
    expect(stopRun(run, 'offline')).toBe(run);
  });
});

describe('files that join a run under way', () => {
  it('go at its end, are counted in its total and go up in turn', () => {
    let run = upload(startRun(files('a.gp', 'b.gp')), added('a'));
    run = joinRun(withStep(run, 1, 'saving'), files('c.gp', 'd.gp'));
    expect(run.files.map(({ id, file }) => `${id} ${file.name}`)).toEqual([
      '0 a.gp',
      '1 b.gp',
      '2 c.gp',
      '3 d.gp',
    ]);
    expect(progressOf(run)).toMatchObject({ position: 2, total: 4, fileName: 'b.gp' });
    // There is something to cancel again, though the current file is past it.
    expect(canCancel(run)).toBe(true);
    run = uploadAll(withOutcome(run, 1, added('b')), added('c'), refused);
    expect(summaryText(run)).toBe("3 added, 1 couldn't be added");
  });

  it('are in the same go as a "Try again" they join, and are tried again with it', () => {
    let run = retryRun(uploadAll(startRun(files('a.gp', 'b.gp')), added('a'), lost));
    run = joinRun(run, files('c.gp'));
    expect(progressOf(run)).toMatchObject({ position: 1, total: 2, fileName: 'b.gp' });
    run = retryRun(uploadAll(run, added('b'), lost));
    expect(nextQueued(run)?.file.name).toBe('c.gp');
  });

  it.each([
    ['cancelled', 'Not uploaded: you cancelled first.'],
    ['offline', 'Not uploaded: there was no connection.'],
    ['signIn', 'Not uploaded: your sign-in ran out first.'],
    ['failing', 'Not uploaded: the files before it kept failing.'],
    ['signedOut', 'Not uploaded: you were signed out first.'],
  ] as const)(
    'are not started by one that is stopping (%s), and are said with why',
    (reason, why) => {
      const stopping = stopRun(withStep(startRun(files('a.gp', 'b.gp')), 0, 'saving'), reason);
      const run = withOutcome(joinRun(stopping, files('c.gp')), 0, added('a'));
      expect(nextQueued(run)).toBeNull();
      expect(notAdded(run).map((file) => `${file.file.name}: ${whyNotAdded(file)}`)).toEqual([
        `b.gp: ${why}`,
        `c.gp: ${why}`,
      ]);
    },
  );

  it('are said to be left out while it is still stopping', () => {
    const one = withStep(startRun(files('a.gp')), 0, 'uploading');
    expect(uploadsLeftOut(one)).toBe(0);
    const stopping = stopRun(one, 'cancelled');
    expect(uploadsLeftOut(stopping)).toBe(0);
    expect(uploadsLeftOut(joinRun(stopping, files('b.gp', 'c.gp')))).toBe(2);
  });
});

describe('files picked after a run has ended', () => {
  const names = (run: UploadRun) => notAdded(run).map(({ file }) => file.name);

  it('carry on a report with files not added, which stay listed and can still be tried again', () => {
    let run = uploadAll(startRun(files('a.gp', 'song.mid', 'lost.gp')), added('a'), refused, lost);
    run = startRun(files('d.gp', 'e.gp'), run);
    // Only the new ones go up; the old wait for "Try again".
    expect(progressOf(run)).toMatchObject({ position: 1, total: 2, fileName: 'd.gp' });
    run = uploadAll(run, added('d'), added('e'));
    expect(summaryText(run)).toBe("3 added, 2 couldn't be added");
    expect(names(run)).toEqual(['song.mid', 'lost.gp']);
    expect(nextQueued(retryRun(run))?.file.name).toBe('lost.gp');
    expect(new Set(run.files.map(({ id }) => id)).size).toBe(5);
  });

  it('start afresh after a report with nothing left to act on, and after a single file', () => {
    const done = uploadAll(startRun(files('a.gp', 'b.gp')), added('a'), duplicate);
    expect(startRun(files('c.gp'), done).files.map(({ file }) => file.name)).toEqual(['c.gp']);
    const one = uploadAll(startRun(files('song.mid')), refused);
    expect(startRun(files('c.gp'), one).files).toHaveLength(1);
  });

  it('take the place of the same files in the report: what is in by now isn’t listed as not', () => {
    // Half a folder, cancelled, and then the whole folder again.
    let run = uploadAll(startRun(files('a.gp', 'b.gp', 'c.gp')), added('a'));
    run = startRun(files('a.gp', 'b.gp', 'c.gp'), stopRun(run, 'cancelled'));
    run = uploadAll(run, duplicate, added('b'), added('c'));
    expect(summaryText(run)).toBe('3 added, 1 already in your library');
    // One for one: of two files with a name, the one not picked again is still said.
    const two = uploadAll(startRun(files('x.gp', 'x.gp')), lost, refused);
    expect(names(uploadAll(startRun(files('x.gp'), two), added('x')))).toEqual(['x.gp']);
  });

  it('do the same while the run still goes, and the file under way is never taken out', () => {
    let run = withStep(uploadAll(startRun(files('a.gp', 'b.gp', 'c.gp')), refused), 1, 'saving');
    run = joinRun(run, files('b.gp', 'a.gp'));
    expect(run.files.map(({ id, file }) => `${id} ${file.name}`)).toEqual([
      '1 b.gp',
      '2 c.gp',
      '3 b.gp',
      '4 a.gp',
    ]);
    run = uploadAll(withOutcome(run, 1, added('b')), added('c'), duplicate, added('a'));
    expect(summaryText(run)).toBe('3 added, 1 already in your library');
  });
});

describe('the summary', () => {
  it('counts each ending, and says only the ones there are', () => {
    const run = uploadAll(
      startRun(files('a', 'b', 'c', 'd')),
      added(),
      added(),
      duplicate,
      refused,
    );
    expect(summaryText(run)).toBe("2 added, 1 already in your library, 1 couldn't be added");
    expect(summaryText(uploadAll(startRun(files('a', 'b')), added(), added()))).toBe('2 added');
    expect(summaryText(uploadAll(startRun(files('a', 'b')), duplicate, duplicate))).toBe(
      'None added, 2 already in your library',
    );
  });

  it('lists what wasn’t added with a reason each: what to act on first, duplicates last', () => {
    let run = uploadAll(
      startRun(files('dup.gp', 'ok.gp', 'song.mid', 'later.gp')),
      duplicate,
      added(),
      refused,
    );
    run = stopRun(run, 'offline');
    expect(notAdded(run).map((file) => [file.file.name, whyNotAdded(file)])).toEqual([
      ['song.mid', SONG_FILE_MESSAGES.midi],
      ['later.gp', 'Not uploaded: there was no connection.'],
      ['dup.gp', 'Already in your library as “Old”.'],
    ]);
  });

  it.each([
    ['cancelled', 'Not uploaded: you cancelled first.'],
    ['signIn', 'Not uploaded: your sign-in ran out first.'],
    ['failing', 'Not uploaded: the files before it kept failing.'],
    ['signedOut', 'Not uploaded: you were signed out first.'],
  ] as const)('says why a file was never tried (%s)', (reason, copy) => {
    const run = stopRun(upload(startRun(files('a.gp', 'b.gp')), added()), reason);
    expect(notAdded(run).map(whyNotAdded)).toEqual([copy]);
  });

  it('says files with no drum track once, together', () => {
    const none = (title: string): FileOutcome => ({
      kind: 'added',
      song: song(title, { drum_track_index: null }),
    });
    const noteFor = (...outcomes: FileOutcome[]) =>
      drumlessNote(uploadAll(startRun(files(...outcomes.map((_, i) => `${i}`))), ...outcomes));
    expect(noteFor(added(), added())).toBeNull();
    expect(noteFor(added(), none('A'))).toMatch(/^No drum track found in “A”\. /);
    expect(noteFor(none('A'), none('B'))).toMatch(/^No drum track found in “A” and “B”\. /);
    expect(noteFor(none('A'), none('B'), none('C'), none('D'), none('E'))).toMatch(
      /^No drum track found in “A”, “B”, “C” and 2 more\. /,
    );
  });
});

describe('trying again', () => {
  it('queues what can succeed this time and leaves the rest of the report as it was', () => {
    let run = startRun(files('ok.gp', 'dup.gp', 'song.mid', 'lost.gp', 'later.gp'));
    run = stopRun(uploadAll(run, added(), duplicate, refused, lost), 'offline');
    const again = retryRun(run);
    expect(kinds(again)).toEqual(['added', 'duplicate', 'failed', 'queued', 'queued']);
    expect(again.stopped).toBeNull();
    // Counted by this go, not by the whole pick.
    expect(progressOf(again)).toMatchObject({
      position: 1,
      total: 2,
      done: 0,
      fileName: 'lost.gp',
    });
    expect(summaryText(uploadAll(again, added(), added()))).toBe(
      "3 added, 1 already in your library, 1 couldn't be added",
    );
  });

  it('counts failures in a row by this go alone', () => {
    const run = uploadAll(startRun(files('a', 'b', 'c', 'd')), lost, lost, added(), lost);
    expect(upload(retryRun(run), lost).stopped).toBeNull();
  });
});

describe('what is said aloud', () => {
  const run = (n: number) => startRun(files(...Array.from({ length: n }, (_, i) => `${i}.gp`)));

  it('is the start, every tenth file and the ending, never each step', () => {
    let current = run(25);
    const said = [runAnnouncement(current)];
    while (isRunning(current)) {
      current = upload(current, added());
      const words = runAnnouncement(current);
      if (words !== said.at(-1)) said.push(words);
    }
    expect(said).toEqual([
      'Uploading 25 files.',
      '10 of 25 files done.',
      '20 of 25 files done.',
      '25 added.',
    ]);
  });

  it('says files that join once, with the new total', () => {
    const current = upload(run(3), added());
    const joined = joinRun(current, files('x.gp', 'y.gp'));
    expect(runAnnouncement(joined)).toBe('Uploading 5 files.');
    expect(runAnnouncement(upload(joined, added()))).toBe('Uploading 5 files.');
    const later = uploadAll(run(12), ...Array.from({ length: 10 }, () => added()));
    expect(runAnnouncement(joinRun(later, files('x.gp')))).toBe('10 of 13 files done.');
  });

  it('while stopping, says how many are left out, not that they are going up', () => {
    const stopping = stopRun(withStep(run(3), 0, 'uploading'), 'cancelled');
    expect(runAnnouncement(stopping)).toBe("Stopping. 2 files won't be uploaded.");
    expect(runAnnouncement(joinRun(stopping, files('x.gp')))).toBe(
      "Stopping. 3 files won't be uploaded.",
    );
  });

  it('is nothing for a single file, whose own lines are read as they come', () => {
    expect(runAnnouncement(run(1))).toBe('');
    expect(runAnnouncement(null)).toBe('');
  });
});
