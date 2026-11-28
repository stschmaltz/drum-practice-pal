/**
 * A stand-in for the two Supabase APIs the orphan sweep talks to, over real HTTP on a
 * loopback port: Storage's list and remove for the `gp-files` bucket, and PostgREST's
 * `songs` (select `file_path`, filtered by `user_id` or `file_path`, ordered and ranged).
 * The sweep reaches it through the real supabase-js client, or as the real command in a
 * child process, so its tests need no local stack and can make Storage fail on cue.
 *
 * What the real services answer is checked on the stack by tests/db/orphan-sweep.test.ts;
 * this only has to page, filter and remove the way they do.
 */
import { spawn } from 'node:child_process';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

export interface FakeRequest {
  method: string;
  /** The path without its query. */
  path: string;
  query: URLSearchParams;
  body: unknown;
  /** The key the client sent, from `apikey`. */
  apiKey: string | null;
}

export interface FakeAnswer {
  status: number;
  body: unknown;
}

interface StoredFile {
  created_at: string | null;
  updated_at: string | null;
}

export interface FakeSongRow {
  id: string;
  user_id: string;
  file_path: string;
}

export interface FakeSupabase {
  url: string;
  /** The bucket: path to timestamps. Tests change it directly. */
  files: Map<string, StoredFile>;
  songs: FakeSongRow[];
  /** Every request received, in order. */
  requests: FakeRequest[];
  /** Answers a request in the server's place when it returns something. */
  intercept: ((request: FakeRequest) => FakeAnswer | undefined) | null;
  removeCalls(): string[][];
  listCalls(): { prefix: string; limit: number; offset: number }[];
  songReads(): FakeRequest[];
  close(): Promise<void>;
}

const BUCKET = 'gp-files';
const LIST_PATH = `/storage/v1/object/list/${BUCKET}`;
const REMOVE_PATH = `/storage/v1/object/${BUCKET}`;
const SONGS_PATH = '/rest/v1/songs';
/** nginx's default for one request line; the real limit is the gateway's own. */
const MAX_URL_LENGTH = 8192;

/** One level of a folder, as Storage lists it: files with an id, folders with none. */
function listLevel(files: Map<string, StoredFile>, prefix: string) {
  const inside = prefix === '' ? '' : `${prefix.replace(/\/$/, '')}/`;
  const entries = new Map<string, Record<string, unknown>>();
  for (const [path, file] of files) {
    if (!path.startsWith(inside)) continue;
    const [name, ...deeper] = path.slice(inside.length).split('/');
    if (name === undefined || name === '') continue;
    if (deeper.length > 0) {
      entries.set(name, { name, id: null, created_at: null, updated_at: null, metadata: null });
    } else {
      entries.set(name, { name, id: `id-of-${path}`, ...file, metadata: { size: 3 } });
    }
  }
  return [...entries.values()].sort((x, y) => (String(x.name) < String(y.name) ? -1 : 1));
}

/** The values of PostgREST's `in.(a,"b,c")`. */
function inValues(filter: string): string[] {
  const list = filter.slice('in.('.length, -1);
  const values: string[] = [];
  for (const match of list.matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g)) {
    values.push(match[1] ?? match[2] ?? '');
  }
  return values;
}

function answerSongs(songs: FakeSongRow[], query: URLSearchParams): FakeAnswer {
  let rows = [...songs].sort((x, y) => (x.id < y.id ? -1 : 1));
  const users = query.get('user_id');
  if (users !== null) {
    const ids = new Set(inValues(users));
    rows = rows.filter((row) => ids.has(row.user_id));
  }
  for (const filter of query.getAll('file_path')) {
    if (filter.startsWith('in.(')) {
      const paths = new Set(inValues(filter));
      rows = rows.filter((row) => paths.has(row.file_path));
    }
  }
  const offset = Number(query.get('offset') ?? 0);
  const limit = query.has('limit') ? Number(query.get('limit')) : rows.length;
  return {
    status: 200,
    body: rows.slice(offset, offset + limit).map((row) => ({ file_path: row.file_path })),
  };
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text === '' ? null : JSON.parse(text);
}

function send(response: ServerResponse, answer: FakeAnswer) {
  response.writeHead(answer.status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(answer.body));
}

/**
 * Starts the fake on a free port of `host`. 127.0.0.1 is what the sweep calls the local
 * stack; 127.0.0.2 is loopback too on Windows and Linux, but not a host the sweep knows
 * as local, so it stands for a project that is "NOT LOCAL" without leaving the machine.
 * Rejects where the host can't be bound (macOS has only 127.0.0.1).
 */
