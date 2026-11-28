// The seed's recordings (14.5) against the real `song_links` table, without running the
// seed: `npm run db:seed` and tests/db/seed.test.ts replace the seed users, which a stack
// shared with another session can't have. This inserts the very rows the seed builds
// (`seedLinkRows`), as the seed does (the secret-key client), for a throwaway user.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedLinkRows, seedUsers } from '../../scripts/seed-data.ts';
import { admin, createTestUser, deleteTestUser, insertSong, PG, type TestUser } from './helpers';

const seededSongs = seedUsers.flatMap((user) =>
  user.songs.filter((song) => (song.links ?? []).length > 0),
);

let user: TestUser | undefined;

beforeAll(async () => {
  user = await createTestUser('seed-links');
});

afterAll(async () => {
  await deleteTestUser(user);
});

describe('the rows the seed builds for song_links', () => {
  it('has a seeded song with recordings to try', () => {
    expect(seededSongs.map((song) => song.fixture)).toEqual(['groove-120']);
  });

  it.each(seededSongs)('for $fixture are taken by the database as they are', async (song) => {
    const songId = await insertSong(user!);
    const rows = seedLinkRows(user!.id, songId, song.links!);

    const inserted = await admin.from('song_links').insert(rows);
    expect(inserted.error).toBeNull();

    const { data, error } = await admin
      .from('song_links')
      .select('user_id, song_id, kind, provider, url, bar_one_seconds')
      .eq('song_id', songId);
    expect(error).toBeNull();
    const byKind = (x: { kind: string }, y: { kind: string }) => x.kind.localeCompare(y.kind);
    // Stored as sent, with where bar 1 falls left unset.
    expect(data!.toSorted(byKind)).toEqual(
      rows.map((row) => ({ ...row, bar_one_seconds: null })).toSorted(byKind),
    );

    // And the user the rows are for reads them through RLS, as the app will.
    const own = await user!.client.from('song_links').select('kind').eq('song_id', songId);
    expect(own.error).toBeNull();
    expect(own.data!.map((row) => row.kind).sort()).toEqual(rows.map((row) => row.kind).sort());
  });

  it('could not be inserted twice for one song: one Original and one Drumless each', async () => {
    const song = seededSongs[0]!;
    const songId = await insertSong(user!);
    const rows = seedLinkRows(user!.id, songId, song.links!);
    expect((await admin.from('song_links').insert(rows)).error).toBeNull();
    // So the seed relies on deleting the seed users first, which cascades to their links.
    const again = await admin.from('song_links').insert(rows);
    expect(again.error?.code).toBe(PG.UNIQUE_VIOLATION);
  });
});
