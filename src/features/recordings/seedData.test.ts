// @vitest-environment node
// The seed can't run in `npm run check` (it needs the local stack), so what it would
// write is checked here; tests/db/seed.test.ts checks what it did write. It lives in
// src because it needs the app's link parser, which the node tests' tsconfig can't load.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { seedLinkRows, seedUsers } from '../../../scripts/seed-data';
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

  // From here on: the Test stage. The constraints are read out of the migrations, so
  // these hold the seed to what the database will take, not to a copy of it.
  describe('against song_links as the migrations make it', () => {
    const migration = (file: string) =>
      readFileSync(
        fileURLToPath(new URL(`../../../supabase/migrations/${file}`, import.meta.url)),
        'utf8',
      );
    const linksSql = migration('20261130000000_song_links.sql');
    const barOneSql = migration('20261201000000_song_link_bar_one.sql');

    const enumValues = (name: string) => {
      const list = new RegExp(`create type public\\.${name} as enum \\(([^)]*)\\)`).exec(linksSql);
      return [...list![1]!.matchAll(/'([^']+)'/g)].map((match) => match[1]);
    };
    const USER = '11111111-1111-4111-8111-111111111111';
    const SONG = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    it('reads the constraints it checks out of the SQL', () => {
      expect(enumValues('song_link_kind')).toEqual(['original', 'drumless', 'other']);
      expect(enumValues('song_link_provider')).toEqual(['youtube', 'spotify', 'web']);
      expect(linksSql).toContain("constraint song_links_url_https check (url ~ '^https://\\S+$')");
      expect(linksSql).toContain(
        'constraint song_links_url_length check (char_length(url) <= 2048)',
      );
      expect(linksSql).toMatch(
        /create unique index song_links_one_per_kind\s+on public\.song_links \(song_id, kind\) where kind <> 'other'/,
      );
      expect(barOneSql).toContain(
        'check (bar_one_seconds is null or (bar_one_seconds >= 0 and bar_one_seconds <= 43200))',
      );
    });

    it.each(everyLink)('$song $link.kind passes every check on its row', ({ link }) => {
      expect(enumValues('song_link_kind')).toContain(link.kind);
      expect(enumValues('song_link_provider')).toContain(link.provider);
      // song_links_url_https, as Postgres reads it: https, and no white space to the end.
      expect(link.url).toMatch(/^https:\/\/\S+$/);
      expect(link.url).not.toMatch(/\s/);
      // song_links_url_length counts characters, as [...url] does.
      expect([...link.url].length).toBeLessThanOrEqual(2048);
    });

    it('sends only columns the table has, and leaves bar one to its default', () => {
      for (const user of seedUsers) {
        for (const song of user.songs) {
          const rows = seedLinkRows(USER, SONG, song.links ?? []);
          expect(rows).toHaveLength((song.links ?? []).length);
          for (const row of rows) {
            // No id, timestamps or bar_one_seconds: the table's defaults and trigger set them,
            // and an unset bar one is what song_links_bar_one_range allows without a number.
            expect(Object.keys(row).sort()).toEqual([
              'kind',
              'provider',
              'song_id',
              'url',
              'user_id',
            ]);
            expect(row).toMatchObject({ user_id: USER, song_id: SONG });
          }
        }
      }
    });

    it('builds one row per link, in order, with nothing changed on the way', () => {
      const links = demo!.songs.find((song) => song.fixture === 'groove-120')!.links!;
      expect(seedLinkRows(USER, SONG, links)).toEqual([
        {
          user_id: USER,
          song_id: SONG,
          kind: 'original',
          provider: 'youtube',
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        },
        {
          user_id: USER,
          song_id: SONG,
          kind: 'drumless',
          provider: 'spotify',
          url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
        },
      ]);
      expect(seedLinkRows(USER, SONG, [])).toEqual([]);
    });

    it('seeds a recording that plays in the page and one that opens out', () => {
      const links = demo!.songs.flatMap((song) => song.links ?? []);
      const parsed = links.map((link) => parseSongLink(link.url));
      expect(parsed.map((p) => p.ok && p.link.mediaId)).toEqual([
        'dQw4w9WgXcQ',
        '4uLU6hMCjMI75M1A2tKUQC',
      ]);
      // No start time rides along: `&t=` would be part of the saved URL.
      expect(parsed.map((p) => p.ok && p.link.startSeconds)).toEqual([null, null]);
    });

    it('gives the other seed user no recordings', () => {
      const other = seedUsers.find((user) => user.email === 'other@drumpal.test');
      expect(other!.songs.flatMap((song) => song.links ?? [])).toEqual([]);
    });
  });
});
