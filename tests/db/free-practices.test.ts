import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedFreeSessionRows, seedUsers } from '../../scripts/seed-data.ts';
import {
  anonClient,
  createTestUser,
  deleteTestUser,
  PG,
  type TestUser,
  waitForClockTick,
} from './helpers';

let a: TestUser;
let b: TestUser;

beforeAll(async () => {
  a = await createTestUser('named-practice-a');
  b = await createTestUser('named-practice-b');
});

afterAll(async () => {
  await deleteTestUser(a);
  await deleteTestUser(b);
});

function practiceRow(user: TestUser, name: string) {
  return { id: crypto.randomUUID(), user_id: user.id, name };
}

async function makePractice(user: TestUser, name: string) {
  const { data, error } = await user.client
    .from('free_practices')
    .insert(practiceRow(user, name))
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

const ending = { last_click_bpm: 130, last_click_beats_per_bar: 6, last_click_beat_unit: 8 };

function session(practiceId: string) {
  return {
    id: crypto.randomUUID(),
    user_id: a.id,
    started_at: '2026-11-30T12:00:00Z',
    duration_seconds: 540,
    bpm: 100,
    beats_per_bar: 4,
    beat_unit: 4,
    practice_id: practiceId,
    ...ending,
  };
}

describe('named practice ownership', () => {
  it('allows rename but reserves ownership, identity and timestamps for the server', async () => {
    const practice = await makePractice(a, 'Rudiments');
    expect(practice.last_practiced_at).toBeNull();
    await waitForClockTick();
    const rename = await a.client
      .from('free_practices')
      .update({ name: 'Rudiments on the pad' })
      .eq('id', practice.id)
      .select('*')
      .single();
    expect(rename.error).toBeNull();
    expect(rename.data?.name).toBe('Rudiments on the pad');
    expect(Date.parse(rename.data!.updated_at)).toBeGreaterThan(Date.parse(practice.updated_at));

    const now = new Date().toISOString();
    for (const column of [{ created_at: now }, { updated_at: now }, { last_practiced_at: now }]) {
      const write = await a.client
        .from('free_practices')
        .insert({ ...practiceRow(a, 'Assigned'), ...column });
      expect(write.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    }
    for (const column of [
      { created_at: now },
      { updated_at: now },
      { last_practiced_at: now },
      { id: crypto.randomUUID() },
      { user_id: a.id },
    ]) {
      const write = await a.client.from('free_practices').update(column).eq('id', practice.id);
      expect(write.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    }
  });

  it('hides every path to a practice from a stranger and refuses a cross-owner session', async () => {
    const { id } = await makePractice(b, 'Other player');
    const practices = () => a.client.from('free_practices');
    for (const result of [
      await practices().select('id').eq('id', id),
      await practices().update({ name: 'Changed' }).eq('id', id).select('id'),
      await practices().delete().eq('id', id).select('id'),
    ]) {
      expect(result.error).toBeNull();
      expect(result.data).toEqual([]);
    }
    const forged = await practices().insert(practiceRow(b, 'Forged'));
    expect(forged.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    const write = await a.client.from('free_sessions').insert(session(id));
    expect(write.error?.code).toBe(PG.FOREIGN_KEY_VIOLATION);
    const theirs = await b.client
      .from('free_practices')
      .select('name,last_practiced_at')
      .eq('id', id)
      .single();
    expect(theirs.error).toBeNull();
    expect(theirs.data).toEqual({ name: 'Other player', last_practiced_at: null });
  });

  it('gives anonymous users no grants', async () => {
    const anon = anonClient();
    const row = practiceRow(a, 'Anonymous');
    for (const result of [
      await anon.from('free_practices').select('id').eq('id', row.id),
      await anon.from('free_practices').insert(row),
      await anon.from('free_practices').update({ name: 'Changed' }).eq('id', row.id),
      await anon.from('free_practices').delete().eq('id', row.id),
    ]) {
      expect(result.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    }
  });
});

describe('practice names', () => {
  it('resolves simultaneous case variants to one per owner', async () => {
    const results = await Promise.all(
      ['Grooves', 'GROOVES'].map((name) =>
        a.client.from('free_practices').insert(practiceRow(a, name)),
      ),
    );
    expect(results.filter((result) => !result.error)).toHaveLength(1);
    expect(results.find((result) => result.error)?.error?.code).toBe(PG.UNIQUE_VIOLATION);
    await makePractice(b, 'grooves');
    const other = await makePractice(a, 'x'.repeat(60));
    const rename = await a.client
      .from('free_practices')
      .update({ name: 'grooves' })
      .eq('id', other.id);
    expect(rename.error?.code).toBe(PG.UNIQUE_VIOLATION);
  });
  it.each(['', '  ', '\t', '  Leading', 'Trailing ', 'x'.repeat(61)])(
    'refuses %j',
    async (name) => {
      const { error } = await a.client.from('free_practices').insert(practiceRow(a, name));
      expect(error?.code).toBe(PG.CHECK_VIOLATION);
    },
  );
});

describe('attribution and click recall', () => {
  it('accepts the seed practices and their actual ending settings without reseeding', async () => {
    const practices = seedUsers.find((user) => user.email === 'other@drumpal.test')!.freePractices!;
    expect(practices.length).toBeGreaterThan(0);
    for (const practice of practices) {
      const { id } = await makePractice(b, practice.name);
      const rows = seedFreeSessionRows(b.id, practice.sessions, Date.now(), id);
      const result = await b.client
        .from('free_sessions')
        .insert(rows)
        .select('practice_id,bpm,last_click_bpm,started_at')
        .order('started_at');
      expect(result.error).toBeNull();
      expect(result.data).toMatchObject(
        practice.sessions
          .toSorted((left, right) => right.daysAgo - left.daysAgo)
          .map((row) => ({
            practice_id: id,
            bpm: row.bpm,
            last_click_bpm: row.endingBpm ?? row.bpm,
          })),
      );
    }
  });

  it('orders by practice time, keeps both settings and preserves the session on delete', async () => {
    const { id } = await makePractice(a, 'Doubles');
    const row = session(id);
    const sessions = () => a.client.from('free_sessions');
    const write = await sessions().upsert(row, { onConflict: 'id', ignoreDuplicates: true });
    expect(write.error).toBeNull();
    const replay = await sessions().insert({ ...session(id), started_at: '2026-11-01T12:00:00Z' });
    expect(replay.error).toBeNull();
    const practice = await a.client
      .from('free_practices')
      .select('last_practiced_at')
      .eq('id', id)
      .single();
    expect(practice.error).toBeNull();
    expect(Date.parse(practice.data!.last_practiced_at!)).toBe(Date.parse(row.started_at));
    const read = () => sessions().select('*').eq('id', row.id).single();
    const before = await read();
    expect(before.error).toBeNull();
    expect(before.data).toMatchObject({ practice_id: id, bpm: 100, ...ending });
    const remove = await a.client.from('free_practices').delete().eq('id', id);
    expect(remove.error).toBeNull();
    const after = await read();
    expect(after.error).toBeNull();
    expect(after.data).toEqual({ ...before.data, practice_id: null });
    const stale = session(id);
    const refused = await sessions().insert(stale);
    expect(refused.error?.code).toBe(PG.FOREIGN_KEY_VIOLATION);
    const unnamed = await sessions().insert({ ...stale, practice_id: null });
    expect(unnamed.error).toBeNull();
  });

  it('accepts legacy settings and complete endings but refuses partial or invalid ones', async () => {
    const { id } = await makePractice(a, 'Tempo');
    for (const values of [
      { last_click_bpm: null, last_click_beats_per_bar: null, last_click_beat_unit: null },
      { last_click_bpm: 30, last_click_beats_per_bar: 1, last_click_beat_unit: 1 },
      { last_click_bpm: 240, last_click_beats_per_bar: 32, last_click_beat_unit: 32 },
    ]) {
      const { error } = await a.client.from('free_sessions').insert({ ...session(id), ...values });
      expect(error).toBeNull();
    }
    for (const values of [
      { last_click_bpm: null },
      { last_click_beats_per_bar: null },
      { last_click_beat_unit: null },
      { last_click_bpm: null, last_click_beats_per_bar: null },
      { last_click_bpm: 29 },
      { last_click_bpm: 241 },
      { last_click_beats_per_bar: 0 },
      { last_click_beats_per_bar: 33 },
      { last_click_beat_unit: 3 },
    ]) {
      const { error } = await a.client.from('free_sessions').insert({ ...session(id), ...values });
      expect(error?.code).toBe(PG.CHECK_VIOLATION);
    }
  });
});
