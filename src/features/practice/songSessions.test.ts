import { describe, expect, it } from 'vitest';
import type { SongSessionRecord } from './sessionTracker';
import {
  songSessionFromRecord,
  songSessionInsert,
  songSourceName,
  SONG_SESSION_FIELDS,
  SONG_SESSION_INSERT_FIELDS,
  SONG_SESSION_SELECT,
  SONG_SESSION_WITH_SONG_SELECT,
} from './songSessions';

const record: SongSessionRecord = {
  kind: 'song',
  id: 'song-session-1',
  songId: 'song-1',
  source: 'original',
  startedAt: '2026-11-23T18:00:00.000Z',
  durationSeconds: 90,
  speedRatio: 0.75,
};

describe('song_sessions columns', () => {
  it('selects the fields it names, and the song’s name beside them', () => {
    expect(SONG_SESSION_SELECT.split(', ')).toEqual([...SONG_SESSION_FIELDS]);
    expect(SONG_SESSION_WITH_SONG_SELECT).toBe(
      `${SONG_SESSION_SELECT}, song:songs!song_sessions_song_fkey(title)`,
    );
  });

  it('inserts exactly the columns of the grant, under the tracker’s id', () => {
    const row = songSessionInsert('user-1', record);
    expect(Object.keys(row).sort()).toEqual([...SONG_SESSION_INSERT_FIELDS].sort());
    expect(row).toEqual({
      id: 'song-session-1',
      user_id: 'user-1',
      song_id: 'song-1',
      source: 'original',
      started_at: '2026-11-23T18:00:00.000Z',
      duration_seconds: 90,
      speed_ratio: 0.75,
    });
  });

  it('reads back as a marked row with its song’s name, or none when it isn’t known', () => {
    expect(songSessionFromRecord(record, 'Back in Black')).toMatchObject({
      kind: 'song',
      song: { title: 'Back in Black' },
      song_id: 'song-1',
    });
    expect(songSessionFromRecord(record, null).song).toBeNull();
  });
});

it.each([
  ['tab', 'Played through'],
  ['original', 'Original'],
  ['drumless', 'Drumless'],
] as const)('songSourceName(%s) is "%s"', (source, name) => {
  expect(songSourceName(source)).toBe(name);
});