export async function startFakeSupabase(host = '127.0.0.1'): Promise<FakeSupabase> {
  const fake: FakeSupabase = {
    url: '',
    files: new Map(),
    songs: [],
    requests: [],
    intercept: null,
    removeCalls: () =>
      fake.requests
        .filter((r) => r.method === 'DELETE' && r.path === REMOVE_PATH)
        .map((r) => (r.body as { prefixes: string[] }).prefixes),
    listCalls: () =>
      fake.requests
        .filter((r) => r.method === 'POST' && r.path === LIST_PATH)
        .map((r) => r.body as { prefix: string; limit: number; offset: number }),
    songReads: () => fake.requests.filter((r) => r.method === 'GET' && r.path === SONGS_PATH),
    close: () =>
      new Promise((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };

  const server = createServer((incoming, response) => {
    void (async () => {
      const url = new URL(incoming.url ?? '/', 'http://fake');
      const header = incoming.headers.apikey;
      const request: FakeRequest = {
        method: incoming.method ?? '',
        path: url.pathname,
        query: url.searchParams,
        body: await readBody(incoming),
        apiKey: typeof header === 'string' ? header : null,
      };
      fake.requests.push(request);

      const forced = fake.intercept?.(request);
      if (forced !== undefined) return send(response, forced);

      // The local stack's gateway answers a longer request line this way (seen with a
      // re-check of 50 paths of about 240 characters each).
      if ((incoming.url ?? '').length > MAX_URL_LENGTH) {
        return send(response, { status: 414, body: { message: 'URI too long' } });
      }

      if (request.method === 'POST' && request.path === LIST_PATH) {
        const { prefix, limit, offset } = request.body as {
          prefix: string;
          limit: number;
          offset: number;
        };
        const level = listLevel(fake.files, prefix);
        return send(response, { status: 200, body: level.slice(offset, offset + limit) });
      }
      if (request.method === 'DELETE' && request.path === REMOVE_PATH) {
        // Like Storage: what isn't there is left out of the answer, with no error.
        const { prefixes } = request.body as { prefixes: string[] };
        const gone = prefixes.filter((path) => fake.files.delete(path));
        return send(response, {
          status: 200,
          body: gone.map((name) => ({ name, bucket_id: BUCKET, id: `id-of-${name}` })),
        });
      }
      if (request.method === 'GET' && request.path === SONGS_PATH) {
        return send(response, answerSongs(fake.songs, request.query));
      }
      return send(response, { status: 404, body: { message: `no fake for ${request.path}` } });
    })();
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolve);
  });
  fake.url = `http://${host}:${(server.address() as AddressInfo).port}`;
  return fake;
}

/** A failure the way Storage and PostgREST report one. */
export function serverError(message: string): FakeAnswer {
  return { status: 500, body: { statusCode: '500', error: 'Internal', message, code: 'XX000' } };
}

export interface CliResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

const root = fileURLToPath(new URL('../..', import.meta.url));
const tsxCli = fileURLToPath(new URL('../../node_modules/tsx/dist/cli.mjs', import.meta.url));

/** The names a shell could carry that would aim a Supabase script somewhere. */
const SUPABASE_ENV_NAMES = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
  'SWEEP_SUPABASE_URL',
  'SWEEP_SUPABASE_SECRET_KEY',
];

/**
 * This process's environment without any of those. Every test that starts the sweep (or
 * any Supabase script) as a child builds its environment from this and then adds the
 * variables it means: the sweep prefers its own pair over the shared ones, so a pair
 * left exported in the shell would aim the child at that project instead.
 */
export function envWithoutSupabase(): NodeJS.ProcessEnv {
  const cleaned = { ...process.env };
  for (const name of SUPABASE_ENV_NAMES) delete cleaned[name];
  return cleaned;
}

/**
 * Runs the real command (`npm run db:sweep`) in a child process with exactly the
 * Supabase variables given: whatever this shell has set is taken out first. Not
 * `spawnSync`, which would stop this process's fake from answering.
 */
export function runSweepCli(args: string[], env: Record<string, string>): Promise<CliResult> {
  const cleaned = envWithoutSupabase();
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsxCli, 'scripts/sweep-orphan-files.ts', ...args], {
      cwd: root,
      env: { ...cleaned, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
    child.once('error', reject);
    child.once('close', (status) => resolve({ status, stdout, stderr }));
  });
}
