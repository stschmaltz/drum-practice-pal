/// <reference lib="dom" />
import type { BrowserContext, Page } from '@playwright/test';

// Unit 20 batch 6: writes that never reached the server, across a sign-out. The
// device's outbox as the specs read and fill it, and the server as they make it answer.

export interface OutboxRow {
  id: string;
  kind: string;
  userId: string;
}

/** Every row in the device's outbox, whoever's it is. */
export function outboxRows(page: Page): Promise<OutboxRow[]> {
  return page.evaluate(
    () =>
      new Promise<OutboxRow[]>((resolve, reject) => {
        const open = indexedDB.open('drum-practice-pal');
        open.onerror = () => reject(new Error('IndexedDB would not open'));
        open.onsuccess = () => {
          const all = open.result.transaction('outbox').objectStore('outbox').getAll();
          all.onerror = () => reject(new Error('IndexedDB read failed'));
          all.onsuccess = () =>
            resolve(
              (all.result as OutboxRow[]).map(({ id, kind, userId }) => ({ id, kind, userId })),
            );
        };
      }),
  );
}

/** How many song files the device holds. */
export function songFileCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('drum-practice-pal');
        open.onerror = () => reject(new Error('IndexedDB would not open'));
        open.onsuccess = () => {
          const count = open.result.transaction('songFiles').objectStore('songFiles').count();
          count.onerror = () => reject(new Error('IndexedDB read failed'));
          count.onsuccess = () => resolve(count.result);
        };
      }),
  );
}

/**
 * Writes rows straight into the outbox, as an earlier page (or another tab)
 * left them. The page on show doesn't hear of them (the app watches the table
 * through Dexie): reload, and the app finds them at its start.
 */
export function leaveInOutbox(page: Page, entries: object[]): Promise<void> {
  return page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('drum-practice-pal');
        open.onerror = () => reject(new Error('IndexedDB would not open'));
        open.onsuccess = () => {
          const tx = open.result.transaction('outbox', 'readwrite');
          for (const row of rows) tx.objectStore('outbox').put(row);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(new Error('IndexedDB write failed'));
        };
      }),
    entries,
  );
}

/**
 * One of each kind of queued write, and a second of some, for `userId`: what
 * "Sign out anyway" lists as `EVERY_KIND_LINES`. The loops and songs named
 * don't exist, so none of it can land by accident.
 */
export function everyKindOfEntry(userId: string): object[] {
  const loopA = crypto.randomUUID();
  const loopB = crypto.randomUUID();
  const songA = crypto.randomUUID();
  const routine = crypto.randomUUID();
  const session = (queuedAt: number) => {
    const id = crypto.randomUUID();
    return {
      kind: 'session',
      id,
      userId,
      queuedAt,
      record: {
        id,
        loopId: loopA,
        startedAt: new Date(Date.now() - 3_600_000).toISOString(),
        durationSeconds: 45,
        speedRatio: 0.8,
        repeats: 3,
      },
    };
  };
  const loopEdit = (queuedAt: number, loopId: string, changes: object) => ({
    kind: 'loopEdit',
    id: crypto.randomUUID(),
    userId,
    queuedAt,
    songId: songA,
    loopId,
    changes,
  });
  return [
    session(1),
    session(2),
    loopEdit(3, loopA, { speed_ratio: 0.8 }),
    loopEdit(4, loopA, { speed_ratio: 0.85 }),
    loopEdit(5, loopB, { speed_ratio: 0.5 }),
    loopEdit(6, loopA, { status: 'finished' }),
    loopEdit(7, loopB, { name: 'Fill' }),
    {
      kind: 'songPlayed',
      id: crypto.randomUUID(),
      userId,
      queuedAt: 8,
      songId: songA,
      playedAt: new Date().toISOString(),
    },
    {
      kind: 'routineDay',
      // Its id is the routine and the day (`routineDayKey`): queued again, it is the same row.
      id: `routine-day:${routine}:2026-12-01`,
      userId,
      queuedAt: 9,
      routineId: routine,
      day: '2026-12-01',
    },
  ];
}

