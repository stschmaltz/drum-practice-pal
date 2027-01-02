/**
 * Seeds the local Supabase stack with two users, their songs (real files in
 * Storage, built from the synthetic fixtures), recordings, loops and practice sessions,
 * and their free practice sessions (the data is in seed-data.ts).
 * Safe to re-run: the seed users are deleted first, which cascades to their rows.
 *
 * Run with: npm run db:seed (or npm run db:reset for migrations + seed)
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TablesInsert } from '../src/lib/database.types.ts';
import { DEV_PASSWORD } from '../src/features/auth/devPassword.ts';
import { isLocalSupabaseUrl } from '../src/lib/supabaseConfig.ts';
import { localSupabaseEnv } from './local-supabase.ts';
import { GP_FILES_BUCKET, songFilePath } from '../src/lib/schema.ts';
import { drumTrackIndex, loadScoreFile, tempoAtBar } from '../tests/unit/score-helpers.ts';
import {
  seedFreeSessionRows,
  seedLinkRows,
  seedOutsideRows,
  seedUsers,
  type SeedFreeSession,
  type SeedLink,
  type SeedLoop,
  type SeedOutside,
  type SeedSongSession,
} from './seed-data.ts';
import {
  createAdminClient,
  findUserIdsByEmail,
  removeUserFiles,
  type DbClient,
} from './supabase-admin.ts';

const fixturesDir = fileURLToPath(new URL('../tests/fixtures/gp/', import.meta.url));
const DAY_MS = 24 * 60 * 60 * 1000;

async function deleteUserByEmail(admin: DbClient, email: string) {
  const [existingId] = await findUserIdsByEmail(admin, email);
  if (!existingId) return;
  await removeUserFiles(admin, existingId);
  const { error } = await admin.auth.admin.deleteUser(existingId);
  if (error) throw error;
}

async function createSeedUser(
  admin: DbClient,
  email: string,
  withDevPassword: boolean,
): Promise<string> {
  // The dev password lets the dev server's "Dev: sign in" button skip the email. Only on
  // the local stack: it is public, so a hosted project's accounts never get it.
  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    ...(withDevPassword && { password: DEV_PASSWORD }),
  });
  if (error) throw error;
  return data.user.id;
}

/** Uploads the fixture file and inserts its songs row. Returns the song's id and title. */
async function seedSong(admin: DbClient, userId: string, fixture: string) {
  const path = join(fixturesDir, `${fixture}.gp`);
  const bytes = readFileSync(path);
  const score = loadScoreFile(path);
  const songId = crypto.randomUUID();
  const filePath = songFilePath(userId, songId);

  const upload = await admin.storage
    .from(GP_FILES_BUCKET)
    .upload(filePath, bytes, { contentType: 'application/octet-stream' });
  if (upload.error) throw upload.error;

  const row: TablesInsert<'songs'> = {
    id: songId,
    user_id: userId,
    title: score.title,
    artist: score.artist,
    file_path: filePath,
    file_hash: createHash('sha256').update(bytes).digest('hex'),
    original_tempo: tempoAtBar(score, 1),
    bar_count: score.masterBars.length,
    drum_track_index: drumTrackIndex(score),
  };
  const { error } = await admin.from('songs').insert(row);
  if (error) throw error;
  return { songId, title: score.title };
}

async function seedLoop(admin: DbClient, userId: string, songId: string, loop: SeedLoop) {
  const loopId = crypto.randomUUID();
  const { error } = await admin.from('loops').insert({
    id: loopId,
    user_id: userId,
    song_id: songId,
    name: loop.name,
    start_bar: loop.startBar,
    end_bar: loop.endBar,
    speed_ratio: loop.speedRatio,
    status: loop.finished ? 'finished' : 'active',
  });
  if (error) throw error;

  const sessions = (loop.sessions ?? []).map((session): TablesInsert<'practice_sessions'> => ({
    user_id: userId,
    loop_id: loopId,
    started_at: new Date(Date.now() - session.daysAgo * DAY_MS).toISOString(),
    duration_seconds: session.minutes * 60,
    speed_ratio: session.speedRatio,
    repeats: session.repeats,
  }));
  if (sessions.length > 0) {
    const { error: sessionError } = await admin.from('practice_sessions').insert(sessions);
    if (sessionError) throw sessionError;
  }
}

/** The song's whole-song sessions (Unit 21) in one insert; the trigger moves its last_played_at. */
async function seedSongSessions(
  admin: DbClient,
  userId: string,
  songId: string,
  sessions: SeedSongSession[],
) {
  if (sessions.length === 0) return;
  const rows = sessions.map((session): TablesInsert<'song_sessions'> => ({
    user_id: userId,
    song_id: songId,
    source: session.source,
    started_at: new Date(Date.now() - session.daysAgo * DAY_MS).toISOString(),
    duration_seconds: session.minutes * 60,
    speed_ratio: session.speedRatio,
  }));
  const { error } = await admin.from('song_sessions').insert(rows);
  if (error) throw error;
}

/** The user's free practice sessions (Unit 23) in one insert. */
async function seedFreeSessions(
  admin: DbClient,
  userId: string,
  sessions: SeedFreeSession[],
  practiceId?: string,
) {
  if (sessions.length === 0) return;
  const { error } = await admin
    .from('free_sessions')
    .insert(seedFreeSessionRows(userId, sessions, Date.now(), practiceId));
  if (error) throw error;
}

/** The song's recordings in one insert; bar one (Unit 19) keeps its default, unset. */
async function seedLinks(admin: DbClient, userId: string, songId: string, links: SeedLink[]) {
  if (links.length === 0) return;
  const { error } = await admin.from('song_links').insert(seedLinkRows(userId, songId, links));
  if (error) throw error;
}

/** The user's practice added by hand (Unit 22) in one insert. */
async function seedOutside(admin: DbClient, userId: string, entries: SeedOutside[]) {
  if (entries.length === 0) return;
  const { error } = await admin.from('outside_practice').insert(seedOutsideRows(userId, entries));
  if (error) throw error;
}

async function main() {
  const admin = createAdminClient();
  // Decided once, before any account is touched (see createSeedUser).
  const local = isLocalSupabaseUrl(localSupabaseEnv().url);

  for (const user of seedUsers) {
    await deleteUserByEmail(admin, user.email);
    const userId = await createSeedUser(admin, user.email, local);
    const titles: string[] = [];
    for (const song of user.songs) {
      const { songId, title } = await seedSong(admin, userId, song.fixture);
      await seedLinks(admin, userId, songId, song.links ?? []);
      await seedSongSessions(admin, userId, songId, song.songSessions ?? []);
      for (const loop of song.loops) await seedLoop(admin, userId, songId, loop);
      titles.push(title);
    }
    await seedOutside(admin, userId, user.outside ?? []);
    await seedFreeSessions(admin, userId, user.freeSessions ?? []);
    for (const practice of user.freePractices ?? []) {
      const { data, error } = await admin
        .from('free_practices')
        .insert({ user_id: userId, name: practice.name })
        .select('id')
        .single();
      if (error) throw error;
      await seedFreeSessions(admin, userId, practice.sessions, data.id);
    }
    console.log(`seeded ${user.email}: ${titles.join(', ')}`);
  }
}

await main();
