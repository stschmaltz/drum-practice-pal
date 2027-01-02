import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Json } from '../../src/lib/database.types.ts';
import {
  PG,
  anonClient,
  createTestUser,
  deleteTestUser,
  insertSong,
  insertLoop,
  insertSession,
  sessionRow,
  type TestUser,
} from './helpers';

let a: TestUser;
let b: TestUser;
beforeAll(async () => {
  a = await createTestUser('routine-owner');
  b = await createTestUser('routine-stranger');
});
afterAll(async () => {
  await deleteTestUser(a);
  await deleteTestUser(b);
});

const uuid = () => crypto.randomUUID();
const click = () => ({
  id: uuid(),
  label: 'Doubles',
  minutes: 5,
  cue: 'Even strokes',
  kind: 'click',
  beats_per_bar: 4,
  beat_unit: 4,
  suggested_bpm: 95,
  captured_bpm: 95,
});
const plan = (p_steps: Json = [click()]) => ({
  p_user_id: a.id,
  p_id: uuid(),
  p_name: 'Warm-up',
  p_revision: 0,
  p_write_id: uuid(),
  p_steps,
});
const save = (payload: ReturnType<typeof plan>, user = a) =>
  user.client.rpc('save_routine', { ...payload, p_user_id: user.id });
async function read(id: string) {
  const { data, error } = await a.client
    .from('routines')
    .select('name,revision,routine_steps(*)')
    .eq('id', id)
    .order('position', { referencedTable: 'routine_steps' })
    .single();
  if (error) throw error;
  return data;
}
async function targets(user: TestUser) {
  const song_id = await insertSong(user);
  const loop_id = await insertLoop(user, song_id);
  const practice_id = uuid();
  const practice = await user.client
    .from('free_practices')
    .insert({ id: practice_id, name: uuid() });
  if (practice.error) throw practice.error;
  const link_id = uuid();
  const video_id = 'a1234567890';
  const link = await user.client.from('song_links').insert({
    id: link_id,
    song_id,
    provider: 'youtube',
    kind: 'original',
    url: `https://www.youtube.com/watch?v=${video_id}`,
  });
  if (link.error) throw link.error;
  return {
    practice: { ...click(), practice_id, practice_required: true },
    tab: { id: uuid(), label: 'Song', kind: 'tab', song_id },
    loop: { id: uuid(), label: 'Chorus', kind: 'loop', song_id, loop_id },
    recording: {
      id: uuid(),
      label: 'Original',
      kind: 'recording',
      song_id,
      link_id,
      video_id,
      recording_kind: 'original',
    },
  };
}