export const EVERY_KIND_LINES = [
  '2 practice sessions',
  'The new speeds of 2 loops',
  '1 loop marked finished',
  '1 other change to a loop',
  'The last-played time of 1 song',
  '1 day you played a routine',
];

/**
 * Behind a connection that reports online and never answers: every write to
 * the database is carried off and never answered, while reads still work.
 */
export async function writesNeverAnswer(context: BrowserContext): Promise<void> {
  await context.route('**/rest/v1/**', async (route) => {
    if (route.request().method() === 'GET') await route.fallback();
  });
}

const bearerClaims = (authorization: string | undefined): { sub?: string; role?: string } => {
  try {
    const payload = (authorization ?? '').replace(/^Bearer /, '').split('.')[1] ?? '';
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      role?: string;
    };
  } catch {
    return {};
  }
};

export interface AnsweredLoopWrite {
  /** The user the request's token is for; undefined when it was sent as nobody. */
  sentAs: string | undefined;
  url: string;
  body: unknown;
  status: number;
}

/**
 * Every loop write the server answered (one the spec aborted has no answer and
 * isn't here), with whose token it was sent.
 */
export function recordAnsweredLoopWrites(context: BrowserContext): AnsweredLoopWrite[] {
  const answered: AnsweredLoopWrite[] = [];
  context.on('response', (response) => {
    const request = response.request();
    if (request.method() !== 'PATCH' || !request.url().includes('/rest/v1/loops')) return;
    answered.push({
      sentAs: bearerClaims(request.headers().authorization).sub,
      url: decodeURIComponent(request.url()),
      body: request.postDataJSON() as unknown,
      status: response.status(),
    });
  });
  return answered;
}

const LOOP_WRITES = '**/rest/v1/loops*';
const REFRESH = '**/auth/v1/token?grant_type=refresh_token';
const DATABASE = '**/rest/v1/**';

/**
 * The connection drops every loop write (a network failure, so the write stays
 * queued and is tried again). Returns what lets them through again.
 */
export async function dropLoopWrites(context: BrowserContext): Promise<() => Promise<void>> {
  const drop = async (route: import('@playwright/test').Route) => {
    if (route.request().method() === 'PATCH') await route.abort('connectionfailed');
    else await route.fallback();
  };
  await context.route(LOOP_WRITES, drop);
  return () => context.unroute(LOOP_WRITES, drop);
}

const TOKEN_REFUSED = {
  status: 401,
  contentType: 'application/json',
  body: JSON.stringify({ code: 'PGRST303', message: 'JWT expired', details: null, hint: null }),
};

/**
 * The server ends the session: it refuses the access token to every read
 * (`writesToo`: to everything), and won't refresh it. Returns how many
 * refreshes were asked for, and what puts the server right again.
 */
export async function serverEndsTheSession(
  context: BrowserContext,
  { writesToo = false }: { writesToo?: boolean } = {},
) {
  let refreshes = 0;
  const refuseRefresh = async (route: import('@playwright/test').Route) => {
    refreshes += 1;
    await route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 400,
        error_code: 'refresh_token_not_found',
        msg: 'Invalid Refresh Token: Refresh Token Not Found',
      }),
    });
  };
  const refuseToken = async (route: import('@playwright/test').Route) => {
    if (writesToo || route.request().method() === 'GET') await route.fulfill(TOKEN_REFUSED);
    else await route.fallback();
  };
  await context.route(REFRESH, refuseRefresh);
  await context.route(DATABASE, refuseToken);
  return {
    refreshes: () => refreshes,
    serverIsBack: async () => {
      await context.unroute(REFRESH, refuseRefresh);
      await context.unroute(DATABASE, refuseToken);
    },
  };
}
