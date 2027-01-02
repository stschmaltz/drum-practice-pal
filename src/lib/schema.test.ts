import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  COUNT_IN_BAR_OPTIONS,
  COUNT_IN_MODES,
  GP_FILES_BUCKET,
  GP_FILE_MAX_BYTES,
  METRONOME_SUBDIVISIONS,
  METRONOME_VOLUME_MAX,
  METRONOME_VOLUME_MIN,
  LOOP_NAME_MAX_LENGTH,
  DRILL_KEY_MAX_LENGTH,
  DRILL_KEY_PATTERN,
  FREE_BEAT_UNITS,
  FREE_BEATS_PER_BAR_MAX,
  FREE_BPM_MAX,
  FREE_BPM_MIN,
  FREE_PRACTICE_NAME_MAX_LENGTH,
  GROOVE_KEY_MAX_LENGTH,
  SESSION_MAX_DURATION_SECONDS,
  OUTSIDE_MINUTES_MAX,
  OUTSIDE_MINUTES_MIN,
  OUTSIDE_NOTE_MAX_LENGTH,
  BAR_ONE_SECONDS_MAX,
  SONG_LINK_KINDS,
  SONG_SESSION_SOURCES,
  SONG_LINK_URL_MAX_LENGTH,
  SONG_LIST_NAME_MAX_LENGTH,
  SONG_TEMPO_MAX,
  SONG_TEXT_MAX_LENGTH,
  SPEED_RATIO_MAX,
  SPEED_RATIO_MIN,
  WEEK_START_DAYS,
  WEEK_START_DEFAULT,
  isCountInBars,
  isCountInMode,
  isValidBarRange,
  isValidMetronomeVolume,
  isValidSpeedRatio,
  isWeekStartDay,
  songFilePath,
} from './schema';

// jsdom gives import.meta.url an http URL, so resolve from the repo root Vitest runs in.
const readMigration = (file: string) =>
  readFileSync(join(process.cwd(), 'supabase', 'migrations', file), 'utf8');

/** A migration's statements, each on one line. Comments say what other tables do; only statements count. */
const statementsOf = (file: string) =>
  readMigration(file)
    .replace(/--.*$/gm, '')
    // A trigger function's body has semicolons of its own: keep it in one piece.
    .replace(/\$\$[\s\S]*?\$\$/g, (body) => body.replaceAll(';', '\u0000'))
    .split(';')
    .map((statement) => statement.replaceAll('\u0000', ';').trim().replace(/\s+/g, ' '))
    .filter((statement) => statement !== '');

describe('songFilePath', () => {
  it('builds {user_id}/{song_id}.gp', () => {
    expect(songFilePath('user-1', 'song-1')).toBe('user-1/song-1.gp');
  });
});

describe('isValidSpeedRatio', () => {
  it.each([0.25, 0.5, 1, 1.75, 2])('accepts %s', (ratio) => {
    expect(isValidSpeedRatio(ratio)).toBe(true);
  });

  it.each([0, 0.24, 2.01, -1, Number.NaN, Number.POSITIVE_INFINITY])('rejects %s', (ratio) => {
    expect(isValidSpeedRatio(ratio)).toBe(false);
  });
});

describe('isValidBarRange', () => {
  it.each([
    [1, 1, 1],
    [1, 16, 16],
    [5, 8, 16],
  ])('accepts %i to %i of %i bars', (start, end, count) => {
    expect(isValidBarRange(start, end, count)).toBe(true);
  });

  it.each([
    [0, 4, 16],
    [5, 4, 16],
    [1, 17, 16],
    [1.5, 4, 16],
    [1, 4.5, 16],
  ])('rejects %s to %s of %i bars', (start, end, count) => {
    expect(isValidBarRange(start, end, count)).toBe(false);
  });
});

describe('isValidMetronomeVolume', () => {
  it.each([0, 0.5, 1])('accepts %s', (volume) => {
    expect(isValidMetronomeVolume(volume)).toBe(true);
  });

  it.each([-0.01, 1.01, Number.NaN, Number.POSITIVE_INFINITY])('rejects %s', (volume) => {
    expect(isValidMetronomeVolume(volume)).toBe(false);
  });
});

describe('isWeekStartDay', () => {
  it.each([0, 1, 6])('accepts %i', (day) => {
    expect(isWeekStartDay(day)).toBe(true);
  });

  it.each([-1, 7, 1.5, Number.NaN])('rejects %j', (day) => {
    expect(isWeekStartDay(day)).toBe(false);
  });
});