describe('atomic routine changes', () => {
  it('round trips ordered repeats, preserves ids and handles a lost response on creation and edit', async () => {
    const first = click();
    const last = { ...click(), cue: 'Faster hands', minutes: null };
    const request = plan([first, last]);
    for (let i = 0; i < 2; i++) expect(await save(request)).toMatchObject({ data: 1, error: null });
    expect(await read(request.p_id)).toMatchObject({
      revision: 1,
      routine_steps: [
        { ...first, position: 0 },
        { ...last, position: 1 },
      ],
    });
    const edit = { ...request, p_write_id: uuid(), p_revision: 1, p_steps: [last, first] };
    for (let i = 0; i < 2; i++) expect(await save(edit)).toMatchObject({ data: 2, error: null });
    expect(await read(request.p_id)).toMatchObject({
      revision: 2,
      routine_steps: [
        { ...last, position: 0 },
        { ...first, position: 1 },
      ],
    });
    expect((await save(request)).error?.code).toBe(PG.STALE_WRITE);
  });

  it('replaying a lost response after target deletion preserves the slot and later edits win', async () => {
    const { loop } = await targets(a);
    const request = plan([loop]);
    expect(await save(request)).toMatchObject({ data: 1, error: null });
    const removed = await a.client.from('loops').delete().eq('id', loop.loop_id);
    expect(removed.error).toBeNull();

    // The stale payload still names a loop that no longer exists.
    expect(await save(request)).toMatchObject({ data: 1, error: null });
    const slot = { ...loop, loop_id: null };
    expect((await read(request.p_id)).routine_steps).toMatchObject([slot]);

    const updated = { ...slot, cue: 'Choose a new transition' };
    const edit = { ...request, p_steps: [updated], p_revision: 1, p_write_id: uuid() };
    expect(await save(edit)).toMatchObject({ data: 2, error: null });
    expect((await save(request)).error?.code).toBe(PG.STALE_WRITE);
    expect(await read(request.p_id)).toMatchObject({ revision: 2, routine_steps: [updated] });
  });

  it('serializes concurrent create retries and takes the owner and positions only from the transaction', async () => {
    const steps = Array.from({ length: 100 }, (_, index) => ({
      ...click(),
      cue: String(index),
      position: 99 - index,
      user_id: b.id,
      routine_id: uuid(),
    }));
    const request = plan(steps);
    const results = await Promise.all([save(request), save(request)]);
    for (const result of results) expect(result).toMatchObject({ data: 1, error: null });
    const saved = await read(request.p_id);
    expect(saved.routine_steps).toHaveLength(100);
    for (const [position, step] of saved.routine_steps.entries()) {
      expect(step).toMatchObject({
        position,
        cue: String(position),
        user_id: a.id,
        routine_id: request.p_id,
      });
    }
  });

  it('allows just one concurrent editor and refuses stale deletes', async () => {
    const request = plan();
    expect((await save(request)).error).toBeNull();
    const names = ['A', 'B'];
    const results = await Promise.all(
      names.map((p_name) => save({ ...request, p_name, p_write_id: uuid(), p_revision: 1 })),
    );
    expect(results.filter((r) => r.error?.code === PG.STALE_WRITE)).toHaveLength(1);
    expect(results.filter((r) => !r.error && r.data === 2)).toHaveLength(1);
    const stale = await a.client
      .from('routines')
      .delete()
      .eq('id', request.p_id)
      .eq('revision', 1)
      .select('id');
    expect(stale.error).toBeNull();
    expect(stale.data).toEqual([]);
    expect(await read(request.p_id)).toMatchObject({
      revision: 2,
      name: names[results.findIndex((r) => !r.error)],
    });
  });

  it('rolls back the parent, old steps and revision when the final step is refused', async () => {
    const request = plan();
    expect((await save(request)).error).toBeNull();
    const original = await read(request.p_id);
    const one = click();
    const bad = await save({
      ...request,
      p_name: 'Edited',
      p_write_id: uuid(),
      p_revision: 1,
      p_steps: [one, one],
    });
    expect(bad.error?.code).toBe(PG.UNIQUE_VIOLATION);
    expect(await read(request.p_id)).toEqual(original);
  });
});

