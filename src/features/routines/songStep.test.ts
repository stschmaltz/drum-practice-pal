import { expect, it } from 'vitest';
import { loopLabel, songLabel, practiceFor, pathFor, matchesRecording } from './songStep';

it('leaves out a missing artist and keeps the title literal', () => {
  expect(songLabel({ title: 'North & South', artist: '' })).toBe('North & South');
  expect(songLabel({ title: 'North', artist: 'Duo' })).toBe('North · Duo');
});

it('describes a single bar or a range without baking the saved speed into the label', () => {
  expect(loopLabel({ name: 'Turn', start_bar: 3, end_bar: 3 })).toBe('Turn · Bar 3');
  expect(loopLabel({ name: 'Turn', start_bar: 3, end_bar: 7 })).toBe('Turn · Bars 3 to 7');
});

const target = {
  kind: 'recording',
  kindName: 'drumless',
  songId: 'song',
  linkId: 'link',
  videoId: 'video',
} as const;

it('routes by identity while keeping First listen on the tab clock', () => {
  expect(pathFor(undefined)).toBe('/practice');
  expect(pathFor({ drillKey: 'single-paradiddle' })).toBe('/practice/drills/single-paradiddle');
  expect(pathFor({ song: { kind: 'tab', songId: 'song' } })).toBe('/songs/song/play');
  const first = { kind: 'first', songId: 'song' } as const;
  expect(pathFor({ song: first })).toBe('/songs/song/play?listen=1');
  expect(practiceFor(first)).toEqual({ kind: 'song', songId: 'song', source: 'tab' });
  const loop = { kind: 'loop', songId: 'song', loopId: 'loop' } as const;
  expect(pathFor({ song: loop })).toBe('/songs/song/loops/loop');
  expect(practiceFor(loop)).toEqual({ kind: 'loop', loopId: 'loop' });
  expect(pathFor({ song: target })).toBe('/songs/song/play?source=drumless');
  expect(practiceFor(target)).toEqual({ kind: 'song', songId: 'song', source: 'drumless' });
});

it('refuses a changed video, a recreated row or a different source even on the same song', () => {
  const link = { id: 'link', mediaId: 'video' };
  expect(matchesRecording(target, 'drumless', link)).toBe(true);
  expect(matchesRecording(target, 'original', link)).toBe(false);
  expect(matchesRecording(target, 'drumless', { ...link, id: 'new' })).toBe(false);
  expect(matchesRecording(target, 'drumless', { ...link, mediaId: 'new' })).toBe(false);
});
