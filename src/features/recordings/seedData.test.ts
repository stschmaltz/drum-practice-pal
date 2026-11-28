// @vitest-environment node
// The seed can't run in `npm run check` (it needs the local stack), so what it would
// write is checked here; tests/db/seed.test.ts checks what it did write. It lives in
// src because it needs the app's link parser, which the node tests' tsconfig can't load.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { seedUsers } from '../../../scripts/seed-data';
import { parseSongLink } from './songLinks';
import { SONG_LINK_URL_MAX_LENGTH } from '@/lib/schema';

const demo = seedUsers.find((user) => user.email === 'demo@drumpal.test');

const everyLink = seedUsers.flatMap((user) =>
  user.songs.flatMap((song) => (song.links ?? []).map((link) => ({ song: song.fixture, link }))),
);

describe('seed data', () => {
  it('gives the demo user one song with an Original and a Drumless recording', () => {
    const withLinks = demo!.songs.filter((song) => (song.links ?? []).length > 0);
    expect(withLinks.map((song) => song.fixture)).toEqual(['groove-120']);
    expect(withLinks[0]!.links!.map((link) => link.kind)).toEqual(['original', 'drumless']);
  });

  it('leaves the demo user a song with no recordings, and one with no loops', () => {
    expect(demo!.songs.some((song) => (song.links ?? []).length === 0)).toBe(true);
    expect(demo!.songs.some((song) => song.loops.length === 0)).toBe(true);
  });

  it('has links to check', () => {
    expect(everyLink.length).toBeGreaterThan(0);
  });

  it.each(everyLink)('$song $link.kind is a link as the app would save it', ({ link }) => {
    // The same parser the form saves through: a seeded row must be one the app could have made.
    const parsed = parseSongLink(link.url);
    expect(parsed).toMatchObject({ ok: true, link: { url: link.url, provider: link.provider } });
    expect(link.url.length).toBeLessThanOrEqual(SONG_LINK_URL_MAX_LENGTH);
  });

  it('has at most one Original and one Drumless per song (song_links_one_per_kind)', () => {
    for (const user of seedUsers) {
      for (const song of user.songs) {
        const kinds = (song.links ?? []).map((l) => l.kind).filter((kind) => kind !== 'other');
        expect(new Set(kinds).size).toBe(kinds.length);
      }
    }
  });

  it('names fixtures that exist', () => {
    for (const user of seedUsers) {
      for (const song of user.songs) {
        const path = fileURLToPath(
          new URL(`../../../tests/fixtures/gp/${song.fixture}.gp`, import.meta.url),
        );
        expect(existsSync(path), song.fixture).toBe(true);
      }
    }
  });
});