describe('routine ownership and grants', () => {
  it('hides both tables and denies writes outside the save transaction', async () => {
    const request = plan();
    expect((await save(request)).error).toBeNull();
    const before = await read(request.p_id);
    const anon = anonClient();
    for (const result of [
      await b.client.from('routines').select('id').eq('id', request.p_id),
      await b.client.from('routine_steps').select('id').eq('routine_id', request.p_id),
      await b.client.from('routines').delete().eq('id', request.p_id).select('id'),
    ]) {
      expect(result.error).toBeNull();
      expect(result.data).toEqual([]);
    }
    for (const result of [
      await anon.from('routines').select('id'),
      await anon.from('routine_steps').select('id'),
      await anon.from('routines').delete().eq('id', request.p_id),
      await anon.rpc('save_routine', plan()),
      await a.client
        .from('routines')
        .insert({ id: uuid(), user_id: a.id, name: 'Raw', write_id: uuid() }),
      await a.client.from('routines').update({ revision: 3 }).eq('id', request.p_id),
      await a.client.from('routine_steps').insert({ ...before.routine_steps[0]!, id: uuid() }),
      await a.client.from('routine_steps').update({ minutes: 15 }).eq('routine_id', request.p_id),
      await a.client.from('routine_steps').delete().eq('routine_id', request.p_id),
    ])
      expect(result.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    const switched = await b.client.rpc('save_routine', plan());
    expect(switched.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect((await save(request, b)).error?.code).toBe(PG.STALE_WRITE);
    expect(
      (await save({ ...request, p_revision: 1, p_name: 'Overwrite', p_write_id: uuid() }, b)).error
        ?.code,
    ).toBe(PG.STALE_WRITE);
    expect(await read(request.p_id)).toEqual(before);
  });

  it('refuses foreign targets, wrong song combinations and the wrong recording kind', async () => {
    const other = await targets(b);
    const own = await targets(a);
    const another = await insertSong(a);
    for (const step of [
      other.practice,
      other.tab,
      { ...other.loop, song_id: own.tab.song_id },
      { ...other.recording, song_id: own.tab.song_id },
      { ...own.loop, song_id: another },
      { ...own.recording, song_id: another },
      { ...own.recording, recording_kind: 'drumless' },
    ]) {
      const request = plan([click(), step]);
      expect((await save(request)).error?.code).toBe(PG.FOREIGN_KEY_VIOLATION);
      const parent = await a.client.from('routines').select('id').eq('id', request.p_id);
      expect(parent.error).toBeNull();
      expect(parent.data).toEqual([]);
    }
  });
});

describe('missing material and removal', () => {
  it('retains labelled slots when a name, loop, recording and song disappear', async () => {
    const t = await targets(a);
    const request = plan([t.practice, t.loop, t.recording, t.tab]);
    expect((await save(request)).error).toBeNull();
    for (const result of [
      await a.client.from('free_practices').delete().eq('id', t.practice.practice_id),
      await a.client.from('loops').delete().eq('id', t.loop.loop_id),
      await a.client.from('song_links').delete().eq('id', t.recording.link_id),
    ])
      expect(result.error).toBeNull();
    expect((await read(request.p_id)).routine_steps).toMatchObject([
      { ...t.practice, practice_id: null, practice_required: true },
      { ...t.loop, loop_id: null },
      { ...t.recording, link_id: null },
      t.tab,
    ]);
    const remove = await a.client.from('songs').delete().eq('id', t.tab.song_id);
    expect(remove.error).toBeNull();
    expect((await read(request.p_id)).routine_steps.slice(1)).toMatchObject([
      { label: 'Chorus', song_id: null },
      { label: 'Original', song_id: null },
      { label: 'Song', song_id: null },
    ]);
    const slots = ['loop', 'tab', 'first', 'recording'].map((kind) => ({
      kind,
      id: uuid(),
      label: 'Missing',
    }));
    expect(
      (await save({ ...request, p_revision: 1, p_write_id: uuid(), p_steps: slots })).error,
    ).toBeNull();
  });

  it('a song deletion keeps steps even when its own loops and links cascade', async () => {
    const t = await targets(a);
    const request = plan([t.loop, t.recording]);
    expect((await save(request)).error).toBeNull();
    const remove = await a.client.from('songs').delete().eq('id', t.tab.song_id);
    expect(remove.error).toBeNull();
    expect((await read(request.p_id)).routine_steps).toMatchObject([
      { label: 'Chorus', song_id: null, loop_id: null },
      { label: 'Original', song_id: null, link_id: null },
    ]);
  });

  it('deleting a plan removes only its steps', async () => {
    const t = await targets(a);
    const session = sessionRow(a.id, t.loop.loop_id);
    await insertSession(a, session);
    const request = plan([t.practice, t.loop, t.recording, t.tab]);
    expect((await save(request)).error).toBeNull();
    const remove = await a.client.from('routines').delete().eq('id', request.p_id);
    expect(remove.error).toBeNull();
    const steps = await a.client.from('routine_steps').select('id').eq('routine_id', request.p_id);
    expect(steps.error).toBeNull();
    expect(steps.data).toEqual([]);
    for (const [table, id] of [
      ['songs', t.tab.song_id],
      ['song_links', t.recording.link_id],
      ['loops', t.loop.loop_id],
      ['free_practices', t.practice.practice_id],
      ['practice_sessions', session.id],
    ] as const) {
      const kept = await a.client.from(table).select('id').eq('id', id).single();
      expect(kept.error).toBeNull();
      expect(kept.data).toEqual({ id });
    }
  });
});

describe('routine limits', () => {
  it('enforces step count, limits, supported meters and target shapes', async () => {
    const request = plan();
    const backing = { id: uuid(), kind: 'groove', label: 'Band', groove_key: 'funk' };
    const valid = plan([
      backing,
      {
        ...click(),
        minutes: 180,
        cue: 'x'.repeat(500),
        label: 'x'.repeat(1024),
        beat_unit: 8,
        beats_per_bar: 6,
      },
    ]);
    expect((await save({ ...valid, p_name: 'a'.repeat(120) })).error).toBeNull();
    for (const payload of [
      { ...request, p_name: ' ' },
      { ...request, p_name: 'a'.repeat(121) },
      plan([]),
      plan(Array.from({ length: 101 }, click)),
      ...[
        { kind: 'guess' },
        { minutes: 0 },
        { minutes: 181 },
        { beat_unit: 3 },
        { beats_per_bar: 7 },
        { label: ' ' },
        { label: 'x'.repeat(1025) },
        { cue: 'x'.repeat(501) },
        { suggested_bpm: 29 },
        { captured_bpm: 241 },
        { groove_key: 'rock' },
        { kind: 'tab' },
      ].map((value) => plan([{ ...click(), ...value }])),
      plan([{ ...backing, groove_key: 'x'.repeat(65) }]),
      plan([{ ...backing, suggested_bpm: 95 }]),
    ])
      expect((await save(payload)).error?.code).toBe(PG.CHECK_VIOLATION);
  });
});

describe('a drill as a step', () => {
  const drill = (fields: { [column: string]: Json } = {}) => ({
    id: uuid(),
    kind: 'drill',
    label: 'Double strokes',
    minutes: 5,
    cue: '',
    drill: 'double-stroke-open-roll',
    ...fields,
  });

  it('is saved beside other steps, edited away again, and read by its owner alone', async () => {
    const plain = click();
    const steps = [plain, drill({ suggested_bpm: 70 }), drill({ drill: 'x'.repeat(64) })];
    const request = plan(steps);
    // Sent twice, as after a lost answer.
    for (let i = 0; i < 2; i++) expect(await save(request)).toMatchObject({ data: 1, error: null });
    expect((await read(request.p_id)).routine_steps).toMatchObject([
      { ...plain, drill: null },
      steps[1]!,
      { ...steps[2]!, suggested_bpm: null },
    ]);
    const other = await b.client
      .from('routine_steps')
      .select('drill')
      .eq('routine_id', request.p_id);
    expect(other.error).toBeNull();
    expect(other.data).toEqual([]);
    const edit = { ...request, p_revision: 1, p_write_id: uuid(), p_steps: [plain] };
    expect(await save(edit)).toMatchObject({ data: 2, error: null });
    expect((await read(request.p_id)).routine_steps).toMatchObject([{ ...plain, drill: null }]);
  });

  it('refuses a key no drill can have, and what belongs to another kind of step', async () => {
    const own = await targets(a);
    for (const step of [
      drill({ drill: null }),
      drill({ drill: '' }),
      drill({ drill: 'x'.repeat(65) }),
      drill({ drill: 'Flam tap' }),
      drill({ suggested_bpm: 29 }),
      drill({ captured_bpm: 90 }),
      drill({ beats_per_bar: 4, beat_unit: 4 }),
      drill({ groove_key: 'rock' }),
      drill({ practice_id: own.practice.practice_id, practice_required: true }),
      drill({ song_id: own.tab.song_id }),
      { ...click(), drill: 'flam-tap' },
      { ...own.tab, drill: 'flam-tap' },
      { ...own.tab, suggested_bpm: 90 },
    ]) {
      const request = plan([click(), step]);
      expect((await save(request)).error?.code, JSON.stringify(step)).toBe(PG.CHECK_VIOLATION);
      const parent = await a.client.from('routines').select('id').eq('id', request.p_id);
      expect(parent.error).toBeNull();
      expect(parent.data).toEqual([]);
    }
  });
});