describe('isCountInBars', () => {
  it.each([0, 1, 2])('accepts %i', (bars) => {
    expect(isCountInBars(bars)).toBe(true);
  });

  it.each([-1, 3, 1.5, Number.NaN])('rejects %s', (bars) => {
    expect(isCountInBars(bars)).toBe(false);
  });
});

describe('isCountInMode', () => {
  it.each(['start', 'every_repeat'])('accepts %s', (mode) => {
    expect(isCountInMode(mode)).toBe(true);
  });

  it.each(['', 'every', 'START'])('rejects %j', (mode) => {
    expect(isCountInMode(mode)).toBe(false);
  });
});

// The constants mirror SQL checks; these fail if one side changes without the other.
describe('matches the migrations', () => {
  const schema = readMigration('20261122000000_schema.sql');
  const storage = readMigration('20261122000100_storage.sql');

  it('speed ratio bounds', () => {
    const check = `speed_ratio between ${SPEED_RATIO_MIN} and ${SPEED_RATIO_MAX.toFixed(1)}`;
    expect(schema).toContain(check);
  });

  it('count-in options', () => {
    expect(schema).toContain(`count_in_bars in (${COUNT_IN_BAR_OPTIONS.join(', ')})`);
  });

  it('metronome volume bounds', () => {
    expect(schema).toContain(
      `metronome_volume between ${METRONOME_VOLUME_MIN} and ${METRONOME_VOLUME_MAX}`,
    );
  });

  it('count-in modes', () => {
    const modes = COUNT_IN_MODES.map((mode) => `'${mode}'`).join(', ');
    expect(schema).toContain(`create type public.count_in_mode as enum (${modes})`);
  });

  it('metronome subdivisions', () => {
    expect(readMigration('20261128000000_metronome_sounds.sql')).toContain(
      `metronome_subdivision in (${METRONOME_SUBDIVISIONS.join(', ')})`,
    );
  });

  it('week start days and their default', () => {
    const weekStart = readMigration('20261206005000_week_starts_on.sql');
    const [first, last] = [WEEK_START_DAYS[0], WEEK_START_DAYS[WEEK_START_DAYS.length - 1]];
    expect(WEEK_START_DAYS).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(weekStart).toContain(`week_starts_on between ${first} and ${last}`);
    expect(weekStart).toContain(`week_starts_on smallint not null default ${WEEK_START_DEFAULT}`);
  });

  it('text lengths', () => {
    expect(schema).toContain(`char_length(title) between 1 and ${SONG_TEXT_MAX_LENGTH}`);
    expect(schema).toContain(`char_length(name) between 1 and ${LOOP_NAME_MAX_LENGTH}`);
  });

  it('bucket name and file size limit', () => {
    expect(storage).toContain(`values ('${GP_FILES_BUCKET}', '${GP_FILES_BUCKET}'`);
    const megabytes = /false, (\d+) \* 1024 \* 1024\)/.exec(storage)?.[1];
    expect(Number(megabytes) * 1024 * 1024).toBe(GP_FILE_MAX_BYTES);
  });

  it('session duration bound', () => {
    expect(readMigration('20261123010000_session_sanity.sql')).toContain(
      `check (duration_seconds <= ${SESSION_MAX_DURATION_SECONDS})`,
    );
  });

  it('whole-song sessions: sources, duration and speed bounds', () => {
    const songSessions = readMigration('20261205000000_song_sessions.sql');
    const sources = SONG_SESSION_SOURCES.map((source) => `'${source}'`).join(', ');
    expect(songSessions).toContain(`create type public.song_session_source as enum (${sources})`);
    expect(songSessions).toContain(
      `check (duration_seconds >= 0 and duration_seconds <= ${SESSION_MAX_DURATION_SECONDS})`,
    );
    expect(songSessions).toContain(
      `speed_ratio between ${SPEED_RATIO_MIN} and ${SPEED_RATIO_MAX.toFixed(1)}`,
    );
  });

  it('bounds named practices', () => {
    expect(readMigration('20261231212225_free_practices.sql')).toContain(
      `char_length(name) between 1 and ${FREE_PRACTICE_NAME_MAX_LENGTH}`,
    );
  });

  it('bounds stored backing keys', () => {
    expect(readMigration('20261231223338_free_session_groove.sql')).toContain(
      `char_length(groove) between 1 and ${GROOVE_KEY_MAX_LENGTH}`,
    );
  });

  it('free sessions: duration, BPM and meter bounds', () => {
    const freeSessions = readMigration('20261206010000_free_sessions.sql');
    expect(freeSessions).toContain(
      `check (duration_seconds >= 0 and duration_seconds <= ${SESSION_MAX_DURATION_SECONDS})`,
    );
    expect(freeSessions).toContain(`check (bpm between ${FREE_BPM_MIN} and ${FREE_BPM_MAX})`);
    expect(freeSessions).toContain(`check (beats_per_bar between 1 and ${FREE_BEATS_PER_BAR_MAX})`);
    expect(freeSessions).toContain(`check (beat_unit in (${FREE_BEAT_UNITS.join(', ')}))`);
  });

  it('free sessions: the migration is additive, so the build before it runs unchanged on the new schema', () => {
    const statements = statementsOf('20261206010000_free_sessions.sql');

    // Something was read: an empty list would pass everything below.
    expect(statements.length).toBeGreaterThanOrEqual(10);
    for (const statement of statements) {
      // Every statement makes or guards something of this table's own.
      expect(statement).toMatch(/free_sessions/);
      // Nothing that exists is dropped, renamed, rewritten or given new rows.
      expect(statement).not.toMatch(/^(drop|truncate|update|delete|insert|comment)\b/i);
      expect(statement).not.toMatch(/\b(rename|drop column|drop constraint|or replace)\b/i);
      if (/^alter\b/i.test(statement)) {
        expect(statement).toBe('alter table public.free_sessions enable row level security');
      }
    }
    // No other table of the app is named in a statement at all: no trigger on it, no column for it.
    for (const other of [
      'songs',
      'loops',
      'practice_sessions',
      'song_sessions',
      'song_links',
      'user_settings',
    ]) {
      expect(statements.join('\n')).not.toMatch(new RegExp(`public\\.${other}\\b`));
    }
    // What a client may do with it: read its own, insert its own columns, and nothing else.
    expect(statements).toContain('revoke all on public.free_sessions from anon, authenticated');
    expect(statements.some((statement) => /^grant (update|delete|all)\b/i.test(statement))).toBe(
      false,
    );
  });

  it('drills: the key’s length and shape, as the app checks a key from the address (Unit 33)', () => {
    const drills = readMigration('20270101230000_free_session_drill.sql');
    expect(drills).toContain(
      `check (char_length(drill) <= ${DRILL_KEY_MAX_LENGTH} and drill ~ '${DRILL_KEY_PATTERN.source}')`,
    );
  });

  it('drills: the migration is additive, a nullable column and its insert grant and nothing else', () => {
    const statements = statementsOf('20270101230000_free_session_drill.sql');
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(
      /^alter table public\.free_sessions add column drill text constraint free_sessions_drill_key check \(/,
    );
    // Null for every row that exists, and for every insert of the build before it.
    expect(statements[0]).not.toMatch(/not null|default|drop|rename/i);
    expect(statements[1]).toBe('grant insert (drill) on public.free_sessions to authenticated');
  });

  it('song link kinds and URL length', () => {
    const links = readMigration('20261130000000_song_links.sql');
    const kinds = SONG_LINK_KINDS.map((kind) => `'${kind}'`).join(', ');
    expect(links).toContain(`create type public.song_link_kind as enum (${kinds})`);
    expect(links).toContain(`check (char_length(url) <= ${SONG_LINK_URL_MAX_LENGTH})`);
  });

  it('where bar 1 may fall in a video', () => {
    expect(readMigration('20261201000000_song_link_bar_one.sql')).toContain(
      `check (bar_one_seconds is null or (bar_one_seconds >= 0 and bar_one_seconds <= ${BAR_ONE_SECONDS_MAX}))`,
    );
  });

  it('practice outside the app: minutes and note length', () => {
    const outside = readMigration('20261206000000_outside_practice.sql');
    expect(outside).toContain(
      `check (minutes >= ${OUTSIDE_MINUTES_MIN} and minutes <= ${OUTSIDE_MINUTES_MAX})`,
    );
    expect(outside).toContain(`check (char_length(note) between 1 and ${OUTSIDE_NOTE_MAX_LENGTH})`);
  });

  it('a song list’s name', () => {
    expect(readMigration('20270101210000_song_lists.sql')).toContain(
      `check (char_length(name) between 1 and ${SONG_LIST_NAME_MAX_LENGTH})`,
    );
  });

  it('song tempo bound', () => {
    expect(schema).toContain(`original_tempo > 0 and original_tempo <= ${SONG_TEMPO_MAX}`);
  });
});
