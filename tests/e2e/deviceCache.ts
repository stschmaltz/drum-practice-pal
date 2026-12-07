/// <reference lib="dom" />
import { expect, type Page } from '@playwright/test';

// What the app keeps on the device (Unit 11), read by the specs that reload or go offline.

/**
 * Waits until the query cache kept for offline (IndexedDB, written a second
 * after a change) holds `text`, so a reload offline finds it.
 */
export async function persistedCacheHolds(page: Page, text: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise<string>((resolve) => {
              const open = indexedDB.open('drum-practice-pal');
              open.onerror = () => resolve('');
              open.onsuccess = () => {
                const db = open.result;
                if (!db.objectStoreNames.contains('queryCache')) return resolve('');
                const get = db
                  .transaction('queryCache')
                  .objectStore('queryCache')
                  .get('query-cache');
                get.onsuccess = () =>
                  resolve((get.result as { value?: string } | undefined)?.value ?? '');
                get.onerror = () => resolve('');
              };
            }),
        ),
      { timeout: 10_000 },
    )
    .toContain(text);
}

/**
 * Waits until the kept query cache holds every one of `keys` with its data, as
 * the next page would restore it. A screen that reads several lists (Stats:
 * every session and every loop) needs all of them in the same write, or the
 * page restored offline asks for the missing one and says it couldn't load:
 * one list's text being there says nothing of the others (22 QA issue 1).
 */
export async function persistedCacheHasQueries(
  page: Page,
  keys: readonly (readonly unknown[])[],
): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          (wanted) =>
            new Promise<string[]>((resolve) => {
              const missing = () => wanted.map((key) => JSON.stringify(key));
              const open = indexedDB.open('drum-practice-pal');
              open.onerror = () => resolve(missing());
              open.onsuccess = () => {
                const db = open.result;
                if (!db.objectStoreNames.contains('queryCache')) return resolve(missing());
                const get = db
                  .transaction('queryCache')
                  .objectStore('queryCache')
                  .get('query-cache');
                get.onerror = () => resolve(missing());
                get.onsuccess = () => {
                  const value = (get.result as { value?: string } | undefined)?.value;
                  if (!value) return resolve(missing());
                  const kept = JSON.parse(value) as {
                    clientState?: {
                      queries?: { queryKey: unknown[]; state: { data?: unknown } }[];
                    };
                  };
                  const held = new Set(
                    (kept.clientState?.queries ?? [])
                      .filter((query) => query.state.data !== undefined)
                      .map((query) => JSON.stringify(query.queryKey)),
                  );
                  resolve(missing().filter((key) => !held.has(key)));
                };
              };
            }),
          keys,
        ),
      { timeout: 10_000 },
    )
    .toEqual([]);
}
