import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  drillKeyOf,
  FREE_PRACTICE_NAME,
  FREE_SESSION_FIELDS,
  FREE_SESSION_INSERT_FIELDS,
  FREE_SESSION_SELECT,
  freeSessionFromRecord,
  freeSessionInsert,
} from './freeSessions';
import type { FreeSessionRecord } from './sessionTracker';

const record: FreeSessionRecord = {
  kind: 'free',
  id: 'free-session-1',
  startedAt: '2026-12-06T18:00:00.000Z',
  durationSeconds: 754,
  bpm: 105,
  beatsPerBar: 7,
  beatUnit: 8,
};

describe('free_sessions columns', () => {
  it('selects the fields it names', () => {
    expect(FREE_SESSION_SELECT.split(', ')).toEqual([...FREE_SESSION_FIELDS]);
  });

  it('inserts exactly the columns of the grant, under the tracker’s id', () => {
    const row = freeSessionInsert('user-1', record);
    expect(Object.keys(row).sort()).toEqual([...FREE_SESSION_INSERT_FIELDS].sort());
    expect(row).toEqual({
      id: 'free-session-1',
      user_id: 'user-1',
      started_at: '2026-12-06T18:00:00.000Z',
      duration_seconds: 754,
      bpm: 105,
      beats_per_bar: 7,
      beat_unit: 8,
    });
  });

  it('names a drill, and where its click ended, only on a drill’s row: no other write needs the column', () => {
    const lastClick = { bpm: 120, beatsPerBar: 4, beatUnit: 4 };
    const row = freeSessionInsert('user-1', { ...record, drill: 'flam-tap', lastClick });
    expect(row).toMatchObject({ drill: 'flam-tap', last_click_bpm: 120 });
    expect(row).not.toHaveProperty('practice_id');
    expect(row).not.toHaveProperty('groove');
    expect(freeSessionInsert('user-1', record)).not.toHaveProperty('drill');
    expect(
      freeSessionInsert('user-1', { ...record, practiceId: 'practice-1', lastClick }),
    ).not.toHaveProperty('drill');
  });

  it('reads a row’s drill, and one cached before Unit 33 (no field at all) as none', () => {
    const row = freeSessionFromRecord({ ...record, drill: 'flam-tap' });
    expect(row).toMatchObject({ kind: 'free', drill: 'flam-tap' });
    expect(drillKeyOf(row)).toBe('flam-tap');
    expect(drillKeyOf({ drill: null })).toBeNull();
    expect(drillKeyOf({})).toBeNull();
  });

  it('names the columns the migration grants, in its order', () => {
    // jsdom gives import.meta.url an http URL, so resolve from the repo root Vitest runs in.
    const migration = readFileSync(
      join(process.cwd(), 'supabase', 'migrations', '20261206010000_free_sessions.sql'),
      'utf8',
    );
    // Unit 33 adds `drill`, with a grant of its own.
    const drills = readFileSync(
      join(process.cwd(), 'supabase', 'migrations', '20270101230000_free_session_drill.sql'),
      'utf8',
    );
    expect(migration).toContain(
      `grant insert (${FREE_SESSION_INSERT_FIELDS.join(', ')})\n  on public.free_sessions to authenticated;`,
    );
    expect(drills).toContain('grant insert (drill) on public.free_sessions to authenticated;');
    // Read by its owner, written once, never changed or removed by a client.
    expect(migration).toContain('grant select on public.free_sessions to authenticated;');
    expect(migration).not.toMatch(/grant (update|delete|all)/);
    expect(migration).toContain('revoke all on public.free_sessions from anon, authenticated;');
  });

  it('reads back as a marked row, the BPM and meter as they were logged', () => {
    expect(freeSessionFromRecord(record)).toEqual({
      kind: 'free',
      id: 'free-session-1',
      started_at: '2026-12-06T18:00:00.000Z',
      duration_seconds: 754,
      bpm: 105,
      beats_per_bar: 7,
      beat_unit: 8,
    });
  });

  it('is called Free practice wherever its time is listed', () => {
    expect(FREE_PRACTICE_NAME).toBe('Free practice');
  });
});
