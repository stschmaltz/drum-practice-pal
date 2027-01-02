# Offline and slow connections

The jam space has bad Wi-Fi. A connection never holds up Play and never loses practice.

- vite-plugin-pwa precaches the app, alphaTab's worker and the sounds. A new file the app fetches from its own origin goes in `globPatterns`, or it won't load offline. Updates wait for "Reload to update"; never `autoUpdate`, which reloads mid-practice.
- Ask `isOnline()` in handlers and `useOnline()` in render (`src/lib/network.ts`).

## Every write is one of two kinds

- **Online only** (uploads, form saves, deletes): `networkMode: 'always'`, the control off while offline, the handler refusing too, and an `OfflineNote` beside it. All four.
- **Queued** (session logs, loop speed and status, last played, a routine's day): the default `networkMode` with `queuedWriteRetry`, sent through `sendRefreshingToken`, and an outbox entry put before the send and released when it settles. It must be safe to send twice: a client id with "on conflict do nothing", or fields set to values. Writes that must keep their order share a `scope`.
- A new kind of outbox entry needs its branch in the replay and in `countUnsent`, its key in `unsentFilters`, and a line in `everyKindOfEntry` (`tests/e2e/unsentPage.ts`). A build leaves a kind it doesn't know where it is. Those from before Unit 37b delete it.
- An IndexedDB write is lost if the page goes before it is made, which on a reload it always does, whatever task it was asked for in. Only the outbox's localStorage copy (`leftBehind.ts`) and a `keepalive` request survive that. Test it with a real reload, not by asserting the call.
- A queued write is never sent with no session: supabase-js would sign it as `anon`, and the refusal reads as the server's.
- Both kinds have a key that `unsentFilters` counts, so sign-out waits for them.
- A query whose rows a queued write changes doesn't refetch while one is pending, or the old row comes back over the optimistic value.

## Device storage

- Dexie (`src/features/offline/offlineDb.ts`) holds `songFiles`, `outbox` and `queryCache`. Every call is best effort: a refused database means "online only", never a broken app. Work that could land after a sign-out checks `stillCurrent()`.
- The query cache is persisted, song files apart. Bump `PERSISTED_CACHE_BUSTER` when a cached row's shape changes, or fill a missing column in the query's `select` (`withWeekStart`), which keeps the offline cache.
- A replayed loop edit drops fields edited since, and keeps its first `queuedAt`.
- A screen with nothing cached and no connection says so (`waitsForNetwork`), rather than "Loading…". A wait that only gates the start of something is latched once it has started, so a reconnect never unmounts what is playing.

## Slow connections

- TanStack Query is the only layer that retries reads; postgrest-js's own retry is off. A read outside a query asks with `.retry(true)` if it needs it.
- A wait for a fresh read ends after `FRESH_READ_WAIT_MS` when the device already holds the answer (`useGaveUpWaiting`). Never cap a wait when it holds nothing. The late answer must not redo what was done.
- What a screen sets up as its item opens can't be changed before it is open: the practice screen's speed and Play are off until then.

## Tests

- Go offline with `act(() => onlineManager.setOnline(false))`. An online-only control's test also reaches the handler around the button, and ends by going online and proving a press works.
- Playwright blocks service workers; a spec that needs one sets `serviceWorkers: 'allow'`, waits for `navigator.serviceWorker.ready`, and reloads before relying on it. Move between screens with the nav links while offline, not `page.goto`.
- A queued write left unsent goes on retrying after its test: end it with `followWrites` (`src/test/leftRetrying.ts`).
